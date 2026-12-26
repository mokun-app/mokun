import { describe, expect, it, vi } from "vitest";
import { LoopTurnContext } from "../loop-turn/loop-turn-context.js";
import { TurnStateMachine } from "../turn-state-machine.js";
import { commitAnswerAndFinalize, type CommitAnswerHost } from "./finalize-turn.js";
import type { TurnContext } from "./types.js";
import { SubmitInputState } from "../host-submit-input-state.js";
import { hostStub } from "../host-stub-test-support.js";

function submitInputOf(traceSubmitId: string): SubmitInputState {
  const submitInput = new SubmitInputState();
  submitInput.beginTrace(traceSubmitId, undefined);
  return submitInput;
}

const ANSWER = "The report is attached with both tables.";

/** A chat host with one partial deliverable whose fidelity retry budget is already spent. */
function makeHost(emitted: string[]): CommitAnswerHost {
  const turnState = new TurnStateMachine();
  turnState.beginSubmit();
  turnState.transition("assembling");
  turnState.transition("streaming");
  turnState.transition("interpreting");
  return hostStub<CommitAnswerHost>({
    id: "fidelity-stop-e2e",
    responseMode: "chat",
    finalQaGateMode: "off",
    workspaceRoot: "/ws",
    submitInput: submitInputOf("submit-1"),
    turnState,
    transitionTurn: (to: string, reason?: string) => turnState.transition(to as never, reason),
    history: {
      addMessage: vi.fn(),
      dropTrailingNoThinkAnchor: vi.fn(),
      getHistory: () => []
    },
    loopGuard: {
      recordTurn: vi.fn(),
      clearTrulyEmptyStreak: vi.fn(),
      getConsecutiveTextOnlyTurns: () => 0
    },
    subAgentHandler: { pendingBackground: () => [] },
    registry: { has: () => false, all: () => [] },
    resetSubmitRecoveryBudget: vi.fn(),
    owner: { hasSteerMessages: () => false },
    activeRunControls: new Map(),
    unresolvedPartialDeliverables: new Map([
      [
        "report.docx",
        {
          fidelity: {
            dropped: [{ what: "table 2", why: "no rows", remedy: "pass the rows as records" }]
          }
        }
      ]
    ]),
    emitTurnEndedToClient: (content: string) => {
      emitted.push(content);
    },
    discardVisibleAssistantTurn: vi.fn(),
    recoveryCount: () => 0,
    recordRecovery: vi.fn(() => ({
      kind: "fidelity_nudge",
      subject: "report.docx",
      causeCode: "deliverable_partial",
      budgetKey: "deliverable_fidelity",
      cause: "table 2: no rows",
      remedy: "retry the deliverable tool with corrected canonical input",
      scope: "submit",
      scopeId: "submit-1",
      attempt: 3,
      allowed: false,
      limit: 2
    }))
  });
}

describe("commitAnswerAndFinalize with the fidelity retry budget spent", () => {
  it("keeps the streamed answer once and stops with the status alone", async () => {
    const emitted: string[] = [];
    const host = makeHost(emitted);
    const loopCtx = new LoopTurnContext({ responseMode: "chat" });
    const tctx = {
      loopCtx,
      role: "main",
      modelProfile: {},
      runBlocked: false,
      forceRequiredToolChoiceThisTurn: false,
      // The usage meter is not under test.
      taskBudgetObservedThisTurn: true,
      abortSignal: new AbortController().signal,
      totalOutputBeforeTurn: "",
      lastSubstantialDeliverableBeforeTurn: ""
    } as unknown as TurnContext;

    const outcome = await commitAnswerAndFinalize(host, tctx, ANSWER, undefined, false);

    expect(emitted).toHaveLength(2);
    expect(emitted[0]).toBe(ANSWER);
    expect(emitted[1]).toContain("table 2: no rows");
    expect(emitted[1]).not.toContain(ANSWER);
    expect(loopCtx.output.answerAwaitingClientCommit).toBe(false);
    expect(outcome.kind).toBe("complete");
    expect(tctx.runBlocked).toBe(true);
  });

  it("still checks a long fragile-tier answer the text-only gate would deliver", async () => {
    const emitted: string[] = [];
    const host = makeHost(emitted);
    const loopCtx = new LoopTurnContext({ responseMode: "chat" });
    const tctx = {
      loopCtx,
      role: "main",
      modelProfile: {},
      runBlocked: false,
      forceRequiredToolChoiceThisTurn: false,
      taskBudgetObservedThisTurn: true,
      abortSignal: new AbortController().signal,
      totalOutputBeforeTurn: "",
      lastSubstantialDeliverableBeforeTurn: ""
    } as unknown as TurnContext;
    host.loopGuard.getConsecutiveTextOnlyTurns = () => 1;
    const longAnswer = "The comparison of both quarters follows. ".repeat(200);

    const outcome = await commitAnswerAndFinalize(host, tctx, longAnswer, undefined, false);

    expect(emitted[1]).toContain("table 2: no rows");
    expect(outcome.kind).toBe("complete");
    expect(tctx.runBlocked).toBe(true);
  });
});
