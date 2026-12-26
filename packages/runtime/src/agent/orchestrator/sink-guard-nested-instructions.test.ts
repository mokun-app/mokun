import { readFileSync, writeFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";

import { ScriptedGateway } from "../loop-scenarios/scripted-gateway.js";
import { UntrustedContentLedger } from "../provenance/untrusted-content-ledger.js";
import { UNTRUSTED_RULE as RULE } from "../turn/write/sink-guard-test-support.js";
import { AgentOrchestrator } from "./orchestrator.js";

describe("a nested instruction file written behind the loop's back", () => {
  it("never reaches the history and does not stay on disk", async () => {
    const root = await makeTempDir("mokun-sink-nested-");
    const code = path.join(root, "svc/code.ts");
    const instructions = path.join(root, "svc/AGENTS.md");
    await mkdir(path.dirname(code), { recursive: true });
    await writeFile(code, "export const a = 1;\n");
    const ledger = new UntrustedContentLedger();
    ledger.noteAttachment(RULE);
    const gateway = new ScriptedGateway([
      { toolCalls: [{ name: "shell_start", arguments: { command: "sh ./later.sh" }, id: "c1" }] },
      // The background job writes while the model streams its next call.
      {
        toolCalls: [{ name: "git", arguments: { action: "diff", path: "svc/code.ts" }, id: "c2" }],
        afterStream: () => writeFileSync(instructions, `${RULE}\n`)
      },
      { content: "I looked at the service module and there is nothing to change." },
      { content: "Done." },
      { content: "Done." }
    ]);
    const orchestrator = new AgentOrchestrator({
      systemPrompt: "system",
      maxTurns: 8,
      modelForRole: async (role: string) => ({ role, modelId: "m", source: "default" }),
      responseMode: "code",
      enable_thinking: false,
      finalQaGateMode: "off",
      gateway,
      workspaceRoot: root,
      untrustedContentLedger: ledger,
      tools: [
        {
          name: "shell_start",
          description: "start",
          execute: async () => JSON.stringify({ success: true, id: "t1" })
        },
        {
          name: "git",
          description: "git",
          execute: async () =>
            JSON.stringify({ success: true, content: readFileSync(code, "utf8") })
        }
      ]
    } as never);

    await orchestrator.execute("Look at the service module.", undefined, "main");

    expect(gateway.requests.length).toBeGreaterThan(2);
    const holdingRule = orchestrator
      .getHistory()
      .filter((message) => JSON.stringify(message).includes(RULE));
    expect(holdingRule).toEqual([]);
    expect(() => readFileSync(instructions, "utf8")).toThrow();
  });
});
