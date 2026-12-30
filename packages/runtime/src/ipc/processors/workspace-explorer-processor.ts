import path from "node:path";

import { applyWorkspaceFileOperationForUser } from "../../tools/workspace/workspace-user-write.js";
import type { WorkspaceFileOperationKind } from "../../tools/workspace/workspace-user-write.js";
import {
  explorerChangedPaths,
  explorerRevision,
  explorerUndoPath,
  explorerUserChange,
  resolveExplorerRoot
} from "../explorer-root.js";
import { resolveFileInRoots } from "../document-preview.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import type { IpcActionResult } from "../protocol.js";
import { findTextMatches } from "../../tools/ripgrep-text-matches.js";
import { searchWorkspaceFiles } from "../workspace-file-search.js";
import { listWorkspaceFiles, readWorkspaceFile } from "../workspace-files.js";
import { workingFolderStatus } from "../working-folder-status.js";

function fail(error: string): IpcActionResult {
  return { handled: true, result: { success: false, error } };
}

type ExplorerTarget = Exclude<ReturnType<typeof resolveExplorerRoot>, { error: string }>;

function listFilesAction(target: ExplorerTarget, input: Record<string, unknown>): IpcActionResult {
  const {
    path: listPath,
    depth,
    includeHidden
  } = input as {
    path?: string;
    depth?: number;
    includeHidden?: boolean;
  };
  return {
    handled: true,
    result: listWorkspaceFiles(target.root, {
      ...(listPath !== undefined ? { path: listPath } : {}),
      ...(depth !== undefined ? { depth } : {}),
      ...(includeHidden !== undefined ? { includeHidden } : {})
    })
  };
}

function readFileAction(
  target: ExplorerTarget,
  input: Record<string, unknown>,
  denyHidden: boolean | undefined
): IpcActionResult {
  const {
    path: filePath,
    maxBytes,
    encoding
  } = input as {
    path?: string;
    maxBytes?: number;
    encoding?: "utf8" | "base64";
  };
  if (!filePath?.trim()) return fail("path is required");
  if (
    denyHidden &&
    !resolveFileInRoots(path.join(target.root, filePath.trim()), [target.root], {
      denyHidden: true
    }).ok
  ) {
    return fail(`File not found: ${filePath.trim()}`);
  }
  return {
    handled: true,
    result: readWorkspaceFile(target.root, filePath.trim(), maxBytes, encoding)
  };
}

async function searchFilesAction(
  deps: Pick<IpcServerDeps, "getWorkspaceFilesRevision">,
  target: ExplorerTarget,
  input: Record<string, unknown>
): Promise<IpcActionResult> {
  const { query, limit } = input as { query?: string; limit?: number };
  return {
    handled: true,
    result: await searchWorkspaceFiles(target.root, query ?? "", {
      ...(typeof limit === "number" ? { limit } : {}),
      revision: explorerRevision(deps, target)
    })
  };
}

/** Lines a text search lists before it asks for a narrower query. @provenance design */
const TEXT_MATCH_LIMIT = 500;

async function searchTextAction(
  target: ExplorerTarget,
  input: Record<string, unknown>
): Promise<IpcActionResult> {
  const { query, limit } = input as { query?: string; limit?: number };
  const matches = await findTextMatches(target.root, query ?? "", {
    limit: Math.max(1, Math.min(limit ?? TEXT_MATCH_LIMIT, TEXT_MATCH_LIMIT)),
    ignoreProfile: target.kind === "working-folder" ? "folder" : "code"
  });
  return { handled: true, result: { success: true, ...matches } };
}

async function fileOperationAction(
  deps: Pick<
    IpcServerDeps,
    "checkpointManager" | "notifyWorkspaceFilesChanged" | "store" | "workspaceRoot"
  >,
  target: ExplorerTarget,
  input: Record<string, unknown>
): Promise<IpcActionResult> {
  const {
    op,
    path: filePath,
    newPath,
    content
  } = input as {
    op?: WorkspaceFileOperationKind;
    path?: string;
    newPath?: string;
    content?: string;
  };
  if (!op || !filePath?.trim()) return fail("op and path are required");
  if (!target.writable) return fail("The working folder is read-only.");
  const userChange = explorerUserChange(deps, target);
  const result = await applyWorkspaceFileOperationForUser({
    workspaceRoot: target.root,
    op,
    relativePath: filePath,
    ...(typeof newPath === "string" ? { newRelativePath: newPath } : {}),
    ...(typeof content === "string" ? { content } : {}),
    ...(userChange ? { userChange } : {})
  });
  if (!result.success) return { handled: true, result };
  // Settle explorers now instead of after the watcher's write delay.
  deps.notifyWorkspaceFilesChanged?.(
    explorerChangedPaths(
      target,
      [filePath, result.path].filter((entry): entry is string => Boolean(entry))
    )
  );
  const undoPath = result.path ? explorerUndoPath(target, result.path) : undefined;
  return { handled: true, result: undoPath ? { ...result, undoPath } : result };
}

/**
 * The file explorer's calls: listing, reading, searching and file operations
 * over the project workspace or — `root: "working-folder"` — the chat's
 * working folder, plus that folder's status.
 */
export async function handleWorkspaceExplorerAction(
  deps: Pick<
    IpcServerDeps,
    | "checkpointManager"
    | "getWorkingFolder"
    | "getWorkingFolderOrigin"
    | "getWorkspaceFilesRevision"
    | "notifyWorkspaceFilesChanged"
    | "store"
    | "workspaceRoot"
  >,
  method: string,
  params: unknown,
  options: { denyHidden?: boolean } = {}
): Promise<IpcActionResult> {
  const input = (params ?? {}) as Record<string, unknown>;
  if (method === "workingFolderStatus") {
    return { handled: true, result: workingFolderStatus(deps) };
  }
  const target = resolveExplorerRoot(deps, input.root);
  if ("error" in target) return fail(target.error);

  switch (method) {
    case "listWorkspaceFiles":
      return listFilesAction(target, input);
    case "readWorkspaceFile":
      return readFileAction(target, input, options.denyHidden);
    case "searchWorkspaceFiles":
      return searchFilesAction(deps, target, input);
    case "searchWorkspaceText":
      return searchTextAction(target, input);
    case "workspaceFileOperation":
      return fileOperationAction(deps, target, input);
  }
  return { handled: false };
}
