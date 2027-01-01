/**
 * Cross-session file-write conflict plane.
 *
 * Extends the spawn-conflict pattern from sub-agent-spawn-turn.ts to parallel
 * sessions in one checkout: two active sessions must not silently write the same
 * file. A session in another worktree of the repository writes files that are not
 * on this disk; both versions meet in the merge, which names what conflicts.
 */

import path from "node:path";
import { normalizeSessionWorkspaceRoot } from "./session-workspace-scope.js";

export interface SessionWriteConflict {
  path: string;
  otherSessionId: string;
}

interface ActiveSessionWrites {
  sessionId: string;
  repoRoot: string;
  effectiveRoot: string;
  /** Repo-relative path → sequence number of this session's latest write to it. */
  paths: Map<string, number>;
  /** A run of the session is going on: an idle chat changes nothing, whatever it changed before. */
  running: boolean;
}

const activeSessions = new Map<string, ActiveSessionWrites>();
let writeSequence = 0;

/** One folder under one name, however it is spelled. */
function folderKey(folder: string): string {
  return normalizeSessionWorkspaceRoot(folder) ?? path.resolve(folder);
}

/** Register (or refresh) an active session for conflict tracking. */
export function registerActiveSessionWriteScope(input: {
  sessionId: string;
  repoRoot: string;
  effectiveRoot: string;
}): void {
  const key = input.sessionId.trim();
  if (!key) return;
  const existing = activeSessions.get(key);
  activeSessions.set(key, {
    sessionId: key,
    repoRoot: folderKey(input.repoRoot),
    effectiveRoot: folderKey(input.effectiveRoot),
    paths: existing?.paths ?? new Map<string, number>(),
    running: existing?.running ?? false
  });
}

/** Called when a session's run starts: from then on its peers are told about it. */
export function noteSessionRunStarted(sessionId: string): void {
  const entry = activeSessions.get(sessionId.trim());
  if (entry) entry.running = true;
}

/** Called when the run ends, however it ended. */
export function noteSessionRunEnded(sessionId: string): void {
  const entry = activeSessions.get(sessionId.trim());
  if (entry) entry.running = false;
}

export function unregisterActiveSessionWriteScope(sessionId: string): void {
  activeSessions.delete(sessionId.trim());
}

/** Normalize a touch to a checkout-relative POSIX path (same logical file across worktrees). */
export function normalizeRepoRelativePath(
  repoRoot: string,
  effectiveRoot: string,
  filePath: string
): string | null {
  const effective = path.resolve(effectiveRoot);
  const raw = filePath.trim();
  if (!raw) return null;

  let abs: string;
  if (path.isAbsolute(raw)) {
    abs = path.resolve(raw);
  } else {
    abs = path.resolve(effective, raw);
  }

  const rel = path.relative(effective, abs);
  if (rel.startsWith("..") || path.isAbsolute(rel)) return null;
  return rel.split(path.sep).join("/");
}

export function noteSessionFileWrite(input: {
  sessionId: string;
  repoRoot: string;
  effectiveRoot: string;
  filePath: string;
}): string | null {
  const rel = normalizeRepoRelativePath(input.repoRoot, input.effectiveRoot, input.filePath);
  if (!rel) return null;
  const entry = activeSessions.get(input.sessionId.trim());
  if (!entry) return rel;
  entry.paths.set(rel, ++writeSequence);
  return rel;
}

/** The other sessions that work in the same checkout. */
function checkoutPeers(input: {
  sessionId: string;
  repoRoot: string;
  effectiveRoot: string;
}): ActiveSessionWrites[] {
  const repo = folderKey(input.repoRoot);
  const checkout = folderKey(input.effectiveRoot);
  const selfId = input.sessionId.trim();
  return [...activeSessions.values()].filter(
    (entry) =>
      entry.sessionId !== selfId && entry.repoRoot === repo && entry.effectiveRoot === checkout
  );
}

export function findCrossSessionWriteConflicts(input: {
  sessionId: string;
  repoRoot: string;
  effectiveRoot: string;
  filePath: string;
}): SessionWriteConflict[] {
  const rel = normalizeRepoRelativePath(input.repoRoot, input.effectiveRoot, input.filePath);
  if (!rel) return [];

  // An idle chat's work is simply the file as it is.
  return checkoutPeers(input)
    .filter((entry) => entry.running && entry.paths.has(rel))
    .map((entry) => ({ path: rel, otherSessionId: entry.sessionId }));
}

/**
 * A shell command's own changes, once its snapshot diff settled: tool writes
 * are noted where they happen, shell writes only here, so a peer whose own
 * command is still running can leave them out.
 */
export function noteSessionShellWrites(input: {
  sessionId: string;
  repoRoot: string;
  effectiveRoot: string;
  filePaths: readonly string[];
}): void {
  for (const filePath of input.filePaths) noteSessionFileWrite({ ...input, filePath });
}

/**
 * Opens a window now; the returned predicate says whether another active
 * session in this checkout wrote `filePath` (absolute or workspace-relative)
 * after that point.
 */
export function openForeignWriteWindow(input: {
  sessionId: string;
  repoRoot: string;
  effectiveRoot: string;
}): (filePath: string) => boolean {
  const opened = writeSequence;
  return (filePath) => {
    const rel = normalizeRepoRelativePath(input.repoRoot, input.effectiveRoot, filePath);
    if (!rel) return false;
    return checkoutPeers(input).some((entry) => (entry.paths.get(rel) ?? 0) > opened);
  };
}

export interface LiveSessionPeer {
  sessionId: string;
  /** Repo-relative paths it wrote, oldest write first. */
  paths: string[];
}

/**
 * The other sessions that work in `sessionId`'s own checkout right now: registered,
 * with a run going on. Sessions in another worktree of the same repository are
 * left out: their files are not on this disk.
 */
export function listLiveSessionPeers(sessionId: string): LiveSessionPeer[] {
  const self = activeSessions.get(sessionId.trim());
  if (!self) return [];
  return checkoutPeers(self)
    .filter((entry) => entry.running)
    .map((entry) => ({
      sessionId: entry.sessionId,
      paths: [...entry.paths.entries()].sort((a, b) => a[1] - b[1]).map(([rel]) => rel)
    }));
}

export function formatCrossSessionWriteWarning(conflicts: SessionWriteConflict[]): string {
  if (conflicts.length === 0) return "";
  const desc = conflicts
    .map((c) => `${c.path} (session ${c.otherSessionId.slice(0, 8)})`)
    .join("; ");
  return `[WARNING: Cross-session file conflict: ${desc}. Another parallel session already modified these paths — coordinate or use separate worktrees.]`;
}

/** Test-only reset. */
export function resetSessionWriteConflictRegistryForTests(): void {
  activeSessions.clear();
}
