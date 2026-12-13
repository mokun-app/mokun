/**
 * The runs of one automation in one chat list (a project's, or the shared space's) fold into one row
 * (Swift `ChatListFold`). Pure: the order is the list's, the status is the runtime's `sessionActivity`
 * (with `unseenCompletions` folded in as `done`), never re-derived from transcripts.
 */

import {
  sessionRowStatus,
  type SessionActivityMap,
  type SessionRowStatus
} from "../../application/session-activity.js";
import type { SessionSummary } from "../../application/session-store.js";
import { cutOff, VISIBLE_CHAT_LIMIT, type Cut } from "./chat-project-tree.js";

export interface AutomationRuns {
  /** Unique across lists, so a fold keeps its state wherever it sits: `<scope>/<automation>`. */
  id: string;
  /** The automation (`SessionRunOrigin.agent`). */
  name: string;
  /** Newest run first. */
  sessions: SessionSummary[];
}

export type ChatListItem =
  | { kind: "chat"; id: string; session: SessionSummary }
  | { kind: "runs"; id: string; runs: AutomationRuns };

/** The automation a chat is a run of; null for a chat the person started. */
export function automationOf(session: SessionSummary): string | null {
  return session.origin?.agent && session.origin.agent.length > 0 ? session.origin.agent : null;
}

/**
 * Folds the runs of one automation into one item, however far apart they sit in the list. A single
 * run stays a chat row. A fold takes the place of its first run in the list's order. `part` is the
 * slice of `ordered` a section shows (the project home lists its chats in date groups: a fold
 * belongs to the group of its first run while its other runs leave theirs).
 */
export function foldAutomationRuns(
  ordered: readonly SessionSummary[],
  scope: string,
  part: readonly SessionSummary[] = ordered
): ChatListItem[] {
  const byAutomation = new Map<string, SessionSummary[]>();
  for (const session of ordered) {
    const name = automationOf(session);
    if (name) byAutomation.set(name, [...(byAutomation.get(name) ?? []), session]);
  }
  return part.flatMap((session): ChatListItem[] => {
    const name = automationOf(session);
    const runs = name ? byAutomation.get(name) : undefined;
    if (!name || !runs || runs.length < 2) return [{ kind: "chat", id: session.id, session }];
    if (runs[0]!.id !== session.id) return [];
    const newestFirst = runs
      .map((run, index) => ({ run, index }))
      .sort((a, b) => b.run.updatedAt - a.run.updatedAt || a.index - b.index)
      .map(({ run }) => run);
    return [
      {
        kind: "runs",
        id: `runs:${scope}/${name}`,
        runs: { id: `${scope}/${name}`, name, sessions: newestFirst }
      }
    ];
  });
}

export function itemContains(item: ChatListItem, sessionId: string | null): boolean {
  if (sessionId === null) return false;
  return item.kind === "chat"
    ? item.session.id === sessionId
    : item.runs.sessions.some((run) => run.id === sessionId);
}

/** What a folded row marks: the run that most needs the person, not the newest one. */
export type FoldMark = SessionRowStatus | "done" | null;

const RANK: Record<NonNullable<FoldMark>, number> = {
  needsApproval: 4,
  needsInput: 4,
  error: 3,
  running: 2,
  done: 1
};

/**
 * The most urgent run: one waiting on the person, then a failed one, a running one, a finished one
 * nobody opened. Ties go to the newer run. The open chat's result is in view, so it never counts as
 * unseen.
 */
export function foldMark(
  runs: AutomationRuns,
  activity: SessionActivityMap,
  openSessionId: string | null
): FoldMark {
  let best: FoldMark = null;
  for (const run of runs.sessions) {
    const status = sessionRowStatus(activity[run.id]);
    const candidate: FoldMark =
      status ?? (activity[run.id]?.done === true && run.id !== openSessionId ? "done" : null);
    if (candidate && (best === null || RANK[candidate] > RANK[best])) best = candidate;
  }
  return best;
}

/**
 * The first rows of a list, plus the open chat's when it is further down; a fold counts as one row.
 * An item of the open chat is never hidden.
 */
export function visibleChatItems(
  items: readonly ChatListItem[],
  options: { showsAll: boolean; openSessionId: string | null; limit?: number }
): Cut<ChatListItem> {
  return cutOff(items, options.limit ?? VISIBLE_CHAT_LIMIT, options.showsAll, (item) =>
    itemContains(item, options.openSessionId)
  );
}
