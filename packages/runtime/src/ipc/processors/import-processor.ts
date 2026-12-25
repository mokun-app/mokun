import { commitImport, type CommitRequest } from "../../import/import-commit.js";
import { readImportLedger } from "../../import/import-ledger.js";
import {
  createPreview,
  sharedImportSession,
  type ImportSession
} from "../../import/import-preview.js";
import type { ImportApp } from "../../import/import-bundle.js";
import { ImportReadError, type ImportSource } from "../../import/import-read.js";
import { undoImport } from "../../import/import-undo.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";
import type { IpcActionProcessor } from "../action-router.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import { IPC_IMPORT_METHODS, type IpcActionResult, type IpcMethod } from "../protocol.js";
import type { ImportErrorCode } from "../protocol/import.js";

export interface ImportProcessorContext {
  deps: IpcServerDeps;
  broadcastState: () => void;
  broadcastSessionListUpdated: () => void;
  /** Tests give their own; the runtime has one. */
  session?: ImportSession;
}

/** The router's entry for the import methods. */
export function importProcessor(context: ImportProcessorContext): IpcActionProcessor {
  return {
    name: "import",
    handle: (method, params) => handleImportAction(context, method, params)
  };
}

function refused(code: ImportErrorCode, error: string): IpcActionResult {
  return { handled: true, result: { success: false, code, error } };
}

async function preview(
  context: ImportProcessorContext,
  session: ImportSession,
  params: unknown
): Promise<IpcActionResult> {
  const { deps } = context;
  const { paste, paths, sort } = params as {
    paste?: { text: string; app?: ImportApp };
    paths?: string[];
    sort: boolean;
  };
  const source: ImportSource | undefined = paste
    ? { kind: "paste", text: paste.text, ...(paste.app ? { app: paste.app } : {}) }
    : paths
      ? { kind: "paths", paths }
      : undefined;
  if (!source || (paste && paths)) return refused("invalid", "exactly one of paste or paths");
  try {
    const result = await createPreview(session, {
      source,
      sort,
      gateway: deps.gateway,
      modelId: deps.store.getState().activeModel
    });
    return { handled: true, result: { success: true, ...result } };
  } catch (error) {
    if (error instanceof ImportReadError) {
      const { code, message, phrase } = error;
      const result = { success: false, code, error: message, displayPhrases: { error: phrase } };
      return { handled: true, result };
    }
    return refused("unavailable", unknownErrorMessage(error, "previewImport failed"));
  }
}

async function commit(
  context: ImportProcessorContext,
  session: ImportSession,
  params: unknown
): Promise<IpcActionResult> {
  try {
    const result = await commitImport(context.deps, params as CommitRequest, session);
    context.broadcastSessionListUpdated();
    context.broadcastState();
    return { handled: true, result: { success: true, ...result } };
  } catch (error) {
    const message = unknownErrorMessage(error, "commitImport failed");
    return refused(
      session.get((params as CommitRequest).previewId) ? "unavailable" : "expired",
      message
    );
  }
}

function status(deps: Pick<IpcServerDeps, "configDir">, session: ImportSession): IpcActionResult {
  const batches = deps.configDir ? readImportLedger(deps.configDir) : [];
  const learning = session.learning.status();
  return {
    handled: true,
    result: {
      batches: batches.map((batch) => ({
        batchId: batch.batchId,
        app: batch.app,
        createdAt: batch.createdAt,
        counts: {
          memories: batch.memories.length,
          projects: batch.projects.length,
          chats: batch.sessionIds.length
        }
      })),
      ...(learning ? { learning } : {})
    }
  };
}

export async function handleImportAction(
  context: ImportProcessorContext,
  method: string,
  params: unknown
): Promise<IpcActionResult> {
  if (!IPC_IMPORT_METHODS.has(method as IpcMethod)) return { handled: false };
  const session = context.session ?? sharedImportSession();
  switch (method) {
    case "previewImport":
      return preview(context, session, params);
    case "commitImport":
      return commit(context, session, params);
    case "undoImport": {
      const result = await undoImport(
        context.deps,
        (params as { batchId: string }).batchId,
        session
      );
      context.broadcastSessionListUpdated();
      context.broadcastState();
      return { handled: true, result };
    }
    default:
      return status(context.deps, session);
  }
}
