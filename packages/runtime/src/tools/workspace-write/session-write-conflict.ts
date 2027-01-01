/**
 * Cross-session file-write conflict plane.
 *
 * Extends the spawn-conflict pattern from sub-agent-spawn-turn.ts to parallel
 * sessions on the same repository: two active sessions must not silently write
 * the same repo-relative path from different worktrees/checkouts.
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

function repoKey(repoRoot: string): string {
  return normalizeSessionWorkspaceRoot(repoRoot) ?? path.resolve(repoRoot);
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
    repoRoot: repoKey(input.repoRoot),
    effectiveRoot: path.resolve(input.effectiveRoot),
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

export function findCrossSessionWriteConflicts(input: {
  sessionId: string;
  repoRoot: string;
  effectiveRoot: string;
  filePath: string;
}): SessionWriteConflict[] {
  const rel = normalizeRepoRelativePath(input.repoRoot, input.effectiveRoot, input.filePath);
  if (!rel) return [];

  const repo = repoKey(input.repoRoot);
  const selfId = input.sessionId.trim();
  const conflicts: SessionWriteConflict[] = [];

  for (const entry of activeSessions.values()) {
    if (entry.sessionId === selfId) continue;
    if (entry.repoRoot !== repo) continue;
    // In one checkout an idle chat's work is simply the file as it is; in another it still waits to be merged.
    if (!entry.running && entry.effectiveRoot === path.resolve(input.effectiveRoot)) continue;
    if (entry.paths.has(rel)) {
      conflicts.push({ path: rel, otherSessionId: entry.sessionId });
    }
  }
  return conflicts;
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
 * session of the same repo wrote `filePath` (absolute or workspace-relative)
 * after that point.
 */
export function openForeignWriteWindow(input: {
  sessionId: string;
  repoRoot: string;
  effectiveRoot: string;
}): (filePath: string) => boolean {
  const opened = writeSequence;
  const repo = repoKey(input.repoRoot);
  const selfId = input.sessionId.trim();
  return (filePath) => {
    const rel = normalizeRepoRelativePath(input.repoRoot, input.effectiveRoot, filePath);
    if (!rel) return false;
    for (const entry of activeSessions.values()) {
      if (entry.sessionId === selfId || entry.repoRoot !== repo) continue;
      if ((entry.paths.get(rel) ?? 0) > opened) return true;
    }
    return false;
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
  const peers: LiveSessionPeer[] = [];
  for (const entry of activeSessions.values()) {
    if (entry.sessionId === self.sessionId || entry.repoRoot !== self.repoRoot) continue;
    if (entry.effectiveRoot !== self.effectiveRoot || !entry.running) continue;
    const paths = [...entry.paths.entries()].sort((a, b) => a[1] - b[1]).map(([rel]) => rel);
    peers.push({ sessionId: entry.sessionId, paths });
  }
  return peers;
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
