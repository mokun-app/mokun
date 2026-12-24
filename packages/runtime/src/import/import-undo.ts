/**
 * Undoing a batch removes what the ledger says it created: memories
 * (hard-deleted, so no tombstone stays), chats, then projects through the
 * existing delete paths. A chat the user has continued stays, and a project
 * that holds such a chat or has since gained a chat, a memory or a file of the
 * user's stays without the other imported items; the result names both. The
 * batch's memories belong to the import, not to one chat, so they go either
 * way; memories made from the user's own turns are not in the ledger. Items
 * already gone count as removed; what could not be removed stays in the ledger.
 */
import fs from "node:fs";

import { listSessions } from "../agent/session/session-store.js";
import type { IpcServerDeps } from "../ipc/ipc-server-deps.js";
import type { ImportUndoKept, IpcImportMethods } from "../ipc/protocol/import.js";
import { noteSuppressedError, unknownErrorMessage } from "../utils/unknown-error.js";
import { asRecord } from "../utils/unknown-record.js";
import { importedChatContinued } from "./import-chat-write.js";
import {
  boundProjectWrites,
  projectHasOtherFiles,
  putImportBatch,
  readImportLedger,
  removeImportBatch,
  type ImportBatchRecord
} from "./import-ledger.js";
import { resolveMemoryTarget, type MemoryDeps } from "./import-memory-write.js";
import { sharedImportSession, type ImportSession } from "./import-preview.js";

export type UndoDeps = MemoryDeps &
  Pick<IpcServerDeps, "configDir" | "deleteSession" | "deleteProject">;

export type UndoResult = IpcImportMethods["undoImport"]["result"];

interface UndoRun {
  deps: UndoDeps;
  batch: ImportBatchRecord;
  removed: UndoResult["removed"];
  kept: ImportUndoKept;
  /** What is still to be undone. */
  left: Pick<ImportBatchRecord, "memories" | "sessionIds" | "projects">;
  error?: string;
}

function removeMemories(run: UndoRun): void {
  for (const memory of run.batch.memories) {
    const service =
      resolveMemoryTarget(run.deps, memory.root)?.service ?? run.deps.memoryService ?? undefined;
    if (!service) run.left.memories.push(memory);
    else if (service.hardDelete(memory.id)) run.removed.memories++;
  }
}

async function removeChats(run: UndoRun): Promise<void> {
  const stored = new Map(listSessions().map((chat) => [chat.id, chat]));
  for (const id of run.batch.sessionIds) {
    const chat = stored.get(id);
    if (!chat) {
      run.removed.chats++;
      continue;
    }
    try {
      if (importedChatContinued(id, run.batch.createdAt)) {
        run.kept.chats.push({ id, ...(chat.title ? { title: chat.title } : {}) });
        continue;
      }
      const result = await run.deps.deleteSession?.(id);
      if (result?.ok) {
        run.removed.chats++;
        continue;
      }
      if (result?.error) run.error ??= result.error.message;
    } catch (error) {
      noteSuppressedError("import-undo.deleteSession", error, "best-effort");
      run.error ??= unknownErrorMessage(error);
    }
    run.left.sessionIds.push(id);
  }
}

/** Whether the project holds a kept chat, or a chat, memory or file the batch did not bring in. */
function holdsOtherContent(run: UndoRun, project: ImportBatchRecord["projects"][number]): boolean {
  const imported = new Set(run.batch.sessionIds);
  const kept = new Set(run.kept.chats.map((chat) => chat.id));
  if (listSessions(project.root).some((chat) => !imported.has(chat.id) || kept.has(chat.id))) {
    return true;
  }
  const target = resolveMemoryTarget(run.deps, project.root);
  const ownMemories = new Set(run.batch.memories.map((memory) => memory.id));
  const found = target?.service.list({
    workspaceHash: target.workspaceHash,
    minConfidence: 0,
    maxResults: ownMemories.size + 1
  }).results;
  if (found?.some((memory) => !ownMemories.has(memory.id))) return true;
  return projectHasOtherFiles(project, imported);
}

/** An empty list is also what an unreadable index reads as, so then the folder must be gone too. */
function projectIsGone(deps: UndoDeps, project: ImportBatchRecord["projects"][number]): boolean {
  const records = deps.listChatProjectRecords?.();
  if (!records || records.some((record) => asRecord(record)?.id === project.id)) return false;
  return records.length > 0 || !fs.existsSync(project.root);
}

function keptProject(deps: UndoDeps, id: string): ImportUndoKept["projects"][number] {
  const records = deps.listChatProjectRecords?.() ?? [];
  const name = asRecord(records.find((record) => asRecord(record)?.id === id))?.name;
  return { id, ...(typeof name === "string" && name ? { name } : {}) };
}

/** Deleting a project takes its chats and memories along, so none of the batch's may be left in it. */
function hasLeftovers(run: UndoRun, root: string): boolean {
  if (run.left.memories.some((memory) => memory.root === root)) return true;
  const left = new Set(run.left.sessionIds);
  return left.size > 0 && listSessions(root).some((chat) => left.has(chat.id));
}

async function removeProjects(run: UndoRun): Promise<void> {
  for (const project of run.batch.projects) {
    if (projectIsGone(run.deps, project)) {
      run.removed.projects++;
      continue;
    }
    try {
      if (holdsOtherContent(run, project)) {
        run.kept.projects.push(keptProject(run.deps, project.id));
        continue;
      }
      if (!hasLeftovers(run, project.root) && run.deps.deleteProject) {
        await run.deps.deleteProject({ workspaceRoot: project.root, projectId: project.id });
        run.removed.projects++;
        continue;
      }
    } catch (error) {
      noteSuppressedError("import-undo.deleteProject", error, "best-effort");
      run.error ??= unknownErrorMessage(error);
    }
    run.left.projects.push(project);
  }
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
  const latest =
    readImportLedger(deps.configDir).find((entry) => entry.batchId === batchId) ?? record;
  const batch = { ...latest, projects: boundProjectWrites(latest.projects) };

  const left: UndoRun["left"] = { memories: [], sessionIds: [], projects: [] };
  const kept: ImportUndoKept = { chats: [], projects: [] };
  const run: UndoRun = { deps, batch, removed, kept, left };
  removeMemories(run);
  await removeChats(run);
  await removeProjects(run);
  const named = kept.chats.length + kept.projects.length > 0 ? { kept } : {};
  if (left.memories.length + left.sessionIds.length + left.projects.length === 0) {
    removeImportBatch(deps.configDir, batchId);
    return { success: true, removed, ...named };
  }
  putImportBatch(deps.configDir, { ...batch, ...left });
  return { success: false, removed, ...named, ...(run.error ? { error: run.error } : {}) };
}
