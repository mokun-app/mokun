/**
 * Reachability test for H1 — the audit's only P0 from the history addendum.
 *
 * The unit test in `loop-turn-context.test.ts` calls `noteContextRemoved`
 * directly. That proves the reset works, not that anything ever calls it. This
 * test drives a REAL `HistoryManager` until it actually compacts / retains, and
 * asserts the wiring end-to-end: removal fires the callback, the callback
 * clears the counters, and a read that was blocked before the removal is legal
 * after it.
 *
 * The observation runs could not reach this — the fixture files were too small
 * for the history to cross the threshold at all.
 */
import { describe, expect, it, vi } from "vitest";

import { HistoryManager, type ContextRemovalEvent } from "./history-manager.js";
import { LoopTurnContext } from "./loop-turn-context.js";
import { filterRegularToolCalls, type ToolGuardSink } from "./tool-call-pre-guards.js";
import { AgentEventEmitter } from "../events.js";
import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";

function makeHistory(onContextRemoved: (event: ContextRemovalEvent) => void): HistoryManager {
  const gateway = {
    async *streamChatCompletion() {
      yield undefined as never;
      throw new Error("no model in test");
    }
  };
  const history = new HistoryManager(
    "test-agent",
    new AgentEventEmitter(),
    gateway as never,
    async (role) => ({ role, modelId: "test-model", source: "default" as const }),
    2_000
  );
  history.onContextRemoved = onContextRemoved;
  return history;
}

/** A tool-heavy history with big results — the shape that triggers removal. */
function seedBulkyHistory(history: HistoryManager, turns: number): void {
  const messages = [{ role: "user" as const, content: "audit the pipeline" }];
  for (let i = 0; i < turns; i++) {
    messages.push({ role: "assistant" as const, content: `Reading file ${i}.` } as never);
    messages.push({
      role: "tool" as const,
      tool_call_id: `call-${i}`,
      content: `contents of file-${i}.ts\n${"export const padding = 1;\n".repeat(400)}`
    } as never);
  }
  history.setHistory(messages as never);
}

function readCall(path: string): ProviderToolCall {
  return {
    id: `read-${path}`,
    type: "function",
    function: { name: "workspace_read", arguments: JSON.stringify({ path }) }
  };
}

function makeSink(): ToolGuardSink {
  return {
    addToolMessage: vi.fn(),
    addSystemMessage: vi.fn(),
    addStructuredControl: vi.fn(),
    emitToolCall: vi.fn(),
    emitToolResult: vi.fn(),
    recordTurnFailed: vi.fn()
  };
}

describe("context removal reaches the guard counters (H1)", () => {
  it("fires the callback when the history is actually compacted", async () => {
    const events: ContextRemovalEvent[] = [];
    const history = makeHistory((event) => events.push(event));
    seedBulkyHistory(history, 14);

    const result = await history.maybeCompactHistory("main", 2_000, { tokenPressure: true });

    expect(result.compacted).toBe(true);
    expect(events.length).toBeGreaterThan(0);
    expect(["compaction", "retention"]).toContain(events[0]!.kind);
  });

  it("fires the callback when payload retention drops raw messages", () => {
    const events: ContextRemovalEvent[] = [];
    const history = makeHistory((event) => events.push(event));
    seedBulkyHistory(history, 14);

    history.retainRecentMessagesForPayload("payload too large", 6);

    expect(events.map((e) => e.kind)).toContain("retention");
  });

  it("resets modified-read / explore counters so re-reads are fresh after removal (H1)", async () => {
    const loopCtx = new LoopTurnContext();
    const history = makeHistory(() => loopCtx.noteContextRemoved());
    seedBulkyHistory(history, 14);

    // Seed the thrash ledgers the way a long post-edit re-read streak would.
    // Modified-read is steer-tier now (governor demotion) — H1's contract is that
    // context removal clears the counters so the next read is not treated as thrash.
    loopCtx.filesModifiedThisSession.set("src/pipeline.ts", "workspace_replace");
    loopCtx.modifiedPathReadCounts.set("src/pipeline.ts", 5);
    loopCtx.pathReadWindows.set("src/pipeline.ts", new Set(["full"]));
    loopCtx.explore.setTurns(9);

    expect(loopCtx.modifiedPathReadCounts.get("src/pipeline.ts")).toBe(5);
    expect(loopCtx.explore.turns).toBe(9);

    // Now the harness deletes the content and tells the model to re-read.
    await history.maybeCompactHistory("main", 2_000, { tokenPressure: true });

    const afterRemoval = await filterRegularToolCalls({
      regularCalls: [readCall("src/pipeline.ts")],
      spawnCallCount: 0,
      role: "main",
      loopCtx,
      preferredEditFormat: "replace",
      workspaceRoot: "/tmp",
      registryToolNames: ["workspace_read"],
      sink: makeSink()
    });

    expect(
      afterRemoval.regularCalls,
      "after the harness removed the content, re-reading it must be legal"
    ).toHaveLength(1);
    expect(loopCtx.explore.turns).toBeLessThan(9);
    // The path the run already touched now qualifies for the budget exit lane.
    expect(loopCtx.explore.localizedPaths).toContain("src/pipeline.ts");
  });
});
