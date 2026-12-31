/**
 * Transcript message deltas for the state-patch plane.
 *
 * Full `messages` arrays are not patchable — shipping them on every tool step
 * re-decodes the whole session in Swift and is what makes heavy chats jank
 * during generation. This module owns the structural diff: appends, in-place
 * replacements (same id, new object), and removals (rows deleted from the
 * transcript; a row that only left the wire viewport is not one).
 *
 * If the change is not a clean id-stable edit (reorder, huge rewrite), return
 * `null` so the broadcaster falls back to a full `state` snapshot.
 */

/** Soft cap — beyond this, one full snapshot is cheaper than a giant patch.
 *  With identity-stable light projection (per-message WeakMap), tool-heavy
 *  appends only upsert new/changed rows. Cap stays as a safety valve for
 *  true wholesale rewrites (rewind / session restore), not for create streaks.
 *  Removals are bare ids and stay uncapped: a full frame cannot express a
 *  deletion to clients that union frames with their local rows. */
export const MAX_MESSAGE_DELTA_UPSERTS = 96; // @provenance cap

export interface MessagesDelta {
  /** Insert or replace by `id` (light-projected wire messages). */
  upsert: unknown[];
  /** Ids deleted from the transcript (discard / rewind); never viewport slide-outs. */
  removeIds?: string[];
}

/** Why `diffMessagesDelta` refused — for Broadcast-Fallback soak classification. */
export type MessagesDeltaRefuseReason = "missing_id" | "duplicate_id" | "reorder" | "upsert_cap";

/** The wire window `next` was cut from (see `applyTranscriptViewport`). */
export interface MessagesWindow {
  /** The transcript holds rows older than the window's lowest row. */
  olderAvailable: boolean;
}

type IdMessage = { id: string };

function orderOf(message: unknown): number | null {
  const order = (message as { order?: unknown }).order;
  return typeof order === "number" && Number.isFinite(order) ? order : null;
}

/** Lowest `order` in the window, or null when it has none to bound by. */
function windowFloor(messages: unknown[]): number | null {
  let floor: number | null = null;
  for (const message of messages) {
    const order = orderOf(message);
    if (order !== null && (floor === null || order < floor)) floor = order;
  }
  return floor;
}

function hasId(value: unknown): value is IdMessage {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { id?: unknown }).id === "string" &&
    (value as { id: string }).id.length > 0
  );
}

function sameIdOrder(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/**
 * Diff two light-projected message lists.
 * Uses reference equality for "unchanged" (Turn-Fidelity / store keep identity
 * for untouched rows). Returns `null` when a full snapshot is required.
 *
 * With `window.olderAvailable`, a previous row absent from `next` whose `order`
 * is below the lowest `order` in `next` fell off the window's old edge (by
 * count or byte budget): it is not removed. Any other absent row is a real removal. Without a window every absent
 * row is a removal.
 */
export function diffMessagesDelta(
  previous: unknown[] | null | undefined,
  next: unknown[] | null | undefined,
  window?: MessagesWindow
): MessagesDelta | null {
  return diffMessagesDeltaDetailed(previous, next, window).delta;
}

/** Same as {@link diffMessagesDelta} but returns the refuse reason for soak logs. */
export function diffMessagesDeltaDetailed(
  previous: unknown[] | null | undefined,
  next: unknown[] | null | undefined,
  window?: MessagesWindow
): { delta: MessagesDelta | null; refuseReason?: MessagesDeltaRefuseReason } {
  const prev = Array.isArray(previous) ? previous : [];
  const curr = Array.isArray(next) ? next : [];

  if (prev === curr) {
    return { delta: { upsert: [] } };
  }

  const prevById = new Map<string, unknown>();
  for (const message of prev) {
    if (!hasId(message)) return { delta: null, refuseReason: "missing_id" };
    if (prevById.has(message.id)) return { delta: null, refuseReason: "duplicate_id" };
    prevById.set(message.id, message);
  }

  const nextIds = new Set<string>();
  for (const message of curr) {
    if (!hasId(message)) return { delta: null, refuseReason: "missing_id" };
    if (nextIds.has(message.id)) return { delta: null, refuseReason: "duplicate_id" };
    nextIds.add(message.id);
  }

  const floor = window?.olderAvailable ? windowFloor(curr) : null;
  const removeIds: string[] = [];
  for (const message of prev) {
    if (!hasId(message)) return { delta: null, refuseReason: "missing_id" };
    if (nextIds.has(message.id)) continue;
    const order = orderOf(message);
    const slidOut = floor !== null && order !== null && order < floor;
    if (!slidOut) removeIds.push(message.id);
  }

  const upsert: unknown[] = [];
  for (const message of curr) {
    if (!hasId(message)) return { delta: null, refuseReason: "missing_id" };
    const prior = prevById.get(message.id);
    if (prior === undefined || prior !== message) {
      upsert.push(message);
    }
  }

  if (upsert.length > MAX_MESSAGE_DELTA_UPSERTS) {
    return { delta: null, refuseReason: "upsert_cap" };
  }

  // Surviving ids must keep relative order — otherwise clients cannot merge safely.
  const prevSurviving = prev
    .filter((message): message is IdMessage => hasId(message) && nextIds.has(message.id))
    .map((message) => message.id);
  const nextSurviving = curr
    .filter((message): message is IdMessage => hasId(message) && prevById.has(message.id))
    .map((message) => message.id);
  if (!sameIdOrder(prevSurviving, nextSurviving)) {
    return { delta: null, refuseReason: "reorder" };
  }

  const delta: MessagesDelta = { upsert, ...(removeIds.length > 0 ? { removeIds } : {}) };
  if (!placesNewRows(prev, curr, delta)) return { delta: null, refuseReason: "reorder" };
  return { delta };
}

/**
 * Adds the rows that `next` does not hold to the removals of `delta`, both
 * whole transcripts. A client may have paged in rows below the wire window,
 * which a diff of two windows cannot see deleted. An appended transcript costs
 * one comparison.
 */
export function removeDeletedRows(
  delta: MessagesDelta,
  previous: readonly IdMessage[] = [],
  next: readonly IdMessage[] = []
): void {
  const last = previous.length - 1;
  if (previous === next || last < 0 || next[last]?.id === previous[last]!.id) return;
  const kept = new Set(next.map((message) => message.id));
  const deleted = previous.filter((message) => !kept.has(message.id)).map(({ id }) => id);
  if (deleted.length > 0) {
    delta.removeIds = [...new Set([...(delta.removeIds ?? []), ...deleted])];
  }
}

/** Whether applying `delta` puts every row of `next` where `next` has it. */
function placesNewRows(prev: unknown[], next: unknown[], delta: MessagesDelta): boolean {
  const nextIds = next.filter(hasId).map((message) => message.id);
  const wanted = new Set(nextIds);
  const applied = applyMessagesDelta(prev as Array<IdMessage & { order: number }>, delta)
    .map((message) => message.id)
    .filter((id) => wanted.has(id));
  return sameIdOrder(applied, nextIds);
}

/**
 * Apply a delta onto a local message list (the native clients mirror this
 * merge). A row without an `order` counts as the last.
 */
export function applyMessagesDelta<T extends { id: string; order: number }>(
  messages: T[],
  delta: MessagesDelta
): T[] {
  let next = messages;
  if (delta.removeIds && delta.removeIds.length > 0) {
    const remove = new Set(delta.removeIds);
    next = next.filter((message) => !remove.has(message.id));
  }
  if (!delta.upsert.length) return next;

  next = [...next];
  for (const raw of delta.upsert) {
    if (!hasId(raw)) continue;
    const message = raw as T;
    const index = next.findIndex((row) => row.id === message.id);
    if (index >= 0) {
      next[index] = message;
      continue;
    }
    const order = orderOf(message) ?? Number.POSITIVE_INFINITY;
    const insertAt = next.findIndex((row) => (orderOf(row) ?? Number.POSITIVE_INFINITY) > order);
    if (insertAt >= 0) next.splice(insertAt, 0, message);
    else next.push(message);
  }
  return next;
}
