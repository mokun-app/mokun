import { describe, expect, it, vi } from "vitest";

import { StreamAccumulator } from "../../dialect/stream-accumulator.js";
import { RecoveryEngine } from "../../turn/run/recovery-engine.js";
import { LoopTurnContext } from "../loop-turn/loop-turn-context.js";
import { resolveTurnEnding } from "../turn-ending.js";
import { renderHarnessNote } from "../../../display-catalog/harness-stop.js";
import { retryCause } from "./complete-turn.js";
import {
  handleCutAnswer,
  handleCutToolCall,
  type CutAnswerHost
} from "./stream-turn-gates-truncated.js";
import type {
  StreamTurnGateHelpers,
  StreamTurnGateMutableState
} from "./stream-turn-gates-shared.js";
import type { OrchestratorHost, TurnContext } from "./types.js";
import { hostStub } from "../host-stub-test-support.js";
import { RECOVERY_BUDGETS } from "../../turn/run/recovery-budgets.js";

const MAX_CUT_ANSWER_CONTINUATIONS = RECOVERY_BUDGETS.truncatedAnswer.limit;

const CUT_TEXT = "The report has three parts. First, the load profile shows that";

function setup(options: { truncated?: boolean; runaway?: string } = {}) {
  const acc = new StreamAccumulator();
  acc.isTruncated = options.truncated ?? true;
  acc.serverRunaway = options.runaway;
  const engine = new RecoveryEngine();
  const committed: string[] = [];
  const history: Array<{ role: string; content: string }> = [];
  const loopCtx = new LoopTurnContext();
  const host = hostStub<CutAnswerHost>({
    acc,
    history: {
      dropTrailingNoThinkAnchor: () => false,
      addMessage: (message: { role: string; content: string }) => history.push(message)
    },
    emitTurnEndedToClient: (text: string) => committed.push(text),
    loopGuard: { recordTurn: vi.fn() },
    recordRecovery: (
      input: Parameters<OrchestratorHost["recordRecovery"]>[0],
      limit: number,
      ceiling?: Parameters<OrchestratorHost["recordRecovery"]>[2]
    ) => engine.attempt({ ...input, scopeId: "submit" }, limit, ceiling)
  });
  const tctx = { loopCtx } as unknown as TurnContext;
  const setRecoveryControl = vi.fn();
  const helpers = {
    reasoningContentForTurn: undefined,
    setRecoveryControl
  } as unknown as StreamTurnGateHelpers;
  const state = (content = CUT_TEXT): StreamTurnGateMutableState => ({ toolCalls: [], content });
  return { acc, host, tctx, loopCtx, helpers, setRecoveryControl, committed, history, state };
}

describe("handleCutAnswer", () => {
  it("keeps a text answer the output limit cut and continues below it", () => {
    const t = setup();
    const outcome = handleCutAnswer(t.host, t.tctx, t.state(), t.helpers);

    expect(outcome?.kind).toBe("retry_turn");
    expect(retryCause(outcome as never)).toMatchObject({ kind: "recovery", attempt: 1 });
    expect(t.committed).toEqual([CUT_TEXT]);
    expect(t.history).toEqual([{ role: "assistant", content: CUT_TEXT }]);
    expect(t.loopCtx.output.answerAwaitingClientCommit).toBe(false);
    expect(t.loopCtx.output.totalOutput).toContain(CUT_TEXT);
    expect(t.setRecoveryControl).toHaveBeenCalledWith(
      "truncated-answer",
      expect.objectContaining({
        kind: "stream_retry",
        summary: expect.stringContaining("cut off at the output limit")
      }),
      { oneShot: true }
    );
  });

  it("does nothing for an answer that ended normally", () => {
    const t = setup({ truncated: false });
    expect(handleCutAnswer(t.host, t.tctx, t.state(), t.helpers)).toBeNull();
    expect(t.committed).toEqual([]);
  });

  it("does not continue a server runaway cut", () => {
    const t = setup({ runaway: "repetition loop" });
    const state = t.state();
    expect(handleCutAnswer(t.host, t.tctx, state, t.helpers)).toBeNull();
    expect(t.committed).toEqual([]);
    expect(state.content).toBe(CUT_TEXT);
    expect(t.loopCtx.deliveryNotes).toEqual([]);
  });

  it("leaves a cut tool call to the write-completion gates", () => {
    const t = setup();
    const withCall = { toolCalls: [{ id: "c1" }], content: CUT_TEXT };
    expect(
      handleCutAnswer(t.host, t.tctx, withCall as unknown as StreamTurnGateMutableState, t.helpers)
    ).toBeNull();
    t.acc.toolCalls.push({
      id: "c2",
      type: "function",
      function: { name: "workspace_write", arguments: '{"path":"a.md","content":"x' }
    });
    expect(handleCutAnswer(t.host, t.tctx, t.state(), t.helpers)).toBeNull();
    expect(t.committed).toEqual([]);
    expect(t.history).toEqual([]);
  });

  it("leaves tool-call truncation to handleCutToolCall unchanged", () => {
    const t = setup();
    expect(handleCutToolCall(t.host as never, t.tctx, t.state(""))).toBeNull();
  });

  it("delivers the text with a localized-on-the-wire note once the budget is spent", () => {
    const t = setup();
    for (let i = 0; i < MAX_CUT_ANSWER_CONTINUATIONS; i += 1) {
      expect(handleCutAnswer(t.host, t.tctx, t.state(), t.helpers)?.kind).toBe("retry_turn");
    }
    const state = t.state("The last cut part ends mid");
    expect(handleCutAnswer(t.host, t.tctx, state, t.helpers)).toBeNull();

    const note = renderHarnessNote({ code: "answer_cut_off" });
    expect(state.content).toBe(`The last cut part ends mid\n\n${note}`);
    expect(t.committed).toHaveLength(MAX_CUT_ANSWER_CONTINUATIONS);
    expect(
      resolveTurnEnding(state.content, {
        blocked: false,
        openWorkNote: "",
        notes: t.loopCtx.deliveryNotes
      })
    ).toEqual({ harnessBlocks: [{ kind: "note", code: "answer_cut_off" }] });
  });
});
