/**
 * Which folder an explorer call reads or writes: the project workspace
 * (default) or the chat's working folder. The wire carries an enum, never a
 * path — the working folder resolves through the grant plane
 * (`sandbox-roots.ts`), so the folder a client names is always one the chat
 * was granted.
 */

import path from "node:path";

import { folderEntryPath } from "../checkpoints/checkpoint-folder-changes.js";
import {
  workingFolderGrant,
  type WorkspaceGrant
} from "../tools/definitions/handlers/sandbox-roots.js";
import {
  checkpointSinkForRoot,
  type UserFileOperationCheckpointSink
} from "../tools/workspace-user-write.js";
import { workspaceChangeFeed } from "../tools/workspace-change-feed.js";
import type { IpcServerDeps } from "./ipc-server-deps.js";

export const WORKSPACE_FILE_ROOTS = ["workspace", "working-folder"] as const;
export type WorkspaceFileRoot = (typeof WORKSPACE_FILE_ROOTS)[number];

export interface ExplorerRoot {
  kind: WorkspaceFileRoot;
  root: string;
  writable: boolean;
}

type ExplorerDeps = Pick<IpcServerDeps, "workspaceRoot" | "getWorkingFolder">;

/** The conversation's working-folder grant, or null without one. */
export function chatWorkingFolderGrant(deps: Pick<IpcServerDeps, "getWorkingFolder">) {
  return workingFolderGrant({ workingFolder: deps.getWorkingFolder?.() ?? null });
}

export function resolveExplorerRoot(
  deps: ExplorerDeps,
  requested: unknown
): ExplorerRoot | { error: string } {
  if (requested === undefined || requested === "workspace") {
    return { kind: "workspace", root: deps.workspaceRoot, writable: true };
  }
  if (requested !== "working-folder") return { error: "root must be workspace or working-folder" };
  const grant = chatWorkingFolderGrant(deps);
  return grant ? explorerRootForGrant(grant) : { error: "This chat has no working folder." };
}

/** Reading is allowed by any grant; writing only by a `write` one. */
export function explorerRootForGrant(grant: WorkspaceGrant): ExplorerRoot {
  return { kind: "working-folder", root: grant.path, writable: grant.access === "write" };
}

/** Settled-change counter of the folder a call searches (search cache key). */
export function explorerRevision(deps: IpcServerDeps, target: ExplorerRoot): number {
  return target.kind === "working-folder"
    ? workspaceChangeFeed(target.root).revision
    : (deps.getWorkspaceFilesRevision?.() ?? 0);
}

/**
 * Where a file operation records its undo points. The working folder is an
 * extra write root of the conversation's checkpoint manager, so its subjects
 * enter as absolute paths under that root.
 */
export function explorerCheckpointSink(
  deps: Pick<IpcServerDeps, "checkpointManager">,
  target: ExplorerRoot
): UserFileOperationCheckpointSink | undefined {
  const manager = deps.checkpointManager;
  if (!manager) return undefined;
  return target.kind === "working-folder" ? checkpointSinkForRoot(manager, target.root) : manager;
}

/** Absolute paths for the explorers' change feed, plus the undo spelling of the result. */
export function explorerChangedPaths(target: ExplorerRoot, relPaths: string[]): string[] {
  return target.kind === "working-folder"
    ? relPaths.map((rel) => path.join(target.root, rel))
    : relPaths;
}

export function explorerUndoPath(target: ExplorerRoot, relPath: string): string | undefined {
  if (target.kind !== "working-folder") return undefined;
  return folderEntryPath(target.root, path.join(target.root, relPath)) ?? undefined;
}
