import type { ProviderMessage } from "../provider/openai-compatible-gateway.js";
import type { StoreMessage } from "../contracts/store-message.js";
import type { AgentState } from "../contracts/agent-state.js";
import { authoredAnswerText } from "../utils/authored-answer-text.js";
import { buildAgedDocumentContextStub } from "./document-attachment-context.js";
import { latestCompletedCheckpoint } from "../sessions/compaction-checkpoint.js";
import {
  CONTEXT_BRIDGE_HEADER,
  isContextBridgeMessage
} from "./turn/history/history-manager-types.js";

/**
 * Keep the first `retainUserTurns` user turns (and everything between them) from
 * a live provider history. Used by rewind/regenerate/edit so we never rebuild
 * model-facing history from store display stubs (H3 / AGENTS.md).
 */
export function truncateProviderHistoryToUserTurns(
  history: ProviderMessage[],
  retainUserTurns: number
): ProviderMessage[] {
  if (retainUserTurns <= 0) return [];
  let seen = 0;
  for (let i = 0; i < history.length; i++) {
    if (history[i]!.role === "user") {
      seen += 1;
      if (seen > retainUserTurns) {
        return history.slice(0, i).map((message) => ({ ...message }));
      }
    }
  }
  return history.map((message) => ({ ...message }));
}

export function countStoreUserTurns(messages: StoreMessage[]): number {
  return messages.filter((message) => message.role === "user" && message.text.trim().length > 0)
    .length;
}

/**
 * Drop the last `userTurns` user turns of a live history that starts with a
 * context bridge. The bridge replaced the older turns, so the retained store
 * count (which still counts them) cannot be applied from the start. Null when
 * the cut would reach past the user turns that follow the bridge.
 */
function dropTrailingUserTurns(
  history: ProviderMessage[],
  userTurns: number
): ProviderMessage[] | null {
  if (userTurns <= 0) return history.map((message) => ({ ...message }));
  let seen = 0;
  for (let i = history.length - 1; i >= 1; i--) {
    if (history[i]!.role !== "user") continue;
    seen += 1;
    if (seen === userTurns) return history.slice(0, i).map((message) => ({ ...message }));
  }
  return null;
}

/**
 * Prefer slicing live full-fidelity history. Fall back to the store projection
 * only when there is no live orchestrator (cold start / session load) or when
 * the live history's context bridge no longer describes the retained
 * transcript: a rewind, edit or regenerate that removed the checkpoint row
 * leaves a bridge that summarizes turns which no longer happened.
 */
export function resolveHistoryAfterConversationTruncate(options: {
  liveHistory: ProviderMessage[] | null | undefined;
  retainedStoreMessages: StoreMessage[];
  /** The transcript before the truncation. */
  previousStoreMessages?: readonly StoreMessage[];
  coldStartState: AgentState;
}): ProviderMessage[] {
  const { liveHistory, retainedStoreMessages, coldStartState } = options;
  if (liveHistory && liveHistory.length > 0) {
    if (!isContextBridgeMessage(liveHistory[0])) {
      return truncateProviderHistoryToUserTurns(
        liveHistory,
        countStoreUserTurns(retainedStoreMessages)
      );
    }
    const previous = options.previousStoreMessages;
    const checkpoint = previous && latestCompletedCheckpoint(previous);
    const stillStored = Boolean(
      checkpoint && latestCompletedCheckpoint(retainedStoreMessages)?.summary === checkpoint.summary
    );
    const removed = previous
      ? countStoreUserTurns([...previous]) - countStoreUserTurns(retainedStoreMessages)
      : 0;
    const kept = stillStored ? dropTrailingUserTurns(liveHistory, removed) : null;
    if (kept) return kept;
  }
  return toProviderHistoryMessages(
    { ...coldStartState, messages: retainedStoreMessages },
    Number.MAX_SAFE_INTEGER
  );
}

/**
 * Workspace-relative tool path for a stored attachment, derived from the
 * runtime-owned store layout markers (chat `uploads/…`, code
 * `.mokun/attachments/…`). Never invents a path for anything else.
 */
export function storedAttachmentToolPath(storedPath: string): string | undefined {
  const normalized = storedPath.replace(/\\/g, "/");
  // Chat uploads under `<project>/uploads/<slug>/…` sit outside the session
  // root: keep them absolute — a relative `uploads/…` would name a file that
  // does not exist.
  if (
    normalized.startsWith("/") &&
    normalized.includes("/uploads/") &&
    !/\/chats\/[^/]+\/uploads\//.test(normalized) &&
    !normalized.includes("/.mokun/attachments/")
  ) {
    return normalized;
  }
  for (const marker of ["/.mokun/attachments/", "/uploads/"]) {
    const index = normalized.lastIndexOf(marker);
    if (index >= 0) return normalized.slice(index + 1);
  }
  if (normalized.startsWith("uploads/") || normalized.startsWith(".mokun/attachments/")) {
    return normalized;
  }
  return normalized && !normalized.startsWith("/") ? normalized : undefined;
}

/** A stored row the model sees on a cold start (same rule as `toProviderHistoryMessages`). */
export function isModelVisibleStoreMessage(m: StoreMessage): boolean {
  // A system row is the user's notice; only one that carries a model-facing sentence reaches the model.
  if (m.role === "system") return (m.modelText ?? "").trim().length > 0;
  if (m.role === "user") return m.text.trim().length > 0;
  if (m.role === "assistant") {
    return (
      authoredAnswerText(m).trim().length > 0 || (m.toolCalls && m.toolCalls.length > 0) === true
    );
  }
  if (m.role === "tool") {
    const toolBody = (m.modelText ?? m.text).trim();
    return toolBody.length > 0 && !!m.toolCallId;
  }
  return false;
}

/**
 * The store projection a cold start seeds from. With a completed compaction
 * checkpoint the history is the bridge (the exact text the live head carried)
 * followed by the stored messages from the checkpoint's boundary on, capped by
 * the same user-turn rule as without one. The active brief survives the cut
 * the way it does live: when the window starts mid-request, the request's user
 * message is re-seated behind the bridge.
 */
export function toProviderHistoryMessages(
  state: AgentState,
  maxMessages: number
): ProviderMessage[] {
  const relevant = state.messages.filter(isModelVisibleStoreMessage);

  // maxMessages refers to user turns, not raw messages. A single user turn
  // can produce 5-15 raw messages (assistant + tool calls + tool results).
  // Counting raw messages causes the model to lose context far too quickly.
  let userTurnsSeen = 0;
  let cutoffIndex = 0;
  if (maxMessages <= 0) {
    cutoffIndex = relevant.length;
  } else {
    for (let i = relevant.length - 1; i >= 0; i--) {
      if (relevant[i]!.role === "user") {
        userTurnsSeen++;
        cutoffIndex = i; // include the earliest retained user turn
        if (userTurnsSeen >= maxMessages) {
          break;
        }
      }
    }
  }
  const checkpoint = maxMessages > 0 ? latestCompletedCheckpoint(state.messages) : undefined;
  const boundaryOrder = checkpoint?.boundaryOrder;
  const firstRetained =
    boundaryOrder === undefined ? 0 : relevant.findIndex((m) => m.order >= boundaryOrder);
  const boundaryIndex = firstRetained < 0 ? relevant.length : firstRetained;
  const windowStart = Math.max(cutoffIndex, boundaryIndex);
  const recent = relevant.slice(windowStart);

  // Drop leading tool messages to avoid dangling tool messages without
  // a matching assistant message.
  let startIndex = 0;
  while (startIndex < recent.length && recent[startIndex]!.role === "tool") {
    startIndex++;
  }
  const windowMessages = recent.slice(startIndex);
  // A window without any user message keeps the request's user message behind
  // the bridge (the live head does the same: `findDroppedActiveBriefIndex`).
  const activeBrief =
    checkpoint && !windowMessages.some((m) => m.role === "user")
      ? relevant.slice(0, windowStart).findLast((m) => m.role === "user")
      : undefined;
  const trimmed = activeBrief ? [activeBrief, ...windowMessages] : windowMessages;

  const projected = projectToProviderMessages(trimmed);
  if (!checkpoint) return projected;
  return [
    { role: "system", content: `${CONTEXT_BRIDGE_HEADER}${checkpoint.summary}` },
    ...projected
  ];
}

/** Every model-visible stored row as provider messages: no window, no bridge. */
export function toFullProviderHistoryMessages(state: AgentState): ProviderMessage[] {
  return projectToProviderMessages(state.messages.filter(isModelVisibleStoreMessage));
}

function documentIdentityStub(documents: NonNullable<StoreMessage["documentAttachments"]>): string {
  return buildAgedDocumentContextStub(
    [
      "[DOC_CONTEXT]",
      ...documents.map((doc) => {
        // The store keeps absolute paths; the model-facing layout is
        // relative to the chat session root (uploads/<file> — see
        // chat-session-layout / Chat storage layout in AGENTS.md).
        // Derive deterministically from the uploads marker; omit
        // path= when the layout marker is absent rather than
        // inventing a path.
        const toolPath = doc.originalPath ? storedAttachmentToolPath(doc.originalPath) : undefined;
        const attrs = [
          ...(doc.id ? [`id="${doc.id}"`] : []),
          ...(doc.filename ? [`filename="${doc.filename}"`] : []),
          ...(toolPath ? [`path="${toolPath}"`] : []),
          ...(doc.kind ? [`kind="${doc.kind}"`] : [])
        ].join(" ");
        return `<document ${attrs} />`;
      })
    ].join("\n")
  );
}

function userProviderMessage(m: StoreMessage): ProviderMessage {
  // If images were attached to this message, note them in the text so the
  // model knows images were part of the conversation. The actual image data
  // is only available for the current turn via pendingAttachments; for
  // history messages we preserve awareness that images existed.
  const sent = m.modelText ?? m.text;
  let text = sent;
  if (m.attachmentPaths && m.attachmentPaths.length > 0) {
    const imageNote = m.attachmentPaths
      .map((p) => {
        const name = p.split("/").pop() ?? p;
        const toolPath = storedAttachmentToolPath(p);
        return toolPath
          ? `[attached image: ${name} path="${toolPath}"]`
          : `[attached image: ${name}]`;
      })
      .join(" ");
    text = `${imageNote}\n\n${sent}`;
  }
  // Cold-start identity stub for document attachments: the extracted
  // full text was never stored (by design — the store is a display
  // projection), but the model must still KNOW the attachment existed
  // and where it lives, or it starts hunting uploads/. Path-preserving
  // stub only — never model content; the model reads the file on demand
  // through its path= (workspace_read / run_analysis).
  if (m.documentAttachments?.length) {
    text = `${text}\n${documentIdentityStub(m.documentAttachments)}`;
  }
  return { role: "user", content: text };
}

/** Keeps only the calls whose result is present and records them as emitted. */
function assistantProviderMessage(
  m: StoreMessage,
  availableToolResultIds: ReadonlySet<string>,
  emittedToolCallIds: Set<string>
): ProviderMessage {
  const validToolCalls =
    m.toolCalls && m.toolCalls.length > 0
      ? m.toolCalls.filter((tc) => availableToolResultIds.has(tc.id))
      : [];
  const msg: ProviderMessage = {
    role: "assistant",
    content: validToolCalls.length > 0 ? "" : authoredAnswerText(m)
  };
  if (m.toolCalls && m.toolCalls.length > 0) {
    if (validToolCalls.length > 0) {
      msg.tool_calls = validToolCalls;
      for (const toolCall of validToolCalls) {
        emittedToolCallIds.add(toolCall.id);
      }
    }
  }
  if (m.reasoning) {
    msg.reasoning_content = m.reasoning;
  }
  return msg;
}

/**
 * Store rows → provider messages. Assistant tool calls are only provider-valid
 * when their result is present, and a result only after its call was emitted.
 */
function projectToProviderMessages(trimmed: StoreMessage[]): ProviderMessage[] {
  // Collect all tool_call_ids with result messages in the trimmed history.
  // Assistant tool_calls are only provider-valid when their result is still
  // present, and tool result messages are only valid after their assistant call
  // has also been emitted below.
  const availableToolResultIds = new Set<string>();
  for (const m of trimmed) {
    if (m.role === "tool" && m.toolCallId) {
      availableToolResultIds.add(m.toolCallId);
    }
  }
  const emittedToolCallIds = new Set<string>();

  return trimmed
    .map((m: StoreMessage): ProviderMessage | null => {
      if (m.role === "user") return userProviderMessage(m);
      if (m.role === "assistant") {
        return assistantProviderMessage(m, availableToolResultIds, emittedToolCallIds);
      }
      if (m.role === "tool") {
        if (!m.toolCallId || !emittedToolCallIds.has(m.toolCallId)) {
          return null;
        }
        return {
          role: "tool",
          content: m.modelText ?? m.text,
          tool_call_id: m.toolCallId
        };
      }
      if (m.role === "system" && m.modelText) return { role: "user", content: m.modelText };
      return null;
    })
    .filter((m: ProviderMessage | null): m is ProviderMessage => m !== null);
}
