/**
 * Pure Quick Open (Mod+P) helpers: result rows split into a highlighted
 * basename and a dim directory from the runtime's match positions, the
 * in-memory most-recently-opened list shown for an empty query, and list
 * navigation. Ranking itself is runtime-owned (`searchWorkspaceFiles`).
 */

import { highlightRuns, type HighlightRun } from "../../domain/fuzzy-highlight.js";
import { isSameOrDescendant, remapPath } from "../../domain/workspace-path.js";

export interface QuickOpenRow {
  path: string;
  name: HighlightRun[];
  dir: HighlightRun[];
}

export function quickOpenRow(path: string, positions: readonly number[] = []): QuickOpenRow {
  const slash = path.lastIndexOf("/");
  const name = slash === -1 ? path : path.slice(slash + 1);
  const dir = slash === -1 ? "" : path.slice(0, slash);
  return {
    path,
    name: highlightRuns(name, positions, slash + 1),
    dir: highlightRuns(dir, positions, 0)
  };
}

/** A query as typed: the file name part and the line after `:` (`name:123`, `name:123:4`). */
export interface QuickOpenQuery {
  term: string;
  line: number | null;
}

/** Splits `name:line`, `name:line:column` and `name:line-line`; a drive colon (`C:\`) has no digits after it and stays in the term. */
export function parseQuickOpenQuery(raw: string): QuickOpenQuery {
  const trimmed = raw.trim();
  const match = /^(.*?):(\d+)(?:[:-]\d+)?$/.exec(trimmed);
  const line = match ? Number(match[2]) : 0;
  if (!match || line < 1) return { term: trimmed, line: null };
  return { term: (match[1] ?? "").trim(), line };
}

export const MRU_LIMIT = 50;

/** Most recent first, de-duplicated, bounded. */
export function pushRecent(recent: readonly string[], path: string, limit = MRU_LIMIT): string[] {
  return [path, ...recent.filter((entry) => entry !== path)].slice(0, limit);
}

export function renameRecent(recent: readonly string[], from: string, to: string): string[] {
  return recent.map((entry) => remapPath(entry, from, to));
}

export function removeRecent(recent: readonly string[], path: string): string[] {
  return recent.filter((entry) => !isSameOrDescendant(entry, path));
}

/** ↑/↓ wrap, PageUp/PageDown jump by 8, Home/End ends. */
export function moveSelection(index: number, count: number, key: string): number {
  if (count === 0) return 0;
  switch (key) {
    case "ArrowDown":
      return (index + 1) % count;
    case "ArrowUp":
      return (index - 1 + count) % count;
    case "PageDown":
      return Math.min(count - 1, index + 8);
    case "PageUp":
      return Math.max(0, index - 8);
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return index;
  }
}
