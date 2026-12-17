/**
 * A call that never ran must not move the turn budgets — on both planes that
 * can refuse one, and for a partially refused batch as much as a fully refused
 * one. The pre-guard spine settles every counter a step charged against the
 * calls that actually survive (`runPreGuardSequence`).
 */

import { describe, expect, it, vi } from "vitest";

import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { LoopTurnContext } from "./loop-turn-context.js";
import { filterRegularToolCalls, type ToolGuardSink } from "./tool-call-pre-guards.js";
import { modifiedReadLoopStep } from "./tool-call-pre-guards-read-loops.js";
import type { PreGuardStep } from "./tool-call-pre-guards-types.js";
import { rollbackDeniedBudgets } from "./turn-budget-rollback.js";

function makeSink(): ToolGuardSink & { toolMessages: string[] } {
  const toolMessages: string[] = [];
  return {
    toolMessages,
    addToolMessage: (_id, content) => toolMessages.push(content),
    addSystemMessage: vi.fn(),
    emitToolCall: vi.fn(),
    emitToolResult: vi.fn(),
    addSteerNote: vi.fn(),
    addStructuredControl: vi.fn(),
    recordTurnFailed: vi.fn()
  };
}

function makeShellCall(id: string, command: string): ProviderToolCall {
  return {
    id,
    type: "function",
    function: { name: "shell_exec", arguments: JSON.stringify({ command }) }
  };
}

function makeReadCall(id: string, filePath: string): ProviderToolCall {
  return {
    id,
    type: "function",
    function: { name: "workspace_read", arguments: JSON.stringify({ path: filePath }) }
  };
}

function makeWriteCall(id: string, filePath: string, content: string): ProviderToolCall {
  return {
    id,
    type: "function",
    function: {
      name: "workspace_create",
      arguments: JSON.stringify({ path: filePath, content })
    }
  };
}

function run(loopCtx: LoopTurnContext, regularCalls: ProviderToolCall[], steps?: PreGuardStep[]) {
  return filterRegularToolCalls(
    {
      regularCalls,
      spawnCallCount: 0,
      role: "main",
      loopCtx,
      preferredEditFormat: "replace",
      workspaceRoot: "/tmp",
      sink: makeSink()
    },
    ...(steps ? [steps] : [])
  );
}

describe("a guard after the budget step does not deepen the budget (G26)", () => {
  it("restores the streak when the batch ends up empty", async () => {
    const loopCtx = new LoopTurnContext();
    loopCtx.explore.setTurns(7);

    const result = await run(loopCtx, [
      makeWriteCall("js1", "/etc/mokun-outside/game.js", "export const ok = true;")
    ]);

    // Nothing ran: the universal path-boundary deny emptied the batch.
    expect(result.regularCalls).toHaveLength(0);
    expect(result.shouldContinueLoop).toBe(true);
    expect(loopCtx.explore.turns).toBe(7);
  });

  it("leaves the counters alone when every call survives to execute", async () => {
    // A survivor IS real work, so the reset stands.
    const loopCtx = new LoopTurnContext();
    loopCtx.explore.setTurns(7);

    const result = await filterRegularToolCalls({
      regularCalls: [makeShellCall("sh", "npm test")],
      spawnCallCount: 0,
      role: "main",
      loopCtx,
      preferredEditFormat: "replace",
      workspaceRoot: "/work/ws",
      sink: makeSink()
    });

    expect(result.regularCalls).toHaveLength(1);
    expect(loopCtx.explore.turns).toBe(0);
  });

  it("counts only the survivors of a partially rejected batch", async () => {
    // [read, create] where a later guard refuses the create: the create never
    // ran, so the turn was explore-only — it must not reset the streak.
    const reference = new LoopTurnContext();
    const loopCtx = new LoopTurnContext();
    for (const ctx of [reference, loopCtx]) {
      await run(ctx, [makeReadCall("r0", "src/a.ts")]);
    }
    await run(reference, [makeReadCall("r1", "src/a.ts")]);
    const partial = await run(loopCtx, [
      makeReadCall("r1", "src/a.ts"),
      makeWriteCall("js1", "/etc/mokun-outside/game.js", "export const ok = true;")
    ]);

    expect(partial.regularCalls.map((tc) => tc.id)).toEqual(["r1"]);
    expect(reference.explore.turns).toBeGreaterThan(1);
    expect(loopCtx.explore.turns).toBe(reference.explore.turns);
    expect(loopCtx.explore.fingerprint).toEqual(reference.explore.fingerprint);
  });

  it("does not count a modified-file re-read a later guard dropped", async () => {
    const loopCtx = new LoopTurnContext();
    loopCtx.filesModifiedThisSession.set("src/a.ts", "workspace_replace");
    // A later step that refuses every read with a universal deny.
    const refuseReads: PreGuardStep = (state) => {
      for (const tc of state.regularCalls) {
        state.guard(
          tc,
          { code: "test_refusal", body: "test refusal" },
          { guardId: "path_boundary", subject: "x" }
        );
      }
    };

    const result = await run(
      loopCtx,
      [makeReadCall("r1", "src/a.ts")],
      [modifiedReadLoopStep, refuseReads]
    );

    expect(result.regularCalls).toHaveLength(0);
    expect(loopCtx.modifiedPathReadCounts.has("src/a.ts")).toBe(false);
    expect(loopCtx.pathReadWindows.has("src/a.ts")).toBe(false);
  });
});

describe("an execution refusal restores the streak it reset (G27)", () => {
  it("rolls the explore streak back to the entry snapshot", async () => {
    const loopCtx = new LoopTurnContext();
    loopCtx.explore.setTurns(7);

    // A non-explore batch that survives every pre-guard: the budget step resets
    // the streak, exactly as it does before an execution refusal (shell policy /
    // path boundary / permission deny) is even known.
    const result = await filterRegularToolCalls({
      regularCalls: [makeShellCall("sh", "npm test")],
      spawnCallCount: 0,
      role: "main",
      loopCtx,
      preferredEditFormat: "replace",
      workspaceRoot: "/work/ws",
      sink: makeSink()
    });
    expect(result.regularCalls).toHaveLength(1);
    expect(loopCtx.explore.turns).toBe(0);

    // What post-effects does when `didOnlyRefuseAndNeverRun` — production wiring:
    // the snapshot comes from `loopCtx.explore.turnEntryBudgets`, set by the budget step.
    rollbackDeniedBudgets(loopCtx, loopCtx.explore.turnEntryBudgets!);

    expect(loopCtx.explore.turns).toBe(7);
  });
});
