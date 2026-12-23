/**
 * The chat list's date groups, in display order: Pinned, Today, Yesterday,
 * Previous 7 days, Older. A pure split of the runtime's order — each group
 * keeps its sessions as given, nothing is re-sorted. Days are local calendar
 * days of the last update (`Date` local semantics, so a DST shift never moves
 * a chat across a boundary); a chat pinned goes to Pinned whatever its date.
 * Only the project home headings the rows by it; the sidebar lists run on unlabelled.
 */

import type { SessionSummary } from "../../application/session-store.js";

export type SessionDateGroupId = "pinned" | "today" | "yesterday" | "previous7" | "older";

export interface SessionDateGroup {
  id: SessionDateGroupId;
  sessions: SessionSummary[];
}

const ORDER: readonly SessionDateGroupId[] = ["pinned", "today", "yesterday", "previous7", "older"];

/** Local midnight `daysBack` calendar days before `now`'s day. */
function startOfDay(now: Date, daysBack: number): number {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysBack).getTime();
}

/** What the split reads of an item: when it happened (ms), and whether it stands above the dates. */
export interface DatedItem {
  at: number;
  pinned?: boolean;
}

/** Non-empty date groups of any list, in display order; each keeps the order of `items`. */
export function groupByDate<T>(
  items: readonly T[],
  now: Date,
  read: (item: T) => DatedItem
): Array<{ id: SessionDateGroupId; items: T[] }> {
  const today = startOfDay(now, 0);
  const yesterday = startOfDay(now, 1);
  const weekAgo = startOfDay(now, 7);
  const buckets: Record<SessionDateGroupId, T[]> = {
    pinned: [],
    today: [],
    yesterday: [],
    previous7: [],
    older: []
  };
  for (const item of items) {
    const { at, pinned } = read(item);
    const id: SessionDateGroupId = pinned
      ? "pinned"
      : !(at > 0)
        ? "older"
        : at >= today
          ? "today"
          : at >= yesterday
            ? "yesterday"
            : at >= weekAgo
              ? "previous7"
              : "older";
    buckets[id].push(item);
  }
  return ORDER.filter((id) => buckets[id].length > 0).map((id) => ({ id, items: buckets[id] }));
}

export function groupSessionsByDate(
  sessions: readonly SessionSummary[],
  now: Date
): SessionDateGroup[] {
  return groupByDate(sessions, now, (session) => ({
    at: session.updatedAt,
    pinned: session.pinnedAt !== undefined
  })).map(({ id, items }) => ({ id, sessions: items }));
}
