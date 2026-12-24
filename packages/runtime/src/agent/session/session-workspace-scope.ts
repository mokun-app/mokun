/**
 * Session workspace scope — ownership + catalog membership.
 *
 * Class of concern: every chat belongs to exactly one workspace. Saves must not
 * silently re-attribute a session to the process root (boot/flush/yank), and
 * list/delete filters must use the same path key as hashing/classify
 * (`realpath` when available, else `path.resolve`).
 *
 * New tools/surfaces inherit correct scoping by going through these helpers —
 * do not add ad-hoc `workspaceRoot !==` checks elsewhere.
 */

import { existsSync, realpathSync } from "node:fs";
import path from "node:path";
import { getGlobalConfigDirFromEnv } from "@mokun/core";
import { noteSuppressedError } from "../../utils/unknown-error.js";

/** Resolve a workspace path to a stable comparison key (macOS case/aliases). */
export function canonicalizeSessionWorkspace(workspaceRoot: string): string {
  const trimmed = workspaceRoot.trim();
  if (!trimmed) return trimmed;
  try {
    if (existsSync(trimmed)) return realpathSync(trimmed);
  } catch (error) {
    noteSuppressedError("session-workspace-scope.canonicalizeSessionWorkspace", error, "probe");
  }
  return path.resolve(trimmed);
}

export function normalizeSessionWorkspaceRoot(
  workspaceRoot: string | undefined | null
): string | undefined {
  const trimmed = workspaceRoot?.trim();
  if (!trimmed) return undefined;
  return canonicalizeSessionWorkspace(trimmed);
}

/** The shared chat space every chat without a project lives in (`<configDir>/Chat Workspace`). */
export function sharedChatWorkspaceRoot(): string {
  return canonicalizeSessionWorkspace(path.join(getGlobalConfigDirFromEnv(), "Chat Workspace"));
}

/**
 * Sticky ownership: once a session is stamped with a workspace, ordinary saves
 * keep that stamp. The process root may only fill a missing stamp (first save);
 * a save that names none lands in the shared chat space, so no stored session
 * is ever without a root.
 */
export function resolvePersistedWorkspaceAttribution(args: {
  existingWorkspaceRoot?: string | undefined;
  candidateWorkspaceRoot?: string | undefined;
}): { workspaceRoot: string; projectName: string } {
  const sticky = normalizeSessionWorkspaceRoot(args.existingWorkspaceRoot);
  const candidate = normalizeSessionWorkspaceRoot(args.candidateWorkspaceRoot);
  const chosen = sticky ?? candidate ?? sharedChatWorkspaceRoot();
  return {
    workspaceRoot: chosen,
    projectName: path.basename(chosen)
  };
}

/**
 * Scope predicate for one list/delete pass over the session store.
 *
 * Canonicalization hits the filesystem (`realpath`), so doing it per file —
 * for both sides of the comparison — turns a sidebar refresh into thousands of
 * syscalls. The matcher resolves the filter once and memoizes session roots for
 * its own lifetime: within a single pass the filesystem is effectively constant,
 * and the number of distinct roots is tiny next to the number of sessions.
 */
export function createSessionWorkspaceMatcher(
  filterWorkspaceRoot: string | undefined
): (sessionWorkspaceRoot: string | undefined) => boolean {
  const filterKey = normalizeSessionWorkspaceRoot(filterWorkspaceRoot);
  if (!filterKey) return () => true;
  const resolved = new Map<string, string | undefined>();
  return (sessionWorkspaceRoot) => {
    const raw = sessionWorkspaceRoot?.trim();
    if (!raw) return false;
    if (!resolved.has(raw)) resolved.set(raw, normalizeSessionWorkspaceRoot(raw));
    return resolved.get(raw) === filterKey;
  };
}

/** True when a session's stored root belongs to the list/delete scope. */
export function sessionBelongsToWorkspace(
  sessionWorkspaceRoot: string | undefined,
  filterWorkspaceRoot: string
): boolean {
  return createSessionWorkspaceMatcher(filterWorkspaceRoot)(sessionWorkspaceRoot);
}
