/**
 * What the explorer's body shows instead of rows: no root, a running or empty
 * or failed filter, an unreadable or still-loading root. Pure — the panel
 * feeds the facts in and draws the copy as an `EmptyState`.
 */

import { uiText } from "../../i18n/ui-text.js";
import type { DirListing } from "./explorer-tree.js";

export type ExplorerStatus =
  | "noRoot"
  | "searching"
  | "searchFailed"
  | "noMatches"
  | "readFailed"
  | "scanning";

export function explorerStatus(input: {
  hasRoot: boolean;
  /** The trimmed filter text. */
  query: string;
  /** Filter hits; null while the search runs. */
  results: readonly unknown[] | null;
  searchFailed: boolean;
  /** The root folder's listing; undefined before the first load. */
  root: DirListing | undefined;
}): ExplorerStatus | null {
  const { hasRoot, query, results, searchFailed, root } = input;
  if (!hasRoot) return "noRoot";
  if (query.length > 0) {
    if (results === null) return "searching";
    return results.length === 0 ? (searchFailed ? "searchFailed" : "noMatches") : null;
  }
  if (root?.status === "error") return "readFailed";
  return !root || (root.status === "loading" && root.entries.length === 0) ? "scanning" : null;
}

export function explorerStatusCopy(status: ExplorerStatus): {
  glyph: string;
  title: string;
  text: string;
} {
  switch (status) {
    case "noRoot":
      return {
        glyph: "folder",
        title: uiText("inspector.explorer.noWorkspace"),
        text: uiText("inspector.explorer.noWorkspaceHint")
      };
    case "searching":
      return {
        glyph: "circle-notch",
        title: uiText("inspector.explorer.searching"),
        text: uiText("inspector.explorer.searchingHint")
      };
    case "searchFailed":
      return {
        glyph: "warning",
        title: uiText("inspector.explorer.searchUnavailable"),
        text: uiText("inspector.explorer.searchUnavailableHint")
      };
    case "noMatches":
      return {
        glyph: "magnifying-glass",
        title: uiText("inspector.explorer.noMatches"),
        text: uiText("inspector.explorer.noMatchesHint")
      };
    case "readFailed":
      return {
        glyph: "folder",
        title: uiText("inspector.explorer.readFailed"),
        text: uiText("inspector.explorer.readFailedHint")
      };
    case "scanning":
      return {
        glyph: "circle-notch",
        title: uiText("inspector.explorer.scanning"),
        text: uiText("inspector.explorer.scanningHint")
      };
  }
}
