/**
 * What a chat's transcript says once its worktree is gone. The checkpoints of its messages
 * belong to the removed folder, so no row may offer to restore from one; a notice says
 * where the chat works from here on.
 */
import type { NoticeArgsByKind } from "../contracts/notice-types.js";
import { renderNoticeText } from "../display-catalog/notices.js";
import { BASE_DISPLAY_LOCALE } from "../utils/display-locale.js";
import type { SessionData } from "./session-data.js";

export type WorktreeEnd = {
  [K in "worktree_merged" | "worktree_discarded"]: { kind: K; args: NoticeArgsByKind[K] };
}["worktree_merged" | "worktree_discarded"];

/** The rows without their checkpoints; the input itself when none has one. */
export function withoutCheckpoints<T extends object>(messages: T[]): T[] {
  if (!messages.some((message) => "checkpointRunId" in message)) return messages;
  return messages.map((message) => {
    if (!("checkpointRunId" in message)) return message;
    const { checkpointRunId: _gone, ...row } = message;
    return row as T;
  });
}

/** `messages` of a chat no process holds open, after its worktree ended. A chat without any stays empty. */
export function transcriptAfterWorktree(
  messages: SessionData["messages"],
  end: WorktreeEnd,
  createdAt: number
): SessionData["messages"] {
  if (messages.length === 0) return messages;
  const order =
    messages.reduce(
      (top, { order }) => (typeof order === "number" ? Math.max(top, order) : top),
      0
    ) + 1;
  return [
    ...withoutCheckpoints(messages),
    {
      id: `msg_${createdAt}_${order}`,
      order,
      createdAt,
      role: "system",
      text: renderNoticeText(BASE_DISPLAY_LOCALE, end.kind, end.args) ?? "",
      noticeKind: end.kind,
      noticeArgs: end.args
    }
  ];
}
