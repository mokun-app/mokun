/**
 * What the Design sidebar says about each design's chats, open or not: the
 * most urgent status of them, else a finished run not looked at yet. One chat
 * runtime serves every design, so its activity covers them all. Mirrors Mac
 * `DesignSidebarAttention`.
 */

import {
  sessionRowStatus,
  type SessionActivityMap,
  type SessionRowStatus
} from "../../application/session-activity.js";
import type { SessionSummary } from "../../application/session-store.js";
import { rolledUpStatus } from "./design-folder-tree.js";

export type DesignRunMark = SessionRowStatus | "done" | null;

/** A status wins over an unseen result; among statuses the most urgent one. */
export function rolledUpMark(marks: readonly DesignRunMark[]): DesignRunMark {
  const status = rolledUpStatus(marks.filter((mark) => mark !== "done") as SessionRowStatus[]);
  return status ?? (marks.includes("done") ? "done" : null);
}

/** `activity` with `unseenCompletions` folded in; the chat on screen has its result in view. */
export function designRunMarks(
  sessions: readonly SessionSummary[],
  activity: SessionActivityMap,
  openSessionId: string | null
): ReadonlyMap<string, DesignRunMark> {
  const byDesign = new Map<string, DesignRunMark>();
  for (const session of sessions) {
    if (!session.projectId) continue;
    const entry = activity[session.id];
    const unseen = entry?.done === true && session.id !== openSessionId;
    const mark: DesignRunMark = sessionRowStatus(entry) ?? (unseen ? "done" : null);
    byDesign.set(session.projectId, rolledUpMark([byDesign.get(session.projectId) ?? null, mark]));
  }
  return byDesign;
}
