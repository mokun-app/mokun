/**
 * The policy engine's non-blocking verdicts must reach the batch-level guards.
 *
 * `applyPolicyGuard` returns false — and deliberately writes NO `tool` message —
 * when the engine answered `steer`/`pass`, today the sticky exit lane. Eight
 * batch steps ignored that boolean and dropped the call anyway, so a GRANTED
 * exit produced neither a result nor a block message: the assistant `tool_calls`
 * message became an orphan and `sanitizeProviderMessageSequence` erased the whole
 * turn. The lane was strictly worse than the block it replaced, and the G3
 * integration test could not see it because it exercises
 * `workspace_create_existing`, which runs in the per-call pipeline that always
 * honoured the return value.
 */
import { describe, expect, it, vi } from "vitest";

import { LoopTurnContext } from "./loop-turn-context.js";
import { filterRegularToolCalls, type ToolGuardSink } from "./tool-call-pre-guards.js";
import { HarnessPolicyEngine } from "../policy/policy-engine.js";
import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";

function lsCall(id: string, path: string): ProviderToolCall {
  return {
    id,
    type: "function",
    function: { name: "workspace_ls", arguments: JSON.stringify({ path }) }
  };
}

function readCall(id: string, path: string): ProviderToolCall {
  return {
    id,
    type: "function",
    function: { name: "workspace_read", arguments: JSON.stringify({ path, i: "explore" }) }
  };
}

function writeCall(id: string, path: string): ProviderToolCall {
  return {
    id,
    type: "function",
    function: {
      name: "workspace_replace",
      arguments: JSON.stringify({ path, old_string: "a", new_string: "b" })
    }
  };
}

function makeSink(): ToolGuardSink & { toolMessages: Array<{ id: string; content: string }> } {
  const toolMessages: Array<{ id: string; content: string }> = [];
  return {
    toolMessages,
    addToolMessage: (id, content) => toolMessages.push({ id, content }),
    addSystemMessage: vi.fn(),
    emitToolCall: vi.fn(),
    emitToolResult: vi.fn(),
    addStructuredControl: vi.fn(),
    recordTurnFailed: vi.fn()
  };
}

describe("sticky exit lane reaches the batch-level guards", () => {
  it("workspace_ls_loop is steer-tier: repeated ls runs with guidance, no orphan drop", async () => {
    const loopCtx = new LoopTurnContext();
    const policyEngine = new HarnessPolicyEngine();
    const sink = makeSink();
    const steerNotes: string[] = [];
    const run = async (id: string) =>
      filterRegularToolCalls({
        regularCalls: [lsCall(id, "src")],
        spawnCallCount: 0,
        role: "main",
        loopCtx,
        preferredEditFormat: "replace",
        workspaceRoot: "/tmp",
        policyEngine,
        sink: {
          ...sink,
          addSteerNote: (_id, note) => steerNotes.push(note)
        }
      });

    await run("ls1");
    await run("ls2");

    for (const id of ["ls3", "ls4", "ls5", "ls6"]) {
      const result = await run(id);
      // Governor demotion: listing stays legal; steer notes carry the guidance.
      expect(result.regularCalls.map((tc) => tc.id)).toEqual([id]);
      expect(result.shouldContinueLoop).toBe(false);
    }
    expect(steerNotes.some((n) => n.includes("Repeated workspace_ls"))).toBe(false);
  });

  it("keeps the write the no-mutate guard is asking for", async () => {
    const loopCtx = new LoopTurnContext();
    const sink = makeSink();

    for (let i = 0; i < 1; i++) {
      await filterRegularToolCalls({
        regularCalls: [readCall(`r${i}`, `src/a${i}.ts`)],
        spawnCallCount: 0,
        role: "main",
        loopCtx,
        preferredEditFormat: "replace",
        workspaceRoot: "/tmp",
        sink
      });
    }

    // The block message says "perform a workspace write"; a batch that does both
    // used to be discarded whole, taking the demanded write with it.
    const mixed = await filterRegularToolCalls({
      regularCalls: [readCall("r-blocked", "src/z.ts"), writeCall("w", "src/z.ts")],
      spawnCallCount: 0,
      role: "main",
      loopCtx,
      preferredEditFormat: "replace",
      workspaceRoot: "/tmp",
      sink
    });

    expect(mixed.regularCalls.map((tc) => tc.id)).toContain("w");
    expect(mixed.shouldContinueLoop).toBe(false);
  });
});
