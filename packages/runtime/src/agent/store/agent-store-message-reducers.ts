/**
 * Pure state-transition helpers for `AgentStore`'s message timeline
 * (user/assistant/system/tool message commits, patches, and discards). Split
 * out from `agent-store.ts` so the store class stays a thin façade over these
 * behaviors (AGENTS.md: extract message reducers).
 */
import { pullRequestNewsText } from "../pull-request-care/pull-request-news-text.js";
import { collapseOpenTurnRails, foldRunFiles } from "../presentation/turn-rail-owner.js";
import { isPreview } from "../presentation/preview-step.js";
import type {
  AgentState,
  MessageCitation,
  StoreDocumentAttachment,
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
import type {
  LiveTurnPresentation,
  MessagePresentation,
  SubAgentRunPresentation
} from "../../contracts/presentation-types.js";
import { capMessages } from "./agent-store-reducers.js";
import {
  declaresCancelledResult,
  isPresentedToolResultError,
  stoppedCallText
} from "../../tools/tool-result/tool-result-outcome.js";
import { truncate } from "../../utils/text-utils.js";

const TOOL_TEXT_TRUNCATION = "\n…[truncated]";

/** What a user-role row says about where it came from when the user did not type it. */
export type UserMessageOrigin = Pick<
  StoreMessage,
  "fromSession" | "pullRequestNews" | "untrustedInput"
>;

export type MessageMeta = { id: string; order: number; createdAt: number };

export function applyUserMessageState(
  prev: AgentState,
  meta: MessageMeta,
  text: string,
  attachmentPaths?: string[],
  documentAttachments?: StoreDocumentAttachment[],
  checkpointRunId?: string,
  origin: UserMessageOrigin = {}
): AgentState {
  const { fromSession, pullRequestNews, untrustedInput } = origin;
  return {
    ...prev,
    messages: capMessages([
      ...prev.messages,
      {
        ...meta,
        role: "user",
        ...(pullRequestNews
          ? { text: pullRequestNewsText(pullRequestNews), modelText: text }
          : { text }),
        agentId: "main",
        ...(attachmentPaths && attachmentPaths.length > 0 ? { attachmentPaths } : {}),
        ...(documentAttachments && documentAttachments.length > 0 ? { documentAttachments } : {}),
        ...(checkpointRunId ? { checkpointRunId } : {}),
        ...(fromSession ? { fromSession } : {}),
        ...(pullRequestNews ? { pullRequestNews } : {}),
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
  fromSession?: SessionMessageOrigin,
  joinsRun = true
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
      // The turn above the steered bubble is finished: its steps sit on one row.
      ...foldRunFiles(collapseOpenTurnRails(messages)),
      {
        ...meta,
        role: "user",
        text,
        agentId: "main",
        ...(joinsRun ? { continuesRun: true as const } : {}),
        ...(fromSession ? { fromSession } : {})
      }
    ]),
    // Nowhere to attach the earlier steps: keep them live rather than drop them.
    ...(attachAt >= 0 ? { liveTurnPresentation: null } : {})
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

/** What a run left behind when it ended early: true only until the run goes on. */
const ENDED_EARLY: ReadonlySet<NoticeKind> = new Set(["run_stopped", "run_interrupted"]);

/** The newest turn goes on, so its "stopped" line leaves the chat. */
export function resumeTurnState(prev: AgentState): AgentState {
  const turnStart = prev.messages.findLastIndex((message) => message.role === "user");
  const messages = prev.messages.map((message, index) =>
    index > turnStart && message.noticeKind !== undefined && ENDED_EARLY.has(message.noticeKind)
      ? { ...message, audience: "control" as const }
      : message
  );
  return { ...prev, messages };
}

/**
 * Replace the run record of the newest open run of `agentId` (one message,
 * new object — the messages delta ships it as one upsert).
 */
export function updateSubAgentRunState(
  prev: AgentState,
  agentId: string,
  update: (run: SubAgentRunPresentation) => SubAgentRunPresentation,
  transcript?: StoreMessage[]
): AgentState {
  for (let index = prev.messages.length - 1; index >= 0; index -= 1) {
    const message = prev.messages[index]!;
    const run = message.subAgentRun;
    if (!run || run.agentId !== agentId) continue;
    if (run.status !== "running") return prev;
    const next = update(run);
    if (next === run) return prev;
    const messages = prev.messages.slice();
    messages[index] = {
      ...message,
      subAgentRun: next,
      ...(transcript ? { subAgentTranscript: transcript } : {})
    };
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
    // A preview's call was not executed, a test run with failed tests did its job, and a call that was
    // called off did not break: no failure of any.
    isError:
      !isPreview(presentation) &&
      presentation?.tone === undefined &&
      !declaresCancelledResult(modelText ?? text) &&
      isPresentedToolResultError(storedText, toolOutcome, storedModelText),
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
          // The row's text is its step title until a result replaces the row.
          ...(base.phase === "cancelled" ? { modelText: stoppedCallText(current.toolName) } : {}),
          ...(base.phase === "failed" ? { isError: true } : {})
        }
      : {})
  };
  return { ...prev, messages };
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
