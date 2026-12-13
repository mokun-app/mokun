/**
 * The Archive page's pure model: the runtime's archived chats (`searchEverything`
 * with scope "archived", newest archive first — never re-sorted here), the
 * project chips derived from them, the client-side project filter and the
 * multi-select. Rows are the palette's chat hits, so opening one shares the
 * palette's routing.
 */

import { sessionDateLabel } from "./session-date-label.js";
import { readSearchResult, type SearchHit } from "../search/search-palette-model.js";

/** `searchEverything` params of the page's listing. */
export const ARCHIVE_QUERY = {
  query: "",
  scope: "archived",
  kinds: ["chat"],
  limit: 50,
  fresh: true
} as const;

/** The archived chats out of a `searchEverything` answer; null when it is not one. */
export function readArchivedChats(result: unknown): SearchHit[] | null {
  const read = readSearchResult(result);
  return read ? read.chats.filter((hit) => hit.archived === true) : null;
}

export interface ProjectChip {
  /** Chat project id. */
  id: string;
  name: string;
}

/** One chip per project that has an archived chat, in order of first appearance. */
export function projectChips(chats: readonly SearchHit[]): ProjectChip[] {
  const seen = new Map<string, ProjectChip>();
  for (const hit of chats) {
    if (hit.projectId && !seen.has(hit.projectId)) {
      seen.set(hit.projectId, { id: hit.projectId, name: hit.projectName ?? hit.projectId });
    }
  }
  return [...seen.values()];
}

/** The chats of `projectId`, or all of them for null. A filter that matches no chat any more shows all. */
export function filterByProject(
  chats: readonly SearchHit[],
  projectId: string | null
): SearchHit[] {
  if (projectId === null || !chats.some((hit) => hit.projectId === projectId)) return [...chats];
  return chats.filter((hit) => hit.projectId === projectId);
}

/** The chip that is really active: a project whose chats are all gone falls back to "All projects". */
export function activeProjectFilter(
  chats: readonly SearchHit[],
  projectId: string | null
): string | null {
  return projectId !== null && chats.some((hit) => hit.projectId === projectId) ? projectId : null;
}

export function chatId(hit: SearchHit): string {
  return hit.sessionId ?? hit.id;
}

export function toggleSelected(selection: ReadonlySet<string>, id: string): Set<string> {
  const next = new Set(selection);
  if (!next.delete(id)) next.add(id);
  return next;
}

/** Drops ids that left the listing (restored, deleted, filtered by a reload). Same set when nothing changed. */
export function pruneSelection(
  selection: ReadonlySet<string>,
  chats: readonly SearchHit[]
): ReadonlySet<string> {
  const present = new Set(chats.map(chatId));
  const kept = [...selection].filter((id) => present.has(id));
  return kept.length === selection.size ? selection : new Set(kept);
}

/** The selected chats in listing order (what a bulk action runs over). */
export function selectedChats(
  chats: readonly SearchHit[],
  selection: ReadonlySet<string>
): SearchHit[] {
  return chats.filter((hit) => selection.has(chatId(hit)));
}

/** "Today" / "Yesterday" / short date of the archive day (the modification day when the runtime sent none). */
export function archivedDateLabel(hit: SearchHit, now: Date = new Date()): string {
  return sessionDateLabel(hit.archivedAt ?? hit.modifiedAt, now);
}
