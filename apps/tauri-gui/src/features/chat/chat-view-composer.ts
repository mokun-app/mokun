/** What the chat view works out for its composer. */

import type { ShellChatView } from "../../application/chat-store.js";
import type { MessageActionHandlers } from "./MessageRows.js";

export function attachmentCounts(drafts: readonly { status: string }[]) {
  return {
    attachmentsPending: drafts.some((draft) => draft.status === "uploading"),
    attachmentsReady: drafts.filter((draft) => draft.status === "ready").length
  };
}

/** The transcript the composer's arrows read, while it is the focused chat's. */
export function recallSource(view: ShellChatView, actions: MessageActionHandlers | undefined) {
  return view.stream.sessionId === view.focusedSessionId
    ? { messages: view.stream.messages, fetchBody: actions?.fetchMessageDetails }
    : undefined;
}
