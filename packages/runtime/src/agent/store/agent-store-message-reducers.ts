/**
 * Pure state-transition helpers for `AgentStore`'s message timeline
 * (user/assistant/system/tool message commits, patches, and discards). Split
 * out from `agent-store.ts` so the store class stays a thin façade over these
 * behaviors (AGENTS.md: extract message reducers).
 */
import type { SubmitUntrustedInput } from "../provenance/untrusted-content-ledger.js";
import type {
  AgentState,
  MessageCitation,
  StoreDocumentAttachment,
  HarnessTextBlock,
  NoticeArgs,
  NoticeKind,
  NoticePhraseArgs
} from "../../contracts/agent-state.js";
import type {
  InlineWidget,
  SessionMessageOrigin,
  StoreMessage,
  StoreMessageAudience
} from "../../contracts/store-message.js";
import type { ToolOutcomePresentation } from "../airlock/types.js";
import type { HarnessStopCode } from "../../display-catalog/harness-stop.js";
import type {
  LiveTurnPresentation,
  MessagePresentation,
  SubAgentRunPresentation
} from "../../contracts/presentation-types.js";
import { capMessages, resolveGeneratingAfterAssistantCommit } from "./agent-store-reducers.js";
import { isPresentedToolResultError } from "../../tools/tool-result/tool-result-outcome.js";
import { truncate } from "../../utils/text-utils.js";

const TOOL_TEXT_TRUNCATION = "\n…[truncated]";

type MessageMeta = { id: string; order: number; createdAt: number };

export function applyUserMessageState(
  prev: AgentState,
  meta: MessageMeta,
  text: string,
  attachmentPaths?: string[],
  documentAttachments?: StoreDocumentAttachment[],
  checkpointRunId?: string,
  origin: { fromSession?: SessionMessageOrigin; untrustedInput?: SubmitUntrustedInput } = {}
): AgentState {
  const { fromSession, untrustedInput } = origin;
  return {
    ...prev,
    messages: capMessages([
      ...prev.messages,
      {
        ...meta,
        role: "user",
        text,
        agentId: "main",
        ...(attachmentPaths && attachmentPaths.length > 0 ? { attachmentPaths } : {}),
        ...(documentAttachments && documentAttachments.length > 0 ? { documentAttachments } : {}),
        ...(checkpointRunId ? { checkpointRunId } : {}),
        ...(fromSession ? { fromSession } : {}),
        ...(untrustedInput ? { untrustedInput } : {})
      }
    ]),
    generating: true,
    generationPhase: "working",
    liveTurnPresentation: null,
    toolCallRecords: [],
    harnessInlineNotice: null
  };
}

/**
 * A steered queue item joins a RUNNING agent at a turn boundary. Unlike a
 * submit, it must not reset the run: `generating`, the tool-call records and
 * the inline notice stay. The live rail is split instead — steps before the
 * steer move onto the last assistant message above the new bubble, so they
 * stay above it; steps after the steer start a fresh rail below it.
 */
export function applySteeredUserMessageState(
  prev: AgentState,
  meta: MessageMeta,
  text: string,
  split?: { assistantId: string; turnPresentation: LiveTurnPresentation },
  fromSession?: SessionMessageOrigin
): AgentState {
  const attachAt = split
    ? prev.messages.findIndex(
        (message) => message.id === split.assistantId && message.role === "assistant"
      )
    : -1;
  const messages =
    attachAt >= 0
      ? prev.messages.map((message, i) =>
          i === attachAt ? { ...message, turnPresentation: split!.turnPresentation } : message
        )
      : prev.messages;
  return {
    ...prev,
    messages: capMessages([
      ...messages,
      { ...meta, role: "user", text, agentId: "main", ...(fromSession ? { fromSession } : {}) }
    ]),
    // Nowhere to attach the earlier steps: keep them live rather than drop them.
    ...(attachAt >= 0 ? { liveTurnPresentation: null } : {})
  };
}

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
  /** The run was stopped by the harness (`StoreMessage.stopCode`). */
  stopCode?: HarnessStopCode;
  /** Harness blocks inside the answer (`StoreMessage.harnessBlocks`). */
  harnessBlocks?: HarnessTextBlock[];
  /** Plan-mode answer awaiting the user's approval (`StoreMessage.planApproval`). */
  planApproval?: true;
};

/** Drop stale plan-approval markers (the plan was answered or the mode left plan). */
export function stripPlanApprovalMarkersState(state: AgentState): AgentState {
  if (!state.messages.some((message) => message.planApproval)) return state;
  return {
    ...state,
    messages: state.messages.map((message) => {
      if (!message.planApproval) return message;
      const { planApproval: _answered, ...rest } = message;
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
    ...(presentation?.stopCode ? { stopCode: presentation.stopCode } : {}),
    ...(presentation?.harnessBlocks ? { harnessBlocks: presentation.harnessBlocks } : {}),
    ...(presentation?.planApproval ? { planApproval: true as const } : {})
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
        ...(presentation?.stopCode ? { stopCode: presentation.stopCode } : {}),
        ...(presentation?.harnessBlocks ? { harnessBlocks: presentation.harnessBlocks } : {}),
        ...(presentation?.planApproval ? { planApproval: true as const } : {})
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

export function applySystemMessageState(
  prev: AgentState,
  meta: MessageMeta,
  text: string,
  audience?: StoreMessageAudience,
  subAgentRun?: SubAgentRunPresentation,
  notice?: { kind: NoticeKind; args: NoticeArgs; phrases?: NoticePhraseArgs },
  modelText?: string
): AgentState {
  return {
    ...prev,
    messages: capMessages([
      ...prev.messages,
      {
        ...meta,
        role: "system",
        text,
        ...(audience ? { audience } : {}),
        ...(subAgentRun ? { subAgentRun } : {}),
        ...(notice ? { noticeKind: notice.kind } : {}),
        ...(notice && Object.keys(notice.args).length > 0 ? { noticeArgs: notice.args } : {}),
        ...(notice?.phrases ? { noticePhrases: notice.phrases } : {}),
        ...(modelText !== undefined && modelText !== text ? { modelText } : {})
      }
    ])
  };
}

/**
 * Replace the run record of the newest open run of `agentId` (one message,
 * new object — the messages delta ships it as one upsert).
 */
export function updateSubAgentRunState(
  prev: AgentState,
  agentId: string,
  update: (run: SubAgentRunPresentation) => SubAgentRunPresentation
): AgentState {
  for (let index = prev.messages.length - 1; index >= 0; index -= 1) {
    const message = prev.messages[index]!;
    const run = message.subAgentRun;
    if (!run || run.agentId !== agentId) continue;
    if (run.status !== "running") return prev;
    const next = update(run);
    if (next === run) return prev;
    const messages = prev.messages.slice();
    messages[index] = { ...message, subAgentRun: next };
    return { ...prev, messages };
  }
  return prev;
}

export function applyToolMessageState(
  prev: AgentState,
  meta: MessageMeta,
  text: string,
  toolName?: string,
  toolCallId?: string,
  citations?: MessageCitation[],
  inlineWidget?: InlineWidget,
  toolOutcome?: ToolOutcomePresentation,
  presentation?: MessagePresentation,
  modelText?: string
): AgentState {
  const MAX_TOOL_TEXT = 32_768;
  /** Model channel may keep more than the GUI summary — cold restore needs body. */
  const MAX_MODEL_TOOL_TEXT = 96_768;
  const storedText = truncate(text, MAX_TOOL_TEXT, TOOL_TEXT_TRUNCATION);
  const storedModelText =
    modelText !== undefined && modelText !== text
      ? truncate(modelText, MAX_MODEL_TOOL_TEXT, TOOL_TEXT_TRUNCATION)
      : undefined;
  const record: StoreMessage = {
    ...meta,
    role: "tool",
    text: storedText,
    ...(storedModelText !== undefined ? { modelText: storedModelText } : {}),
    isError: isPresentedToolResultError(storedText, toolOutcome, storedModelText),
    ...(toolOutcome ? { toolOutcome } : {}),
    ...(toolName !== undefined ? { toolName } : {}),
    ...(toolCallId !== undefined ? { toolCallId } : {}),
    ...(citations !== undefined && citations.length > 0 ? { citations } : {}),
    ...(inlineWidget !== undefined ? { inlineWidget } : {}),
    ...(presentation !== undefined ? { presentation } : {})
  };
  const existingIndex =
    toolCallId === undefined
      ? -1
      : prev.messages.findLastIndex(
          (message) => message.role === "tool" && message.toolCallId === toolCallId
        );
  if (existingIndex < 0) {
    return { ...prev, messages: capMessages([...prev.messages, record]) };
  }
  const messages = [...prev.messages];
  const previous = messages[existingIndex]!;
  messages[existingIndex] = {
    ...record,
    id: previous.id,
    order: previous.order,
    createdAt: previous.createdAt,
    ...(previous.presentation && !presentation ? { presentation: previous.presentation } : {})
  };
  return { ...prev, messages };
}

export function updateToolPresentationByCallIdState(
  prev: AgentState,
  toolCallId: string,
  patch: { argsPreview?: string; presentation?: MessagePresentation; subAgentId?: string }
): AgentState {
  const index = prev.messages.findLastIndex(
    (message) => message.role === "tool" && message.toolCallId === toolCallId
  );
  if (index < 0) return prev;
  const messages = [...prev.messages];
  const current = messages[index]!;
  const base = patch.presentation ?? current.presentation;
  if (!base) return prev;
  messages[index] = {
    ...current,
    presentation: {
      ...base,
      ...(patch.argsPreview ? { argsPreview: patch.argsPreview } : {}),
      ...(patch.subAgentId ? { subAgentId: patch.subAgentId } : {})
    },
    ...(base.phase === "failed" || base.phase === "cancelled"
      ? {
          text: base.summary?.trim() || current.text,
          ...(base.phase === "failed" ? { isError: true } : {})
        }
      : {})
  };
  return { ...prev, messages };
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

/** Set the outline title of user messages by id; a title already set stays. */
export function setRequestTitlesState(
  prev: AgentState,
  titles: ReadonlyMap<string, string>
): AgentState {
  let changed = false;
  const messages = prev.messages.map((message) => {
    const title = message.role === "user" ? titles.get(message.id) : undefined;
    if (!title || message.requestTitle) return message;
    changed = true;
    return { ...message, requestTitle: title };
  });
  return changed ? { ...prev, messages } : prev;
}
