/**
 * Which folder a file call reads or writes: the project workspace (default),
 * the working copy a code chat changes instead of it (its git worktree), or
 * the chat's working folder. The wire carries an enum, never a path — the
 * working copy is the chat's own binding and the working folder resolves
 * through the grant plane (`sandbox-roots.ts`), so the folder a client names is
 * always one the chat has.
 */

import path from "node:path";

import { folderEntryPath } from "../checkpoints/checkpoint-folder-changes.js";
import { workingFolderGrant, type WorkspaceGrant } from "../tools/sandbox-roots.js";
import type { UserChangeRecorder } from "../checkpoints/checkpoint-user-runs.js";
import { workspaceChangeFeed } from "../tools/workspace/workspace-change-feed.js";
import type { IpcServerDeps } from "./ipc-server-deps.js";

export const WORKSPACE_FILE_ROOTS = ["workspace", "working-copy", "working-folder"] as const;
export type WorkspaceFileRoot = (typeof WORKSPACE_FILE_ROOTS)[number];

export interface ExplorerRoot {
  kind: WorkspaceFileRoot;
  root: string;
  writable: boolean;
  /** Outside the folder the chat's checkpoints are relative to: undo entries carry absolute paths. */
  extra: boolean;
}

type ExplorerDeps = Pick<
  IpcServerDeps,
  "workspaceRoot" | "getWorkingCopyRoot" | "getWorkingFolder"
>;

/** The conversation's working-folder grant, or null without one. */
export function chatWorkingFolderGrant(deps: Pick<IpcServerDeps, "getWorkingFolder">) {
  return workingFolderGrant({ workingFolder: deps.getWorkingFolder?.() ?? null });
}

export function resolveExplorerRoot(
  deps: ExplorerDeps,
  requested: unknown
): ExplorerRoot | { error: string } {
  const workingCopy = deps.getWorkingCopyRoot?.() ?? null;
  if (requested === undefined || requested === "workspace") {
    const extra = workingCopy !== null;
    return { kind: "workspace", root: deps.workspaceRoot, writable: true, extra };
  }
  if (requested === "working-copy") {
    return workingCopy
      ? { kind: "working-copy", root: workingCopy, writable: true, extra: false }
      : { error: "This chat works in the project folder." };
  }
  if (requested !== "working-folder") {
    return { error: `root must be one of ${WORKSPACE_FILE_ROOTS.join(", ")}` };
  }
  const grant = chatWorkingFolderGrant(deps);
  return grant ? explorerRootForGrant(grant) : { error: "This chat has no working folder." };
}

/** Reading is allowed by any grant; writing only by a `write` one. */
export function explorerRootForGrant(grant: WorkspaceGrant): ExplorerRoot {
  return {
    kind: "working-folder",
    root: grant.path,
    writable: grant.access === "write",
    extra: true
  };
}

/** Settled-change counter of the folder a call searches (search cache key). */
export function explorerRevision(
  deps: Pick<IpcServerDeps, "getWorkspaceFilesRevision">,
  target: ExplorerRoot
): number {
  return target.kind === "workspace"
    ? (deps.getWorkspaceFilesRevision?.() ?? 0)
    : workspaceChangeFeed(target.root).revision;
}

/** The user change a file operation records its undo point in. */
export function explorerUserChange(
  deps: Pick<IpcServerDeps, "checkpointManager" | "store">,
  target: ExplorerRoot
): UserChangeRecorder | undefined {
  return deps.checkpointManager?.userChange(
    {
      label: "Change in the explorer",
      change: "edit",
      duringRun: deps.store.getState().generating
    },
    target.extra ? { writeRoots: [target.root] } : {}
  );
}

/** Absolute paths for the explorers' change feed, plus the undo spelling of the result. */
export function explorerChangedPaths(target: ExplorerRoot, relPaths: string[]): string[] {
  return target.kind === "workspace"
    ? relPaths
    : relPaths.map((rel) => path.join(target.root, rel));
}

export function explorerUndoPath(target: ExplorerRoot, relPath: string): string | undefined {
  if (!target.extra) return undefined;
  return folderEntryPath(target.root, path.join(target.root, relPath)) ?? undefined;
}
