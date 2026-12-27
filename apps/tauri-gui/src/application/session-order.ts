/**
 * Where one locally filed row goes until the next listing: the order of the runtime's
 * `compareSessionListOrder`, pinned by `contracts/session-list-order.json`. The listed rows
 * are never re-sorted.
 */

interface OrderedRow {
  id: string;
  updatedAt: number;
  archivedAt?: number;
  pinnedAt?: number;
}

function comesBefore(a: OrderedRow, b: OrderedRow): boolean {
  if (a.archivedAt !== undefined || b.archivedAt !== undefined) {
    if (a.archivedAt === undefined || b.archivedAt === undefined) return a.archivedAt === undefined;
    return a.archivedAt !== b.archivedAt ? a.archivedAt > b.archivedAt : a.id < b.id;
  }
  const pinned = a.pinnedAt !== undefined;
  if (pinned !== (b.pinnedAt !== undefined)) return pinned;
  return a.updatedAt !== b.updatedAt ? a.updatedAt > b.updatedAt : a.id < b.id;
}

/** `rows` (already in order, without `row`) with `row` at its place. */
export function placedInOrder<T extends OrderedRow>(rows: readonly T[], row: T): T[] {
  const at = rows.findIndex((other) => comesBefore(row, other));
  return at < 0 ? [...rows, row] : [...rows.slice(0, at), row, ...rows.slice(at)];
}
