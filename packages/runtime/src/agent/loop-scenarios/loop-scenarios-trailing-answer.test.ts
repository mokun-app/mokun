import { rm, writeFile } from "node:fs/promises";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { AgentOrchestrator } from "../orchestrator/orchestrator.js";
import { isHarnessStopText } from "../../display-catalog/harness-stop.js";
import type { ProviderMessage } from "../../provider/openai-compatible-gateway.js";
import { contentChunk, finishChunk, toolCallChunk } from "./scripted-gateway.js";
import { makeTempDir } from "@mokun/core/test-support";

const tmpDirs: string[] = [];

afterEach(async () => {
  while (tmpDirs.length > 0) {
    const dir = tmpDirs.pop();
    if (dir) await rm(dir, { recursive: true, force: true });
  }
});

/** A page whose local module never resolves: an integration fact check that stays red. */
const BROKEN_PAGE = [
  "<!doctype html>",
  '<html><head><title>Fixture page</title><script type="module" src="./missing.js"></script></head>',
  '<body><main id="app"><button id="go">Go</button></main></body></html>'
].join("\n");

describe("a kept answer followed by a verification nudge", () => {
  it("never sends a request that ends on the model's own answer, and still ends the run", async () => {
    const workspaceRoot = await makeTempDir("mokun-trailing-answer-");
    tmpDirs.push(workspaceRoot);
    const requests: ProviderMessage[][] = [];
    let requestCount = 0;
    const gateway = {
      async *streamChatCompletion(request: { messages: ProviderMessage[] }) {
        requests.push(structuredClone(request.messages));
        requestCount++;
        if (requestCount === 1) {
          yield toolCallChunk({
            name: "workspace_create",
            arguments: { path: "index.html", content: BROKEN_PAGE },
            id: "write-page"
          });
          yield toolCallChunk(
            {
              name: "workspace_create",
              arguments: {
                path: "package.json",
                content: JSON.stringify({ name: "fixture", private: true, type: "module" })
              },
              id: "write-manifest"
            },
            1
          );
          yield finishChunk("tool_calls");
          return;
        }
        yield contentChunk("Everything is complete and verified with zero errors.");
        yield finishChunk();
      }
    };

    const orchestrator = new AgentOrchestrator({
      systemPrompt: "system",
      maxTurns: 12,
      modelForRole: async (role: string) => ({
        role,
        modelId: "gpt-oss-120b",
        source: "default" as const
      }),
      responseMode: "code" as const,
      enable_thinking: false,
      finalQaGateMode: "proportional" as const,
      gateway,
      workspaceRoot,
      tools: [
        {
          name: "workspace_create",
          description: "create file",
          execute: async (raw: string) => {
            const args = JSON.parse(raw) as { path: string; content: string };
            await writeFile(path.join(workspaceRoot, args.path), args.content, "utf8");
            return JSON.stringify({ success: true, path: args.path });
          }
        },
        {
          name: "workspace_browser_verify",
          description: "verify browser",
          execute: async () => JSON.stringify({ success: false })
        }
      ]
    } as never);

    const output = await orchestrator.execute(
      "Update index.html as a standalone interactive page that opens directly, and verify it before finishing.",
      undefined,
      "main"
    );

    expect(isHarnessStopText(output)).toBe(true);
    // The nudge budget was spent on retries: more than one request after the answer.
    expect(requests.length).toBeGreaterThan(3);
    const endings = requests.map((messages) => messages.at(-1)?.role);
    expect(endings).not.toContain("assistant");
  }, 30_000);
});
