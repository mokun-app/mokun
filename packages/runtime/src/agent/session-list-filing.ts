/**
 * Session filing — Archive and Pin for conversations, and the one sidebar order.
 *
 * Filing is metadata on the persisted session (`archivedAt` / `pinnedAt`, ms
 * epoch). It never touches the transcript, never bumps `updatedAt` (recency)
 * and never cancels a run: archiving a chat that is still generating is
 * allowed — the run finishes and its answer lands in the archived chat. A NEW
 * user message in an archived chat brings it back to the list (the user is
 * working in it again); assistant/tool output alone does not.
 *
 * Not to be confused with `session-pins.ts` (a chat's composer MCP server pins).
 *
 * Order (`orderSessionList`) is owned here for every client — clients render
 * the array as given and never re-sort with their own rules:
 * - active rows: pinned first, then the existing order (`updatedAt` desc, id asc);
 *   `updatedAt` moves only on a user turn or a rename (`transcriptHasNewActivity`
 *   in `session-data-shape.ts`) — never on a run's own output or on opening a chat;
 * - archived rows last: most recently archived first, ties by id asc. Opening or
 *   updating an archived chat does not reorder it; re-archiving takes the new time.
 * Files written before filing existed carry neither field: not archived, not pinned.
 */

export interface SessionFilingFields {
  /** ms epoch when the chat was archived; absent = in the main list. */
  archivedAt?: number;
  /** ms epoch when the chat was pinned; absent = not pinned. */
  pinnedAt?: number;
}

export interface SessionFilingChange {
  archived?: boolean;
  pinned?: boolean;
}

interface OrderableSessionRow extends SessionFilingFields {
  id: string;
  updatedAt: number;
}

function filingTime(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined;
}

/** Normalized filing fields of a persisted record (garbage values read as absent). */
export function readSessionFiling(record: unknown): SessionFilingFields {
  if (!record || typeof record !== "object") return {};
  const obj = record as Record<string, unknown>;
  const archivedAt = filingTime(obj.archivedAt);
  const pinnedAt = filingTime(obj.pinnedAt);
  return {
    ...(archivedAt !== undefined ? { archivedAt } : {}),
    ...(pinnedAt !== undefined ? { pinnedAt } : {})
  };
}

/**
 * Filing to persist on a save: the existing fields survive every flush; a new
 * user message (more user turns than on disk) un-archives the chat.
 */
export function carrySessionFiling(
  existing: SessionFilingFields | null,
  nextUserMessageCount: number,
  storedUserMessageCount: number
): SessionFilingFields {
  const filing = readSessionFiling(existing);
  if (filing.archivedAt !== undefined && nextUserMessageCount > storedUserMessageCount) {
    delete filing.archivedAt;
  }
  return filing;
}

/**
 * Apply an archive/pin change to a record in place. Returns false when nothing
 * changed (already in the requested state keeps the original timestamp).
 */
export function applySessionFiling(
  record: SessionFilingFields,
  change: SessionFilingChange,
  now: number = Date.now()
): boolean {
  let changed = false;
  if (change.archived !== undefined && change.archived !== (record.archivedAt !== undefined)) {
    if (change.archived) record.archivedAt = now;
    else delete record.archivedAt;
    changed = true;
  }
  if (change.pinned !== undefined && change.pinned !== (record.pinnedAt !== undefined)) {
    if (change.pinned) record.pinnedAt = now;
    else delete record.pinnedAt;
    changed = true;
  }
  return changed;
}

function byId(a: OrderableSessionRow, b: OrderableSessionRow): number {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** The one sidebar comparator (see module doc). */
export function compareSessionListOrder(a: OrderableSessionRow, b: OrderableSessionRow): number {
  const aArchived = a.archivedAt !== undefined;
  const bArchived = b.archivedAt !== undefined;
  if (aArchived !== bArchived) return aArchived ? 1 : -1;
  if (aArchived && bArchived) return b.archivedAt! - a.archivedAt! || byId(a, b);
  const aPinned = a.pinnedAt !== undefined;
  const bPinned = b.pinnedAt !== undefined;
  if (aPinned !== bPinned) return aPinned ? -1 : 1;
  return b.updatedAt - a.updatedAt || byId(a, b);
}

/** A sorted copy in sidebar order; the input is not mutated. */
export function orderSessionList<T extends OrderableSessionRow>(rows: readonly T[]): T[] {
  return [...rows].sort(compareSessionListOrder);
}
