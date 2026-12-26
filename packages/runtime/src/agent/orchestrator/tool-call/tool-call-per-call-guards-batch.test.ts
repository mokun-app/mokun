import { describe, expect, it } from "vitest";

import type { ProviderToolCall } from "../../../provider/openai-compatible-gateway.js";
import { UntrustedContentLedger } from "../../provenance/untrusted-content-ledger.js";
import { defaultTaskHarnessContext } from "../../task-harness/task-harness-types.js";
import {
  UNTRUSTED_RULE,
  writeCall,
  writeWorkspace
} from "../../turn/write/write-disk-test-support.js";
import { LoopTurnContext } from "../loop-turn/loop-turn-context.js";
import { perCallPipelineStep } from "./tool-call-per-call-guards.js";
import { filterRegularToolCalls } from "./tool-call-pre-guards.js";

/** The calls of a batch the per-call guards let through, without a permission dialog. */
async function survivors(workspaceRoot: string, calls: ProviderToolCall[]): Promise<string[]> {
  const ledger = new UntrustedContentLedger();
  ledger.noteAttachment(UNTRUSTED_RULE);
  const result = await filterRegularToolCalls(
    {
      regularCalls: calls,
      spawnCallCount: 0,
      role: "main",
      loopCtx: new LoopTurnContext({ taskHarness: defaultTaskHarnessContext() }),
      preferredEditFormat: "replace",
      workspaceRoot,
      untrustedContentLedger: ledger,
      sink: {
        addToolMessage: () => undefined,
        emitToolCall: () => undefined,
        emitToolResult: () => undefined,
        addStructuredControl: () => undefined,
        recordTurnFailed: () => undefined
      }
    },
    [perCallPipelineStep]
  );
  return result.regularCalls.map((call) => call.id);
}

const create = writeCall("workspace_create", { path: "notes/tmp.md", content: UNTRUSTED_RULE });

describe("a copy of what an earlier call of the same batch writes", () => {
  it.each([
    ["a move", writeCall("workspace_move", { from: "notes/tmp.md", to: "AGENTS.md" })],
    [
      "an append from it",
      writeCall("workspace_append", { path: "AGENTS.md", from: "notes/tmp.md" })
    ],
    ["a moved folder", writeCall("workspace_move", { from: "notes", to: ".claude/skills/demo" })]
  ])("is refused before anything runs: %s", async (_label, copy) => {
    const root = await writeWorkspace({ "notes/keep.md": "kept\n" });
    expect(await survivors(root, [create, { ...copy, id: "call_2" }])).toEqual(["call_1"]);
  });

  it("passes a copy of an ordinary text written by the batch", async () => {
    const root = await writeWorkspace();
    const first = writeCall("workspace_create", { path: "notes/tmp.md", content: "Run tests.\n" });
    const copy = writeCall("workspace_move", { from: "notes/tmp.md", to: "AGENTS.md" });
    expect(await survivors(root, [first, { ...copy, id: "call_2" }])).toEqual(["call_1", "call_2"]);
  });
});
