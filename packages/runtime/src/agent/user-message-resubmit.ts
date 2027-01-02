/**
 * Shared truncate-and-resubmit plane for regenerate + edit-user-message.
 *
 * Both flows: slice store history to before a user message, truncate the live
 * provider history (full tool fidelity — never rebuild from store stubs), then
 * sendComposer with (possibly edited) text + reattached media.
 */

import type { AgentStore } from "./store/agent-store.js";
import type { StoreMessage } from "../contracts/store-message.js";
import type { AttachmentPort, ReadmitResult } from "../attachments/attachment-types.js";
import { settleTodosAtRunEnd } from "./store/agent-store-reducers.js";
import { todosAfterCut } from "../sessions/session-restore.js";

export interface UserMessageResubmitDeps {
  store: AgentStore;
  /**
   * Same-session truncate: prefer live orchestrator history. Wired to
   * `AgentController.truncateConversationHistory`.
   */
  truncateConversationHistory: (
    retainedMessages: StoreMessage[],
    previousMessages: readonly StoreMessage[]
  ) => void;
}

export interface TruncateToUserMessageResult {
  userMessage: StoreMessage;
  userIndex: number;
}

/** Cuts the chat back to its first `kept` messages, its task list with it. */
export function cutConversation(store: AgentStore, kept: number): StoreMessage[] {
  const { messages } = store.getState();
  const retained = messages.slice(0, kept);
  store.setState((prev) => ({
    ...prev,
    messages: retained,
    todos: settleTodosAtRunEnd(todosAfterCut(prev.todos, messages, kept)),
    streamingText: null,
    streamingReasoning: null,
    activeTool: null,
    activeToolCallId: null,
    generating: false,
    isLoading: false,
    composerQueue: []
  }));
  return retained;
}

/**
 * Truncate conversation to before `userMessageId`. Returns the removed user
 * message so callers can reuse attachments / original text.
 */
export function truncateToUserMessage(
  deps: Pick<UserMessageResubmitDeps, "store" | "truncateConversationHistory">,
  userMessageId: string
): TruncateToUserMessageResult {
  const state = deps.store.getState();
  if (state.generating) {
    throw new Error("generation in progress");
  }
  const userIndex = state.messages.findIndex(
    (message) => message.id === userMessageId && message.role === "user"
  );
  if (userIndex < 0) {
    throw new Error("Unable to find the user message to edit");
  }
  const userMessage = state.messages[userIndex]!;
  const retainedMessages = cutConversation(deps.store, userIndex);
  deps.truncateConversationHistory(retainedMessages, state.messages);
  return { userMessage, userIndex };
}

/** Latest-exchange gate used by regenerate (not by mid-thread edit). */
export function assertLatestAssistantExchange(
  messages: StoreMessage[],
  userIndex: number,
  assistantMessageId: string
): void {
  const assistantIndex = messages.findIndex(
    (message) => message.id === assistantMessageId && message.role === "assistant"
  );
  if (assistantIndex < 0 || assistantIndex <= userIndex) {
    throw new Error("Unable to find the exchange to regenerate");
  }
  const hasLaterConversation = messages
    .slice(assistantIndex + 1)
    .some((message) => message.role === "user" || message.role === "assistant");
  if (hasLaterConversation) {
    throw new Error("Only the latest response can be regenerated");
  }
}

/**
 * Re-admit a stored user message's attachments through the registry (durable
 * files reused in place). Failures are returned, never swallowed: the
 * composer turns them into manifest rows so the model tells the user instead
 * of answering blind.
 */
export async function reattachUserMessageMedia(
  attachments: AttachmentPort | undefined,
  userMessage: StoreMessage,
  sessionId: string
): Promise<ReadmitResult> {
  const stored = {
    ...(userMessage.attachmentPaths ? { attachmentPaths: userMessage.attachmentPaths } : {}),
    ...(userMessage.documentAttachments
      ? { documentAttachments: userMessage.documentAttachments }
      : {})
  };
  if (!attachments) {
    return {
      images: [],
      documents: [],
      ids: [],
      failures: [
        ...(stored.attachmentPaths ?? []).map((storedPath) => ({
          label: storedPath.split(/[\\/]/).pop() ?? storedPath,
          path: storedPath,
          code: "attachment_unavailable",
          message: "Attachments are not available in this runtime."
        })),
        ...(stored.documentAttachments ?? []).map((doc) => ({
          label: doc.filename,
          path: doc.originalPath ?? "",
          code: "attachment_unavailable",
          message: "Attachments are not available in this runtime."
        }))
      ]
    };
  }
  return attachments.readmitStored(sessionId, stored);
}
