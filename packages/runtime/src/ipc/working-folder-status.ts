/**
 * The chat's working folder as the explorer's second root: where it is, what
 * the chat may do there, and which files THIS conversation changed in it.
 */

import {
  changesWithinFolder,
  type FolderChange
} from "../checkpoints/checkpoint-folder-changes.js";
import { chatWorkingFolderGrant } from "./explorer-root.js";
import type { IpcServerDeps } from "./ipc-server-deps.js";

export interface WorkingFolderStatusResult {
  success: boolean;
  root?: string;
  access?: "read" | "write";
  /** Whose folder it is: the chat's own choice or its project's. */
  origin?: "chat" | "project";
  changes?: FolderChange[];
  /** More files changed than `changes` carries. */
  truncated?: boolean;
  error?: string;
}

export function workingFolderStatus(
  deps: Pick<IpcServerDeps, "getWorkingFolder" | "getWorkingFolderOrigin" | "checkpointManager">
): WorkingFolderStatusResult {
  const grant = chatWorkingFolderGrant(deps);
  if (!grant) return { success: true };
  const manager = deps.checkpointManager;
  const folder =
    manager?.listRunFiles === undefined
      ? { changes: [], truncated: false }
      : changesWithinFolder(
          { listRuns: () => manager.listRuns(), listRunFiles: (id) => manager.listRunFiles!(id) },
          grant.path
        );
  return {
    success: true,
    root: grant.path,
    access: grant.access,
    ...originField(deps.getWorkingFolderOrigin?.() ?? null),
    changes: folder.changes,
    ...(folder.truncated ? { truncated: true } : {})
  };
}

function originField(origin: "chat" | "project" | null): Pick<WorkingFolderStatusResult, "origin"> {
  return origin ? { origin } : {};
}
