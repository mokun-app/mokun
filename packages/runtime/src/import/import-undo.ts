/**
 * Undoing a batch removes exactly what the ledger says it created: memories
 * (hard-deleted, so no tombstone stays), chats, then projects through the
 * existing delete paths. Items already gone count as removed.
 */
import type { IpcServerDeps } from "../ipc/ipc-server-deps.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { readImportLedger, removeImportBatch } from "./import-ledger.js";
import { resolveMemoryTarget, type MemoryDeps } from "./import-memory-write.js";
import { sharedImportSession, type ImportSession } from "./import-preview.js";

export type UndoDeps = MemoryDeps &
  Pick<IpcServerDeps, "configDir" | "deleteSession" | "deleteProject">;

export interface UndoResult {
  success: boolean;
  removed: { memories: number; chats: number; projects: number };
  error?: string;
}

export async function undoImport(
  deps: UndoDeps,
  batchId: string,
  session: ImportSession = sharedImportSession()
): Promise<UndoResult> {
  const removed = { memories: 0, chats: 0, projects: 0 };
  if (!deps.configDir) return { success: false, removed, error: "Data folder not available" };
  const record = readImportLedger(deps.configDir).find((batch) => batch.batchId === batchId);
  if (!record) return { success: false, removed, error: "Unknown import" };
  session.learning.cancel(batchId);
  await session.learning.settled();
  // A pass that wrote a memory while stopping has put it in the ledger by now.
  const batch =
    readImportLedger(deps.configDir).find((entry) => entry.batchId === batchId) ?? record;

  for (const { id, root } of batch.memories) {
    const service = resolveMemoryTarget(deps, root)?.service ?? deps.memoryService;
    if (service?.hardDelete(id)) removed.memories++;
  }
  for (const id of batch.sessionIds) {
    const result = await deps.deleteSession?.(id);
    if (result?.ok) removed.chats++;
  }
  for (const project of batch.projects) {
    try {
      await deps.deleteProject?.({ workspaceRoot: project.root, projectId: project.id });
      removed.projects++;
    } catch (error) {
      noteSuppressedError("import-undo.deleteProject", error, "best-effort");
    }
  }
  removeImportBatch(deps.configDir, batchId);
  return { success: true, removed };
}
