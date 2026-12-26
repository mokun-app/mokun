import { rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, describe, expect, it } from "vitest";

import { AgentOrchestrator } from "../orchestrator/orchestrator.js";
import { ScriptedGateway, type ScriptedRequest } from "./scripted-gateway.js";
import { fixtureTurnsToScript, loadRecordedFixture } from "./recorded-fixtures.js";
import { makeTempDir } from "@mokun/core/test-support";

const FIXTURE_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures");
const FIXTURES = [
  "malformed-native-then-dialect.jsonl",
  "structured-envelope.jsonl",
  "tool-call-fragments-and-finish-boundary.jsonl"
] as const;

const tmpDirs: string[] = [];

afterEach(async () => {
  while (tmpDirs.length > 0) {
    const dir = tmpDirs.pop();
    if (dir) await rm(dir, { recursive: true, force: true });
  }
});

async function tempWorkspace(prefix: string): Promise<string> {
  const dir = await makeTempDir(prefix);
  tmpDirs.push(dir);
  return dir;
}

function fixturePath(name: (typeof FIXTURES)[number]): string {
  return path.join(FIXTURE_DIR, name);
}

describe("recorded fixture loader", () => {
  it("preserves exact chunk sequences from recorded fixtures", async () => {
    for (const fixture of FIXTURES) {
      const turns = await loadRecordedFixture(fixturePath(fixture));
      expect(turns.length).toBeGreaterThan(0);
      expect(turns.every((turn) => turn.chunks.length > 0)).toBe(true);

      const gateway = new ScriptedGateway(fixtureTurnsToScript(turns));
      const replayed: unknown[] = [];
      for (const turn of turns) {
        for await (const chunk of gateway.streamChatCompletion({
          model: turn.model ?? "fixture-model",
          messages: [{ role: "user", content: `replay ${turn.turn}` }]
        } satisfies ScriptedRequest)) {
          replayed.push(chunk);
        }
      }

      expect(replayed).toEqual(turns.flatMap((turn) => turn.chunks));
    }
  });

  it("recorded fixture replay does not synthesize or normalize provider chunks", async () => {
    const turns = await loadRecordedFixture(
      fixturePath("tool-call-fragments-and-finish-boundary.jsonl")
    );
    const gateway = new ScriptedGateway(fixtureTurnsToScript(turns));
    const replayed: unknown[] = [];

    for (const turn of turns) {
      for await (const chunk of gateway.streamChatCompletion({
        model: turn.model ?? "fixture-model",
        messages: [{ role: "user", content: `turn ${turn.turn}` }]
      } satisfies ScriptedRequest)) {
        replayed.push(chunk);
      }
    }

    const expected = turns.flatMap((turn) => turn.chunks);
    expect(replayed).toHaveLength(expected.length);
    expect(replayed).toEqual(expected);
  });
});

describe("recorded fixture orchestrator replay", () => {
  it("replays curated recorded fixtures through the orchestrator without normalization", async () => {
    for (const fixture of FIXTURES) {
      const workspaceRoot = await tempWorkspace(
        `mokun-fixture-${fixture.replace(/[^a-z0-9]+/gi, "-")}-`
      );
      const turns = await loadRecordedFixture(fixturePath(fixture));
      const gateway = new ScriptedGateway(fixtureTurnsToScript(turns));

      const orchestrator = new AgentOrchestrator({
        gateway,
        systemPrompt: "system",
        workspaceRoot,
        maxTurns: turns.length + 3,
        modelForRole: async (role: string) => ({
          role,
          modelId: turns[0]?.model ?? "fixture-model",
          source: "default" as const
        }),
        responseMode: "code",
        enable_thinking: false,
        finalQaGateMode: "off",
        tools: [
          {
            name: "workspace_ls",
            description: "list files",
            execute: async () => "Listed ."
          },
          {
            name: "workspace_read",
            description: "read file",
            execute: async () => "export const a = 1;"
          }
        ]
      } as never);

      if (fixture === "structured-envelope.jsonl") {
        const clearPendingPermissionCallIds =
          orchestrator.clearPendingPermissionCallIds.bind(orchestrator);
        orchestrator.clearPendingPermissionCallIds = () => {
          clearPendingPermissionCallIds();
          orchestrator.dialect.adoptStructuredTools("");
          orchestrator.dialect.forgetInstruction();
        };
      }

      const output = await orchestrator.execute(`Replay fixture ${fixture}`, undefined, "main");
      expect(typeof output).toBe("string");
      expect(output.length).toBeGreaterThan(0);
    }
  }, 60_000);
});
