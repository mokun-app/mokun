/**
 * The copies of a project that stayed on disk because a sub-agent's changes did not all reach the
 * project (`listKeptWorktrees`), and what differed in words. The runtime's English `detail` is
 * never read.
 */

import { isRecord } from "./is-record.js";
import { formatDataSize } from "./folder-index-presentation.js";
import { workspacePathKey } from "./workspace-path.js";
import { uiText } from "../i18n/ui-text.js";

export interface KeptWorktreeReason {
  /** Relative to the copy; `.` when the whole copy could not be compared. */
  path: string;
  reason?: string;
}

export interface KeptWorktree {
  id: string;
  projectRoot: string;
  /** The copy's folder. */
  path: string;
  /** ISO 8601. */
  keptAt: string;
  sessionId?: string;
  reasons: KeptWorktreeReason[];
  sizeBytes: number;
  /** False: `sizeBytes` is a lower bound. */
  sizeComplete: boolean;
}

/** Lines of "what differed" shown per copy, at most; the rest is counted. @provenance design (Swift `shownReasons`) */
const SHOWN_REASONS = 3;

const text = (value: unknown): string | undefined =>
  typeof value === "string" && value.length > 0 ? value : undefined;

function readEntry(value: unknown): KeptWorktree | null {
  if (!isRecord(value)) return null;
  const id = text(value.id);
  const path = text(value.path);
  if (!id || !path) return null;
  const sessionId = text(value.sessionId);
  const reasons = (Array.isArray(value.reasons) ? value.reasons : []).flatMap((entry) => {
    if (!isRecord(entry)) return [];
    const file = text(entry.path);
    const reason = text(entry.reason);
    return file ? [{ path: file, ...(reason ? { reason } : {}) }] : [];
  });
  return {
    id,
    path,
    projectRoot: text(value.projectRoot) ?? "",
    keptAt: text(value.keptAt) ?? "",
    ...(sessionId ? { sessionId } : {}),
    reasons,
    sizeBytes: typeof value.sizeBytes === "number" ? value.sizeBytes : 0,
    sizeComplete: value.sizeComplete !== false
  };
}

/** Null when the answer is no list: the call did not work. */
export function readKeptWorktrees(value: unknown): KeptWorktree[] | null {
  if (!isRecord(value) || value.success !== true) return null;
  const rows = Array.isArray(value.worktrees) ? value.worktrees : [];
  return rows.map(readEntry).filter((entry): entry is KeptWorktree => entry !== null);
}

/**
 * The runtime also lists the other projects it knows; theirs stay off this project's page, while a
 * git worktree of this project, outside its folder, stays. The runtime names roots with links
 * resolved, so `resolved` holds the same for the window's spellings; a copy of this project then
 * carries the page's own `root`.
 */
export function keptHere(
  entries: readonly KeptWorktree[],
  root: string,
  otherRoots: readonly string[],
  resolved: ReadonlyMap<string, string> = new Map()
): KeptWorktree[] {
  const key = (path: string): string => workspacePathKey(resolved.get(path) ?? path);
  const own = key(root);
  const others = new Set(otherRoots.map(key).filter((other) => other !== own));
  return entries
    .filter((entry) => !others.has(key(entry.projectRoot)))
    .map((entry) => (key(entry.projectRoot) === own ? { ...entry, projectRoot: root } : entry));
}

export function keptSize(entry: KeptWorktree): string {
  const size = formatDataSize(entry.sizeBytes);
  return entry.sizeComplete ? size : uiText("keptWorktrees.atLeast", { size });
}

function reasonLine({ path, reason }: KeptWorktreeReason): string {
  switch (reason) {
    case "parent-changed":
      return uiText("keptWorktrees.parentChanged", { path });
    case "ignored-exists":
      return uiText("keptWorktrees.ignoredExists", { path });
    case "ignored-bulk":
      return uiText("keptWorktrees.ignoredBulk", { path });
    case "checkpoint":
      return uiText("keptWorktrees.checkpoint", { path });
    case "consent":
      return uiText("keptWorktrees.consent", { path });
    case "unsafe-link":
      return uiText("keptWorktrees.unsafeLink", { path });
    case "unsupported":
      return uiText("keptWorktrees.unsupported", { path });
    case "error":
      return uiText("keptWorktrees.copyError", { path });
    case "run-ended-unmerged":
      return path === "."
        ? uiText("keptWorktrees.notCompared")
        : uiText("keptWorktrees.neverReached", { path });
    default:
      return path;
  }
}

export function keptDifferences(entry: KeptWorktree): string[] {
  // A folder found without any record says nothing about what is in it.
  if (entry.reasons.length === 0) return [uiText("keptWorktrees.leftOver")];
  const lines = entry.reasons.slice(0, SHOWN_REASONS).map(reasonLine);
  const more = entry.reasons.length - SHOWN_REASONS;
  if (more > 0) lines.push(uiText("keptWorktrees.more", { count: more }));
  return lines;
}
