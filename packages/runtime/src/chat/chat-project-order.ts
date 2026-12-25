import { isArchivedProject } from "./chat-project-archive.js";
import type { ProjectRecord } from "./chat-project-types.js";

/**
 * The user's own order of chat projects (`projectOrder` in the index, ids).
 * Pinned projects stay a group on top; inside each group the ranked ones lead
 * in their stored order and the rest follow by recency, so an index without an
 * order reads exactly as it did before one existed.
 */
export function orderedChatProjects(
  records: readonly ProjectRecord[],
  order: readonly string[] | undefined
): ProjectRecord[] {
  const rank = new Map((order ?? []).map((id, i) => [id, i]));
  return [...records].sort((a, b) => {
    const pinned = (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0);
    if (pinned !== 0) return pinned;
    const ra = rank.get(a.id);
    const rb = rank.get(b.id);
    if (ra !== undefined && rb !== undefined) return ra - rb;
    if (ra !== undefined || rb !== undefined) return ra !== undefined ? -1 : 1;
    return (b.updatedAt ?? 0) - (a.updatedAt ?? 0);
  });
}

/** A project the user can place: neither a design project nor an archived one. */
export function isReorderable(record: ProjectRecord): boolean {
  return !record.design && !isArchivedProject(record);
}

/**
 * The order after the client named `ids`: the named projects first, in that
 * order; the others keep their current relative order behind them. Unknown and
 * ineligible ids are dropped; an archived project keeps its stored entry at the end.
 */
export function reorderedProjectIds(
  records: readonly ProjectRecord[],
  order: readonly string[] | undefined,
  ids: readonly string[]
): string[] {
  const eligible = new Set(records.filter(isReorderable).map((p) => p.id));
  const named = [...new Set(ids)].filter((id) => eligible.has(id));
  const taken = new Set(named);
  const current = orderedChatProjects(records, order)
    .filter(isReorderable)
    .map((p) => p.id);
  const parked = (order ?? []).filter(
    (id) => !eligible.has(id) && records.some((p) => p.id === id && !p.design)
  );
  return [...named, ...current.filter((id) => !taken.has(id)), ...parked];
}
