import type { IpcServerDeps } from "../ipc-server-deps.js";
import type { IpcActionResult, IpcMethod } from "../protocol.js";
import {
  DELETED_RETENTION_MS,
  listDeletedFiles,
  purgeDeletedFile
} from "../../chat/library-deleted.js";
import { restoreDeletedLibraryEntry } from "../../chat/library-remove.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";
import { projectRootOfArgs } from "./project-root-args.js";

const DELETED_FILE_METHODS: ReadonlySet<IpcMethod> = new Set<IpcMethod>([
  "listDeletedProjectFiles",
  "restoreDeletedProjectFile",
  "purgeDeletedProjectFile"
]);

function failure(error: unknown, fallback: string): IpcActionResult {
  return {
    handled: true,
    result: { success: false, error: unknownErrorMessage(error, fallback) }
  };
}

/** Recently deleted project files (`chat/library-deleted.ts`): list, restore, purge. Host only. */
export function handleDeletedFilesAction(
  context: { deps: IpcServerDeps },
  method: string,
  params: unknown
): IpcActionResult {
  if (!DELETED_FILE_METHODS.has(method as IpcMethod)) return { handled: false };
  const args = (params ?? {}) as Record<string, unknown>;
  const root = projectRootOfArgs(context.deps, args);
  if (!root) return failure(null, "unknown chat project");
  const id = typeof args.id === "string" ? args.id : "";
  try {
    if (method === "listDeletedProjectFiles") {
      const entries = listDeletedFiles(root).map(({ keptMoves: _rows, ...record }) => ({
        ...record,
        expiresAt: new Date(Date.parse(record.deletedAt) + DELETED_RETENTION_MS).toISOString()
      }));
      return { handled: true, result: { success: true, entries } };
    }
    if (method === "purgeDeletedProjectFile") {
      return purgeDeletedFile(root, id)
        ? { handled: true, result: { success: true } }
        : failure(null, "that deleted file is not in the project's trash");
    }
    const restored = restoreDeletedLibraryEntry(root, id);
    context.deps.notifyWorkspaceFilesChanged?.([restored.abs]);
    return {
      handled: true,
      result: {
        success: true,
        path: restored.ref,
        absolutePath: restored.abs,
        renamed: restored.renamed,
        redirected: restored.redirected
      }
    };
  } catch (error) {
    return failure(error, `${method} failed`);
  }
}
