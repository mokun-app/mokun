import { describe, expect, it } from "vitest";
import { completeAbortedTurn } from "./abort-summary.js";
import { SubmitCounterState } from "../host-submit-counters-state.js";
import { LoopTurnContext } from "../loop-turn-context.js";
import { TurnStateMachine } from "../turn-state-machine.js";
import type { OrchestratorHost, TurnContext } from "./types.js";

function fixture(cancelledShellTaskCount = 0) {
  const ended: string[] = [];
  const turnState = new TurnStateMachine();
  turnState.beginSubmit();
  const submitCounters = new SubmitCounterState();
  submitCounters.noteCancelledShellTasks(cancelledShellTaskCount);
  const host = {
    id: "orch",
    submitCounters,
    turnState,
    transitionTurn: (to: string, reason?: string) => turnState.transition(to as never, reason),
    emitTurnEndedToClient: (content: string) => ended.push(content)
  } as unknown as OrchestratorHost;
  const loopCtx = new LoopTurnContext();
  const tctx = { loopCtx, runBlocked: false, traceOutcome: "completed" } as unknown as TurnContext;
  return { host, tctx, loopCtx, ended };
}

describe("completeAbortedTurn", () => {
  it("commits a deferred text answer with the cancel summary (final auto-verify cancel)", () => {
    const { host, tctx, loopCtx, ended } = fixture(1);
    loopCtx.output.setAwaitingClientCommit(true);
    loopCtx.output.append("Fixed the parser.\n");
    const outcome = completeAbortedTurn(host, tctx, "Fixed the parser.");
    expect(outcome.kind).toBe("complete");
    expect(ended).toEqual([
      "Fixed the parser.\n\nRun cancelled with 1 running shell command stopped."
    ]);
    expect(loopCtx.output.answerAwaitingClientCommit).toBe(false);
    expect(loopCtx.output.completedNormally).toBe(false);
    // The streamed draft was already counted; nothing is appended twice.
    expect(loopCtx.output.totalOutput).toBe("Fixed the parser.\n");
  });

  it("emits nothing when no answer is pending and no shell task was stopped", () => {
    const { host, tctx, ended } = fixture(0);
    completeAbortedTurn(host, tctx);
    expect(ended).toEqual([]);
  });

  it("records the cancel note as data so the wire can show it in the UI language", () => {
    const { host, tctx, loopCtx } = fixture(2);
    completeAbortedTurn(host, tctx);
    expect(loopCtx.deliveryNotes).toEqual([{ code: "shell_tasks_cancelled", count: 2 }]);
  });

  it("still reports stopped shell tasks mid-stream", () => {
    const { host, tctx, ended } = fixture(2);
    completeAbortedTurn(host, tctx);
    expect(ended).toEqual(["Run cancelled with 2 running shell commands stopped."]);
  });
});
