import { describe, expect, it } from "vitest";
import { completeAbortedTurn, completeStoppedStream } from "./abort-summary.js";
import { SubmitCounterState } from "../host-submit-counters-state.js";
import { LoopTurnContext } from "../loop-turn/loop-turn-context.js";
import { TurnStateMachine } from "../turn-state-machine.js";
import type { OrchestratorHost, TurnContext } from "./types.js";
import { hostStub } from "../host-stub-test-support.js";

function fixture(cancelledShellTaskCount = 0) {
  const ended: string[] = [];
  const turnState = new TurnStateMachine();
  turnState.beginSubmit();
  const submitCounters = new SubmitCounterState();
  submitCounters.noteCancelledShellTasks(cancelledShellTaskCount);
  const host = hostStub<OrchestratorHost>({
    id: "orch",
    submitCounters,
    turnState,
    transitionTurn: (to: string, reason?: string) => turnState.transition(to as never, reason),
    emitTurnEndedToClient: (content: string) => ended.push(content)
  });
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

describe("completeStoppedStream", () => {
  type Row = { role: string; content: string };
  function stopped(history: Row[], streamed: string, shellTasks = 0) {
    const { host, tctx, ended } = fixture(shellTasks);
    Object.assign(host, {
      history: {
        getHistory: () => history,
        dropTrailingNoThinkAnchor: () => undefined,
        addMessage: (row: Row) => history.push(row)
      }
    });
    Object.assign(tctx, {
      streamHandler: { visibleParts: () => ({ content: streamed, reasoningContent: "" }) }
    });
    completeStoppedStream(host, tctx);
    return { history, ended };
  }
  const question: Row = { role: "user", content: "List the ferries." };

  it("gives the history and the client the same words", () => {
    const { history, ended } = stopped([question], "North ferry, east fer");
    expect(history).toEqual([question, { role: "assistant", content: "North ferry, east fer" }]);
    expect(ended).toEqual(["North ferry, east fer"]);
  });

  it("keeps the answer in front of the cancel summary", () => {
    const { ended } = stopped([question], "North ferry", 1);
    expect(ended).toEqual(["North ferry\n\nRun cancelled with 1 running shell command stopped."]);
  });

  it("keeps the cut talk mode already made", () => {
    const heard: Row = { role: "assistant", content: "North ferry" };
    const { history, ended } = stopped([question, heard], "North ferry, east ferry");
    expect(history).toEqual([question, heard]);
    expect(ended).toEqual(["North ferry"]);
  });

  it("writes nothing when nothing was visible yet", () => {
    const { history, ended } = stopped([question], "  ");
    expect(history).toEqual([question]);
    expect(ended).toEqual([]);
  });
});
