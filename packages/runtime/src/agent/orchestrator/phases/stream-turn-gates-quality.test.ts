import { describe, expect, it, vi } from "vitest";

import { ToolSurfaceState } from "../host-tool-surface-state.js";
import type { ToolRequestSnapshot } from "../../turn/tool-call/tool-snapshot.js";
import { resolveReasoningOnlyRetryLimits } from "../../policy/harness-strictness.js";
import { LoopTurnContext } from "../loop-turn/loop-turn-context.js";
import { retryCause, type RetryTurn } from "./complete-turn.js";
import {
  STREAM_TURN_GATES,
  STREAM_TURN_GATE_ORDER,
  runStreamTurnGateList
} from "./stream-turn-gates.js";
import type {
  StreamTurnGateHelpers,
  StreamTurnGateMutableState
} from "./stream-turn-gates-shared.js";
import type { OrchestratorHost, TurnContext } from "./types.js";
import { SubmitInputState } from "../host-submit-input-state.js";
import { hostStub } from "../host-stub-test-support.js";

/** The gates that judge the shape of what arrived, from the call rewrite to truncated writes. */
const SHAPE_GATES = STREAM_TURN_GATES.slice(
  STREAM_TURN_GATE_ORDER.indexOf("inbound-rewrite"),
  STREAM_TURN_GATE_ORDER.indexOf("truncated-write") + 1
);

type GateArgs = Parameters<typeof runStreamTurnGateList>;

/** Runs the shape gates on a stubbed host: a stub carries only what the gate under test reads. */
const handleQualityAndToolIntegrity = (
  host: object,
  tctx: GateArgs[2],
  state: GateArgs[3],
  helpers: GateArgs[4]
): ReturnType<typeof runStreamTurnGateList> =>
  runStreamTurnGateList(SHAPE_GATES, host as GateArgs[1], tctx, state, helpers);

describe("stream turn gates", () => {
  it("keeps the golden decision order", () => {
    expect(STREAM_TURN_GATE_ORDER).toEqual([
      "repetition-cut",
      "write-path-cut",
      "fabrication-cut",
      "cut-tool-call",
      "malformed-tool-json",
      "inbound-rewrite",
      "empty-turn",
      "tool-snapshot-miss",
      "truncated-write",
      "answer-channel",
      "cut-answer"
    ]);
  });
});

function submitInputOf(traceSubmitId: string): SubmitInputState {
  const submitInput = new SubmitInputState();
  submitInput.beginTrace(traceSubmitId, undefined);
  return submitInput;
}

function thinkingOnlyFixture(allowed: boolean, attempt = allowed ? 1 : 65) {
  const history = { addMessage: vi.fn(), getHistory: vi.fn(() => []) };
  const emitTurnEndedToClient = vi.fn();
  const recordRecovery = vi.fn((input: Record<string, unknown>, limit: number) => ({
    ...input,
    scopeId: "submit-1",
    attempt,
    allowed,
    limit
  }));
  const host = hostStub<OrchestratorHost>({
    owner: {},
    responseMode: "code",
    toolSurface: new ToolSurfaceState(),
    history,
    emitTurnEndedToClient,
    recordRecovery,
    registry: { has: vi.fn(() => false) },
    maybeRefreshToolsForContext: vi.fn(async () => null),
    loopGuard: { recordTurn: vi.fn(), clearTrulyEmptyStreak: vi.fn() },
    acc: { isTruncated: false, toolCalls: [], cutToolCall: () => undefined }
  });
  const tctx = {
    loopCtx: new LoopTurnContext(),
    modelProfile: { preferredEditFormat: "diff" }
  } as unknown as TurnContext;
  const state: StreamTurnGateMutableState = { toolCalls: [], content: "" };
  const helpers: StreamTurnGateHelpers = {
    reasoningContentForTurn: "I will inspect the options before acting.",
    finishVisibleChatTurn: vi.fn(),
    setRecoveryControl: vi.fn(),
    setStreamRetryText: vi.fn()
  };
  return { host, tctx, state, helpers, history, emitTurnEndedToClient, recordRecovery };
}

describe("thinking-only recovery budget", () => {
  it("brands an allowed thinking-only continuation with its finite submit budget", async () => {
    const fixture = thinkingOnlyFixture(true);
    const outcome = await handleQualityAndToolIntegrity(
      fixture.host,
      fixture.tctx,
      fixture.state,
      fixture.helpers
    );

    expect(outcome?.kind).toBe("retry_turn");
    expect(retryCause(outcome as RetryTurn)).toEqual({
      kind: "recovery",
      budgetKey: "reasoning_only",
      attempt: 1,
      limit: resolveReasoningOnlyRetryLimits("local_fragile").window
    });
    expect(fixture.recordRecovery).toHaveBeenCalledWith(
      expect.objectContaining({ budgetKey: "reasoning_only", scope: "submit" }),
      resolveReasoningOnlyRetryLimits("local_fragile").window,
      expect.objectContaining({ budgetKey: "reasoning_only:ceiling" })
    );
    expect(fixture.emitTurnEndedToClient).toHaveBeenCalledOnce();
  });

  it("fails open to the normal final gates after exhaustion", async () => {
    const fixture = thinkingOnlyFixture(false);
    const outcome = await handleQualityAndToolIntegrity(
      fixture.host,
      fixture.tctx,
      fixture.state,
      fixture.helpers
    );

    expect(outcome).toEqual({
      kind: "turn_ready",
      toolCalls: [],
      content: "",
      reasoningContent: fixture.helpers.reasoningContentForTurn
    });
    expect(fixture.emitTurnEndedToClient).not.toHaveBeenCalled();
    expect(fixture.history.addMessage).not.toHaveBeenCalled();
  });
});

function toolGateFixture(options: {
  toolCalls: string[];
  offered: string[];
  capability?: string[];
  allowed: boolean;
  refreshed?: boolean;
}) {
  const recordRecovery = vi.fn((input: Record<string, unknown>, limit: number) => ({
    ...input,
    scopeId: "submit-1",
    attempt: options.allowed ? 1 : 3,
    allowed: options.allowed,
    limit
  }));
  const transitionTurn = vi.fn();
  const history = { addMessage: vi.fn(), getHistory: vi.fn(() => []) };
  const toolSurface = new ToolSurfaceState();
  toolSurface.setSubAgentTools((options.capability ?? []).map((name) => ({ name })) as never);
  toolSurface.setActiveToolSnapshot({
    executableToolNames: new Set(options.offered),
    toolSpecs: options.offered.map((name) => ({ function: { name } }))
  } as unknown as ToolRequestSnapshot);
  const host = hostStub<OrchestratorHost>({
    owner: {},
    responseMode: "code",
    history,
    recordRecovery,
    transitionTurn,
    emitTurnEndedToClient: vi.fn(),
    discardVisibleAssistantTurn: vi.fn(),
    registry: { has: vi.fn(() => false) },
    toolSurface,
    maybeRefreshToolsForContext: vi.fn(async () =>
      options.refreshed ? recordRecovery({ budgetKey: "tool_refresh_global" }, 3) : null
    ),
    loopGuard: { recordTurn: vi.fn(), clearTrulyEmptyStreak: vi.fn() },
    acc: { isTruncated: false, toolCalls: [], cutToolCall: () => undefined },
    activeRunControls: new Map()
  });
  const loopCtx = new LoopTurnContext();
  loopCtx.output.setDeliverable("");
  const tctx = {
    loopCtx,
    runBlocked: false,
    modelProfile: { preferredEditFormat: "replace" }
  } as unknown as TurnContext;
  const state: StreamTurnGateMutableState = {
    toolCalls: options.toolCalls.map((name, i) => ({
      id: `call-${i}`,
      type: "function" as const,
      function: { name, arguments: "{}" }
    })),
    content: "Working on it."
  };
  const helpers: StreamTurnGateHelpers = {
    reasoningContentForTurn: undefined,
    finishVisibleChatTurn: vi.fn(),
    setRecoveryControl: vi.fn(),
    setStreamRetryText: vi.fn()
  };
  return { host, tctx, state, helpers, transitionTurn };
}

describe("tool-integrity stream gates", () => {
  it("ends an unrestorable surface miss as a blocked soft-stop", async () => {
    const fixture = toolGateFixture({
      toolCalls: ["workspace_search"],
      offered: ["workspace_read"],
      capability: ["workspace_search"],
      allowed: true,
      refreshed: false
    });
    const outcome = await handleQualityAndToolIntegrity(
      fixture.host,
      fixture.tctx,
      fixture.state,
      fixture.helpers
    );
    expect(outcome?.kind).toBe("complete");
    expect(fixture.tctx.runBlocked).toBe(true);
    expect(fixture.transitionTurn).toHaveBeenCalledWith("blocked", "surface_miss_exhausted");
  });

  it("passes true unknown names through to the executor's tool-result error", async () => {
    const fixture = toolGateFixture({
      toolCalls: ["workspace_read", "frobnicate_widget"],
      offered: ["workspace_read"],
      allowed: true
    });
    const outcome = await handleQualityAndToolIntegrity(
      fixture.host,
      fixture.tctx,
      fixture.state,
      fixture.helpers
    );
    expect(outcome).toBeNull();
    // No stream gate owns unknown names: the call runs, the executor answers
    // "not available in this request snapshot", record-results refreshes.
    expect(fixture.state.toolCalls.map((call) => call.function.name)).toEqual([
      "workspace_read",
      "frobnicate_widget"
    ]);
    expect(fixture.helpers.setStreamRetryText).not.toHaveBeenCalled();
    expect(fixture.tctx.loopCtx.activeRecoveryMode).toBeNull();
    expect([...fixture.host.activeRunControls.keys()]).toEqual([]);
    expect(fixture.transitionTurn).not.toHaveBeenCalled();
  });
});

describe("empty-response recovery arms only after the budget verdict", () => {
  it("leaves no stream-retry contract behind when the budget is exhausted", async () => {
    const fixture = toolGateFixture({ toolCalls: [], offered: [], allowed: false });
    fixture.state.content = "";
    (fixture.host as unknown as { loopGuard: Record<string, unknown> }).loopGuard = {
      recordTurn: vi.fn(),
      clearTrulyEmptyStreak: vi.fn(),
      recordTrulyEmptyTurn: vi.fn(),
      getConsecutiveTrulyEmptyTurns: vi.fn(() => 3)
    };
    const outcome = await handleQualityAndToolIntegrity(
      fixture.host,
      fixture.tctx,
      fixture.state,
      fixture.helpers
    );
    expect(outcome?.kind).toBe("complete");
    expect(fixture.helpers.setStreamRetryText).not.toHaveBeenCalled();
    expect(fixture.transitionTurn).toHaveBeenCalledWith("blocked", "empty_response_exhausted");
  });
});

describe("empty response with an earlier answer in a chat run", () => {
  const earlierAnswer = "The quarterly summary is ready and covers every region. ".repeat(6).trim();

  function emptyChatFixture(partialDeliverables: string[]) {
    const fixture = toolGateFixture({ toolCalls: [], offered: [], allowed: true });
    fixture.state.content = "";
    fixture.tctx.loopCtx.output.setDeliverable(earlierAnswer);
    Object.assign(fixture.host, {
      responseMode: "chat",
      id: "agent-1",
      submitInput: submitInputOf("submit-1"),
      turnState: { current: "streaming" },
      unresolvedPartialDeliverables: new Set(partialDeliverables),
      loopGuard: {
        recordTurn: vi.fn(),
        clearTrulyEmptyStreak: vi.fn(),
        recordTrulyEmptyTurn: vi.fn(),
        getConsecutiveTrulyEmptyTurns: vi.fn(() => 1)
      }
    });
    return fixture;
  }

  it("completes gracefully when no partial deliverable is pending", async () => {
    const fixture = emptyChatFixture([]);
    const outcome = await handleQualityAndToolIntegrity(
      fixture.host,
      fixture.tctx,
      fixture.state,
      fixture.helpers
    );
    expect(outcome?.kind).toBe("complete");
    expect(fixture.host.emitTurnEndedToClient).toHaveBeenCalledOnce();
  });

  it("hands the earlier answer to the finalize gates while a partial deliverable is pending", async () => {
    const fixture = emptyChatFixture(["report.xlsx"]);
    const outcome = await handleQualityAndToolIntegrity(
      fixture.host,
      fixture.tctx,
      fixture.state,
      fixture.helpers
    );
    expect(outcome).toEqual({
      kind: "turn_ready",
      toolCalls: [],
      content: earlierAnswer,
      reasoningContent: ""
    });
    expect(fixture.host.emitTurnEndedToClient).not.toHaveBeenCalled();
    expect(fixture.tctx.loopCtx.output.completedNormally).toBe(false);
  });
});

describe("thinking-only ceiling", () => {
  it("spends a never-refunded ceiling before the refundable window", async () => {
    const fixture = thinkingOnlyFixture(true);
    await handleQualityAndToolIntegrity(fixture.host, fixture.tctx, fixture.state, fixture.helpers);
    // One attempt, one recovery event: the window and the ceiling are charged together.
    const calls = fixture.recordRecovery.mock.calls as unknown as Array<
      [Record<string, unknown>, number, { budgetKey: string; limit: number }?]
    >;
    expect(calls.map(([input]) => input.budgetKey)).toEqual(["reasoning_only"]);
    expect(calls[0]?.[2]).toEqual({
      budgetKey: "reasoning_only:ceiling",
      limit: resolveReasoningOnlyRetryLimits("local_fragile").ceiling
    });
    expect(resolveReasoningOnlyRetryLimits("local_fragile").ceiling).toBeLessThanOrEqual(64);
  });
});
