// Pure reducers for assistant rows: stream stubs, commits, discards and the turn rail.
import type { AgentState, MessageCitation, HarnessTextBlock } from "../../contracts/agent-state.js";
import type { PlanStep } from "../../contracts/store-message.js";
import type { MessageMeta } from "./agent-store-message-reducers.js";
import type {
  MessagePresentation,
  LiveTurnPresentation
} from "../../contracts/presentation-types.js";
import { capMessages, resolveGeneratingAfterAssistantCommit } from "./agent-store-reducers.js";
import type { HarnessStopCode } from "../../display-catalog/harness-stop.js";

export function commitStreamingTurnStubState(
  prev: AgentState,
  meta: MessageMeta,
  text: string,
  reasoning: string | undefined,
  agentId: string,
  presentation?: MessagePresentation
): AgentState {
  return {
    ...prev,
    messages: capMessages([
      ...prev.messages,
      {
        ...meta,
        role: "assistant" as const,
        text,
        reasoning,
        agentId,
        ...(presentation ? { presentation } : {})
      }
    ]),
    ...(reasoning?.trim() ? { streamingReasoning: null } : {})
  };
}

export function patchAssistantMessageState(
  prev: AgentState,
  id: string,
  patch: {
    text?: string;
    reasoning?: string;
    presentation?: MessagePresentation;
    turnPresentation?: LiveTurnPresentation;
  }
): AgentState {
  const index = prev.messages.findIndex(
    (message) => message.id === id && message.role === "assistant"
  );
  if (index < 0) return prev;
  const messages = [...prev.messages];
  const current = messages[index]!;
  messages[index] = {
    ...current,
    ...(patch.text !== undefined ? { text: patch.text } : {}),
    ...(patch.reasoning !== undefined ? { reasoning: patch.reasoning } : {}),
    ...(patch.presentation !== undefined ? { presentation: patch.presentation } : {}),
    ...(patch.turnPresentation !== undefined ? { turnPresentation: patch.turnPresentation } : {})
  };
  return {
    ...prev,
    messages,
    ...(patch.reasoning?.trim() ? { streamingReasoning: null } : {})
  };
}

/** Optional presentation handoff when committing an assistant message. */
export type AssistantCommitPresentation = {
  /**
   * When present (including `null`), persist or clear live turn chrome in the
   * same state update as the commit — closes the empty-rail gap where
   * `generating` flips false before `turnPresentation` lands.
   */
  finishedTurnPresentation?: LiveTurnPresentation | null;
  presentation?: MessagePresentation;
  /** Sources the answer itself cites (attachment pages), after the turn's tool sources. */
  citations?: MessageCitation[];
  /** The answer as authored, when the committed text adds citation links (`StoreMessage.modelText`). */
  modelText?: string;
  /** The run was stopped by the harness (`StoreMessage.stopCode`). */
  stopCode?: HarnessStopCode;
  /** Harness blocks inside the answer (`StoreMessage.harnessBlocks`). */
  harnessBlocks?: HarnessTextBlock[];
  /** Plan-mode answer awaiting the user's approval (`StoreMessage.planApproval`). */
  planApproval?: true;
  /** The steps of that plan (`StoreMessage.planSteps`). */
  planSteps?: PlanStep[];
};

/** Drop stale plan-approval markers (the plan was answered or the mode left plan). */
export function stripPlanApprovalMarkersState(state: AgentState): AgentState {
  if (!state.messages.some((message) => message.planApproval)) return state;
  return {
    ...state,
    messages: state.messages.map((message) => {
      if (!message.planApproval) return message;
      const { planApproval: _answered, planSteps: _steps, ...rest } = message;
      return rest;
    })
  };
}

/** Only the newest plan turn awaits approval: marking one retires the older marks. */
function withLatestPlanMarker(
  state: AgentState,
  presentation: AssistantCommitPresentation | undefined
): AgentState {
  return presentation?.planApproval ? stripPlanApprovalMarkersState(state) : state;
}

function applyFinishedTurnHandoff(
  state: AgentState,
  assistantId: string,
  finished: LiveTurnPresentation | null | undefined
): AgentState {
  if (finished === undefined) return state;
  if (finished && finished.steps.length > 0) {
    return finishLiveTurnPresentationState(state, assistantId, finished);
  }
  return {
    ...state,
    liveTurnPresentation: null,
    toolCallRecords: []
  };
}

export function finalizeAssistantMessageState(
  current: AgentState,
  messageId: string,
  text: string,
  agentId?: string,
  reasoning?: string,
  toolCalls?: Array<{
    id: string;
    type: "function";
    function: { name: string; arguments: string };
  }>,
  presentation?: AssistantCommitPresentation
): AgentState {
  const prev = withLatestPlanMarker(current, presentation);
  const hasToolCalls = Array.isArray(toolCalls) && toolCalls.length > 0;
  const hasVisibleText = text.trim().length > 0;
  const index = prev.messages.findIndex(
    (message) => message.id === messageId && message.role === "assistant"
  );
  if (index < 0) return prev;
  const messages = [...prev.messages];
  const previous = messages[index]!;
  messages[index] = {
    ...previous,
    text,
    reasoning: reasoning ?? previous.reasoning,
    agentId: agentId ?? previous.agentId ?? "main",
    ...(hasToolCalls ? { toolCalls } : {}),
    ...(presentation?.presentation ? { presentation: presentation.presentation } : {}),
    ...(presentation?.citations?.length ? { citations: presentation.citations } : {}),
    ...(presentation?.modelText !== undefined ? { modelText: presentation.modelText } : {}),
    ...(presentation?.stopCode ? { stopCode: presentation.stopCode } : {}),
    ...(presentation?.harnessBlocks ? { harnessBlocks: presentation.harnessBlocks } : {}),
    ...(presentation?.planApproval ? { planApproval: true as const } : {}),
    ...(presentation?.planSteps ? { planSteps: presentation.planSteps } : {})
  };
  const generation = resolveGeneratingAfterAssistantCommit({
    hasToolCalls,
    hasVisibleText,
    ...(reasoning !== undefined ? { reasoning } : {}),
    prevGenerationPhase: prev.generationPhase,
    prevGenerationNotice: prev.generationNotice
  });
  const committed: AgentState = {
    ...prev,
    messages,
    streamingText: null,
    streamingReasoning: null,
    ...generation
  };
  return applyFinishedTurnHandoff(committed, messageId, presentation?.finishedTurnPresentation);
}

export function applyAssistantMessageState(
  current: AgentState,
  meta: MessageMeta,
  text: string,
  agentId?: string,
  reasoning?: string,
  toolCalls?: Array<{
    id: string;
    type: "function";
    function: { name: string; arguments: string };
  }>,
  presentation?: AssistantCommitPresentation
): AgentState {
  const prev = withLatestPlanMarker(current, presentation);
  // Keep generating=true when tool calls are present — the loop will
  // continue (execute tools → next LLM turn). Only flip to false when
  // this is a final text-only response with nothing left to do.
  const hasToolCalls = Array.isArray(toolCalls) && toolCalls.length > 0;
  const hasVisibleText = text.trim().length > 0;
  const committed: AgentState = {
    ...prev,
    messages: capMessages([
      ...prev.messages,
      {
        ...meta,
        role: "assistant",
        text,
        reasoning,
        agentId: agentId ?? "main",
        ...(hasToolCalls ? { toolCalls } : {}),
        ...(presentation?.presentation ? { presentation: presentation.presentation } : {}),
        ...(presentation?.citations?.length ? { citations: presentation.citations } : {}),
        ...(presentation?.modelText !== undefined ? { modelText: presentation.modelText } : {}),
        ...(presentation?.stopCode ? { stopCode: presentation.stopCode } : {}),
        ...(presentation?.harnessBlocks ? { harnessBlocks: presentation.harnessBlocks } : {}),
        ...(presentation?.planApproval ? { planApproval: true as const } : {}),
        ...(presentation?.planSteps ? { planSteps: presentation.planSteps } : {})
      }
    ]),
    streamingText: null,
    streamingReasoning: null,
    ...resolveGeneratingAfterAssistantCommit({
      hasToolCalls,
      hasVisibleText,
      ...(reasoning !== undefined ? { reasoning } : {}),
      prevGenerationPhase: prev.generationPhase,
      prevGenerationNotice: prev.generationNotice
    })
  };
  return applyFinishedTurnHandoff(committed, meta.id, presentation?.finishedTurnPresentation);
}

export function discardLastAssistantMessageState(prev: AgentState): AgentState {
  const messages = [...prev.messages];
  const last = messages.at(-1);
  if (last?.role === "assistant") {
    messages.pop();
  }
  return {
    ...prev,
    messages,
    streamingText: null,
    streamingReasoning: null,
    generating: true
  };
}

export function discardAssistantMessageState(prev: AgentState, messageId: string): AgentState {
  const messages = prev.messages.filter(
    (message) => !(message.id === messageId && message.role === "assistant")
  );
  if (messages.length === prev.messages.length) return prev;
  return {
    ...prev,
    messages,
    streamingText: null,
    streamingReasoning: null,
    generating: true
  };
}

/** `meta` is only provided when the caller decided visible streaming text/reasoning exists. */
export function preserveDiscardedAssistantMessageState(
  prev: AgentState,
  meta: MessageMeta | undefined,
  cumulativeReasoning?: string
): AgentState {
  const text = prev.streamingText ?? "";
  const reasoning = cumulativeReasoning ?? prev.streamingReasoning ?? undefined;
  const messages = meta
    ? capMessages([
        ...prev.messages,
        { ...meta, role: "assistant" as const, text, reasoning, agentId: "main" }
      ])
    : prev.messages;
  return {
    ...prev,
    messages,
    streamingText: null,
    streamingReasoning: null,
    generating: true,
    generationPhase: "working"
  };
}

export function finishLiveTurnPresentationState(
  prev: AgentState,
  assistantId: string,
  turnPresentation: LiveTurnPresentation
): AgentState {
  const index = prev.messages.findIndex(
    (message) => message.id === assistantId && message.role === "assistant"
  );
  // Nowhere to attach — keep the live projection so the rail cannot blank.
  if (index < 0) {
    return {
      ...prev,
      liveTurnPresentation: turnPresentation
    };
  }
  const messages = prev.messages.map((message, i) =>
    i === index ? { ...message, turnPresentation } : message
  );
  return {
    ...prev,
    messages,
    liveTurnPresentation: null,
    toolCallRecords: []
  };
}
