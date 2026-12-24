import { describe, expect, it, vi } from "vitest";
import {
  keepVisibleAnswerAndContinue,
  rollbackAssistantTurnOutput,
  type AssistantTurnRollback,
  type DiscardHost
} from "./finalize-turn-discard.js";
import type { TurnContext } from "./types.js";
import { RunOutputState } from "../loop-turn/loop-turn-output-state.js";

function makeHost() {
  return {
    history: { dropLastAssistantTextTurn: vi.fn() },
    discardVisibleAssistantTurn: vi.fn(),
    emitTurnEndedToClient: vi.fn()
  } as unknown as DiscardHost & {
    history: { dropLastAssistantTextTurn: ReturnType<typeof vi.fn> };
    discardVisibleAssistantTurn: ReturnType<typeof vi.fn>;
    emitTurnEndedToClient: ReturnType<typeof vi.fn>;
  };
}

function makeTurn(awaiting: boolean) {
  const output = new RunOutputState();
  output.setAwaitingClientCommit(awaiting);
  output.restore({ totalOutput: "draft plus this turn", lastSubstantialDeliverable: "this turn" });
  return {
    loopCtx: { output },
    totalOutputBeforeTurn: "draft",
    lastSubstantialDeliverableBeforeTurn: "before"
  } as unknown as Pick<
    TurnContext,
    "loopCtx" | "totalOutputBeforeTurn" | "lastSubstantialDeliverableBeforeTurn"
  >;
}

const answer = { text: "The plan is to edit the file.", reasoningContent: "think" };

function rollback(awaiting: boolean, options: AssistantTurnRollback) {
  const host = makeHost();
  const tctx = makeTurn(awaiting);
  const rolledBack = rollbackAssistantTurnOutput(host, tctx, answer, options);
  return { host, tctx, rolledBack };
}

describe("rollbackAssistantTurnOutput", () => {
  it("keeps a visible answer instead of rolling back when a gate wants more work", () => {
    const { host, tctx, rolledBack } = rollback(true, {
      kind: "text_only_retry",
      auditCode: "text_only_tool_plan"
    });
    expect(rolledBack).toBe(false);
    expect(host.emitTurnEndedToClient).toHaveBeenCalledWith(answer.text, "think", []);
    expect(host.history.dropLastAssistantTextTurn).not.toHaveBeenCalled();
    expect(host.discardVisibleAssistantTurn).not.toHaveBeenCalled();
    expect(tctx.loopCtx.output.answerAwaitingClientCommit).toBe(false);
    expect(tctx.loopCtx.output.totalOutput).toBe("draft plus this turn");
  });

  it("takes invalid output back even though it was visible", () => {
    const { host, tctx, rolledBack } = rollback(true, {
      kind: "text_only_retry",
      auditCode: "xml_tool_remnant"
    });
    expect(rolledBack).toBe(true);
    expect(host.emitTurnEndedToClient).not.toHaveBeenCalled();
    expect(host.history.dropLastAssistantTextTurn).toHaveBeenCalledOnce();
    expect(host.discardVisibleAssistantTurn).toHaveBeenCalledWith(
      undefined,
      expect.objectContaining({ code: "xml_tool_remnant" }),
      true,
      false
    );
    expect(tctx.loopCtx.output.answerAwaitingClientCommit).toBe(false);
    expect(tctx.loopCtx.output.totalOutput).toBe("draft");
    expect(tctx.loopCtx.output.lastSubstantialDeliverable).toBe("before");
  });

  it("drops the stored text and discards silently for a soft code that was never committed", () => {
    const { host } = rollback(false, {
      kind: "text_only_retry",
      auditCode: "web_collection_redirect"
    });
    expect(host.history.dropLastAssistantTextTurn).toHaveBeenCalledOnce();
    const [, audit, silent] = host.discardVisibleAssistantTurn.mock.calls[0] ?? [];
    expect(audit).toEqual({
      code: "web_collection_redirect",
      contentChars: answer.text.length,
      reasoningChars: 5
    });
    expect(silent).toBe(true);
  });

  it("records the demanded tool call of a text-only plan recovery", () => {
    const { host } = rollback(false, {
      kind: "text_only_retry",
      auditCode: "text_only_tool_plan",
      expectedToolCall: { forcedToolChoice: true }
    });
    expect(host.discardVisibleAssistantTurn.mock.calls[0]?.[1]).toEqual({
      code: "text_only_tool_plan",
      contentChars: answer.text.length,
      reasoningChars: 5,
      expectedToolCall: true,
      forcedToolChoice: true
    });
  });

  it("keeps history and withdraws a committed answer visibly at a completion gate", () => {
    const { host, tctx } = rollback(false, {
      kind: "completion_gate",
      auditCode: "open_work_incomplete"
    });
    expect(host.history.dropLastAssistantTextTurn).not.toHaveBeenCalled();
    expect(host.discardVisibleAssistantTurn).toHaveBeenCalledWith(
      undefined,
      {
        code: "open_work_incomplete",
        contentChars: answer.text.length,
        reasoningChars: 5,
        expectedToolCall: false
      },
      false,
      false
    );
    expect(tctx.loopCtx.output.totalOutput).toBe("draft");
  });

  it("keeps a streamed draft visible at a completion gate instead of discarding it", () => {
    const { host, tctx, rolledBack } = rollback(true, {
      kind: "completion_gate",
      auditCode: undefined
    });
    expect(rolledBack).toBe(false);
    expect(host.emitTurnEndedToClient).toHaveBeenCalledOnce();
    expect(host.discardVisibleAssistantTurn).not.toHaveBeenCalled();
    expect(tctx.loopCtx.output.answerAwaitingClientCommit).toBe(false);
  });

  it("withdraws a recommitted answer without keeping it again", () => {
    const { host, tctx } = rollback(true, {
      kind: "completion_gate",
      auditCode: undefined,
      recommitted: true
    });
    expect(host.emitTurnEndedToClient).not.toHaveBeenCalled();
    expect(host.discardVisibleAssistantTurn).toHaveBeenCalledWith(
      undefined,
      { code: "uncommitted_draft_retry" },
      true,
      true
    );
    expect(tctx.loopCtx.output.answerAwaitingClientCommit).toBe(false);
  });
});

describe("keepVisibleAnswerAndContinue", () => {
  it("does nothing for an empty or already committed answer", () => {
    const host = makeHost();
    expect(
      keepVisibleAnswerAndContinue(
        host,
        makeTurn(true),
        { text: "", reasoningContent: undefined },
        "x"
      )
    ).toBe(false);
    expect(keepVisibleAnswerAndContinue(host, makeTurn(false), answer, "x")).toBe(false);
    expect(host.emitTurnEndedToClient).not.toHaveBeenCalled();
  });
});
