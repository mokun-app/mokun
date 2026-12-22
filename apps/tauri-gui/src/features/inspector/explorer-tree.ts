/**
 * Pure explorer tree model: directory cache → sorted, flattened visible rows,
 * roving-focus keyboard navigation, type-ahead, git decoration inheritance,
 * inline-name validation and drag/drop move targets. No I/O and no React —
 * `use-explorer-tree.ts` feeds listings in, `ExplorerTreeView.tsx` renders.
 */

import {
  ancestorsOf,
  basename,
  isSameOrDescendant,
  joinPath,
  parentPath,
  remapPath
} from "../../domain/workspace-path.js";
import { uiText } from "../../i18n/ui-text.js";
import { trimTrailing } from "../../domain/char-trim.js";

export interface TreeEntry {
  path: string;
  name: string;
  isDirectory: boolean;
}

export type DirStatus = "loading" | "ready" | "error";

export interface DirListing {
  status: DirStatus;
  entries: TreeEntry[];
}

export type DirCache = ReadonlyMap<string, DirListing>;

export interface VisibleRow extends TreeEntry {
  depth: number;
  /** Parent directory (`""` = workspace root). */
  parent: string;
  isExpanded: boolean;
}

/** OS litter never shown (Finder metadata); `.git` is already runtime-filtered. */
const HIDDEN_NAMES = new Set([".DS_Store", "Thumbs.db"]);

const collator = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });

/** Folders first, then case-insensitive natural order; OS litter removed. */
export function sortEntries<T extends TreeEntry>(entries: readonly T[]): T[] {
  return entries
    .filter((entry) => !HIDDEN_NAMES.has(entry.name))
    .sort((a, b) =>
      a.isDirectory !== b.isDirectory
        ? a.isDirectory
          ? -1
          : 1
        : collator.compare(a.name, b.name) || a.name.localeCompare(b.name)
    );
}

/** Depth-first visible rows under `root`, honoring the expanded set. */
export function flattenVisible(
  cache: DirCache,
  expanded: ReadonlySet<string>,
  root = ""
): VisibleRow[] {
  const rows: VisibleRow[] = [];
  const walk = (dir: string, depth: number): void => {
    const listing = cache.get(dir);
    if (!listing) return;
    for (const entry of listing.entries) {
      const isExpanded = entry.isDirectory && expanded.has(entry.path);
      rows.push({ ...entry, depth, parent: dir, isExpanded });
      if (isExpanded) walk(entry.path, depth + 1);
    }
  };
  walk(root, 0);
  return rows;
}

export type TreeKeyAction =
  | { kind: "select"; path: string }
  | { kind: "expand"; path: string }
  | { kind: "collapse"; path: string }
  | { kind: "none" };

/**
 * WAI-ARIA tree navigation: ↑/↓ move, Home/End jump, → expands a closed
 * folder or steps into an open one, ← collapses an open folder or climbs to
 * the parent.
 */
export function treeKeyAction(
  rows: readonly VisibleRow[],
  selectedPath: string | null,
  key: string
): TreeKeyAction {
  if (rows.length === 0) return { kind: "none" };
  const index = selectedPath === null ? -1 : rows.findIndex((row) => row.path === selectedPath);
  const at = (i: number): TreeKeyAction => {
    const row = rows[Math.max(0, Math.min(rows.length - 1, i))];
    return row ? { kind: "select", path: row.path } : { kind: "none" };
  };
  switch (key) {
    case "ArrowDown":
      return at(index + 1);
    case "ArrowUp":
      return index === -1 ? at(rows.length - 1) : at(index - 1);
    case "Home":
      return at(0);
    case "End":
      return at(rows.length - 1);
    case "ArrowRight": {
      const row = rows[index];
      if (!row?.isDirectory) return index === -1 ? at(0) : { kind: "none" };
      if (!row.isExpanded) return { kind: "expand", path: row.path };
      const child = rows[index + 1];
      return child && child.parent === row.path
        ? { kind: "select", path: child.path }
        : { kind: "none" };
    }
    case "ArrowLeft": {
      const row = rows[index];
      if (!row) return index === -1 ? at(0) : { kind: "none" };
      if (row.isDirectory && row.isExpanded) return { kind: "collapse", path: row.path };
      return row.parent.length > 0 ? { kind: "select", path: row.parent } : { kind: "none" };
    }
    default:
      return { kind: "none" };
  }
}

/**
 * Type-ahead: the next row (after `fromPath`, wrapping) whose name starts
 * with `prefix`. A run of one repeated character cycles through matches of
 * that character, like Finder / VS Code.
 */
export function typeAheadMatch(
  rows: readonly VisibleRow[],
  fromPath: string | null,
  prefix: string
): string | null {
  if (prefix.length === 0 || rows.length === 0) return null;
  const needle = prefix.toLowerCase();
  const repeated = needle.split("").every((ch) => ch === needle[0]);
  const start = fromPath === null ? -1 : rows.findIndex((row) => row.path === fromPath);
  const matches = (row: VisibleRow, text: string): boolean =>
    row.name.toLowerCase().startsWith(text);
  // A growing prefix may still match the current row; a fresh one moves on.
  const offsets = needle.length > 1 && !repeated ? [0] : [];
  for (let step = 1; step <= rows.length; step += 1) offsets.push(step);
  for (const offset of offsets) {
    const row = rows[(start + offset + rows.length) % rows.length];
    if (!row) continue;
    if (matches(row, needle) || (repeated && matches(row, needle[0] ?? ""))) return row.path;
  }
  return null;
}

function normalizeStatusPath(path: string): string {
  return trimTrailing(path, "/");
}

/**
 * Porcelain status for `path`, inheriting from an untracked (`??`) or
 * ignored (`!!`) ancestor directory — git reports those as the folder only.
 */
export function inheritedGitStatus(
  path: string,
  gitStatus: Readonly<Record<string, string>>
): string | undefined {
  const own = gitStatus[path] ?? gitStatus[`${path}/`];
  if (own !== undefined) return own;
  for (const ancestor of ancestorsOf(path).reverse()) {
    const status = gitStatus[ancestor] ?? gitStatus[`${ancestor}/`];
    if (status !== undefined && (status.trim() === "??" || status.trim() === "!!")) return status;
  }
  return undefined;
}

/** Folders with at least one changed (non-ignored) descendant — the VS Code dot. */
export function changedFolders(gitStatus: Readonly<Record<string, string>>): Set<string> {
  const out = new Set<string>();
  for (const [raw, status] of Object.entries(gitStatus)) {
    if (status.trim() === "!!") continue;
    for (const ancestor of ancestorsOf(normalizeStatusPath(raw))) out.add(ancestor);
  }
  return out;
}

/**
 * The path `revertCheckpointFile` takes for an operation's result: the working
 * folder returns the absolute `undoPath` (its `path` is folder-relative and
 * names no checkpoint entry); the workspace has none and undoes by `path`.
 */
export function undoPathOf(result: { path: string; undoPath?: string | undefined }): string {
  return result.undoPath ?? result.path;
}

/** Folder the inline New File / New Folder row goes into. */
export function createTargetDir(selected: TreeEntry | null | undefined): string {
  if (!selected) return "";
  return selected.isDirectory ? selected.path : parentPath(selected.path);
}

export interface NameValidationInput {
  /** Names already present in the target folder. */
  siblings: readonly string[];
  /** Rename: the current name (a case-only change is allowed). */
  currentName?: string | undefined;
}

/**
 * Inline create/rename validation. A `/` inside the name creates nested
 * folders (create) or moves (rename); `..`, `.`, empty segments, a leading
 * `/` and backslashes are rejected. Existing names collide case-insensitively
 * because macOS and Windows file systems do.
 */
export function validateEntryName(raw: string, input: NameValidationInput): string | null {
  const name = raw.trim();
  if (name.length === 0) return uiText("inspector.validation.empty");
  if (name.startsWith("/")) return uiText("inspector.validation.leadingSlash");
  if (name.includes("\\")) return uiText("inspector.validation.backslash");
  const segments = name.split("/");
  if (segments.some((segment) => segment.length === 0))
    return uiText("inspector.validation.emptySegment");
  if (segments.some((segment) => segment === "." || segment === "..")) {
    return uiText("inspector.validation.dotSegment");
  }
  if (input.currentName !== undefined && name === input.currentName) return null;
  const first = segments[0]?.toLowerCase() ?? "";
  const caseOnlyRename =
    input.currentName !== undefined && name.toLowerCase() === input.currentName.toLowerCase();
  if (
    segments.length === 1 &&
    !caseOnlyRename &&
    input.siblings.some((sibling) => sibling.toLowerCase() === first)
  ) {
    return uiText("inspector.validation.exists", { name });
  }
  return null;
}

/** Rename field selection: the basename without its extension (folders: all). */
export function renameSelection(name: string, isDirectory: boolean): [number, number] {
  if (isDirectory) return [0, name.length];
  const dot = name.lastIndexOf(".");
  return [0, dot > 0 ? dot : name.length];
}

/**
 * Drag/drop destination for moving `source` into `targetDir`, or null when
 * the drop is a no-op (same folder) or illegal (a folder into itself).
 */
export function moveDestination(source: TreeEntry, targetDir: string): string | null {
  if (source.isDirectory && isSameOrDescendant(targetDir, source.path)) return null;
  if (parentPath(source.path) === targetDir) return null;
  return joinPath(targetDir, basename(source.path));
}

/** Expansion follows a rename/move of `from` → `to`. */
export function remapExpanded(
  expanded: ReadonlySet<string>,
  from: string,
  to: string
): Set<string> {
  return new Set([...expanded].map((path) => remapPath(path, from, to)));
}

/** Drops `path` and its descendants (delete). */
export function withoutSubtree(expanded: ReadonlySet<string>, path: string): Set<string> {
  return new Set([...expanded].filter((entry) => !isSameOrDescendant(entry, path)));
}

/** Root plus every expanded folder that has been listed — the live-refresh set. */
export function directoriesToRefresh(cache: DirCache, expanded: ReadonlySet<string>): string[] {
  return ["", ...[...expanded].filter((path) => cache.has(path)).sort()];
}
