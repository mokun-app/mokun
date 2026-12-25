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
import { searchWorkspaceFiles } from "../workspace-file-search.js";
import { listWorkspaceFiles, readWorkspaceFile } from "../workspace-files.js";
import { workingFolderStatus } from "../working-folder-status.js";

function fail(error: string): IpcActionResult {
  return { handled: true, result: { success: false, error } };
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
    case "listWorkspaceFiles": {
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

    case "readWorkspaceFile": {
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
        options.denyHidden &&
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

    case "searchWorkspaceFiles": {
      const { query, limit } = input as { query?: string; limit?: number };
      return {
        handled: true,
        result: await searchWorkspaceFiles(target.root, query ?? "", {
          ...(typeof limit === "number" ? { limit } : {}),
          revision: explorerRevision(deps, target)
        })
      };
    }

    case "workspaceFileOperation": {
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
  }
  return { handled: false };
}
