/**
 * Workspace file IO adapters over the runtime IPC (`executeRaw`): listing,
 * text + base64 reads, checkpointed writes, runtime-owned fuzzy search and
 * checkpointed file operations. One decoding owner for the explorer, the
 * editor and Quick Open — the runtime stays the authority for containment,
 * ignore rules, ranking and undo checkpoints.
 */

import type { ChatStore } from "../application/chat-store.js";
import { isRecord } from "../domain/is-record.js";
import { readTextMatches, type WorkspaceTextMatches } from "../domain/workspace-text-search.js";
import { readWorkingFolderStatus, type WorkingFolderStatus } from "../domain/working-folder.js";
import { uiText } from "../i18n/ui-text.js";

type Executor = Pick<ChatStore, "executeRaw">;

export interface WorkspaceListing {
  entries: Array<{ path: string; name: string; isDirectory: boolean }>;
  truncated: boolean;
}

/** A read the runtime refused; `reason` is its machine-readable cause, absent from an older runtime. */
export interface WorkspaceReadFailure {
  ok: false;
  error: string;
  reason?: string;
  sizeBytes?: number;
  modifiedAtMs?: number;
}

export type WorkspaceReadOutcome =
  { ok: true; content: string; modifiedAtMs: number; sizeBytes?: number } | WorkspaceReadFailure;

export type WorkspaceBinaryReadOutcome =
  | { ok: true; contentBase64: string; mimeType: string; modifiedAtMs: number; sizeBytes: number }
  | WorkspaceReadFailure;

export type WorkspaceWriteOutcome =
  { ok: true; modifiedAtMs?: number } | { ok: false; conflict?: boolean; error?: string };

export interface WorkspaceSearchHit {
  path: string;
  score: number;
  positions: number[];
}

export type WorkspaceFileOp = "createFile" | "createFolder" | "rename" | "duplicate" | "delete";

/**
 * Which tree a file call addresses: the chat/code workspace, the chat's own copy
 * of it (a git worktree), or the chat's attached working folder.
 */
export type WorkspaceFileRoot = "workspace" | "working-copy" | "working-folder";

export type WorkspaceOpOutcome =
  | {
      ok: true;
      path: string;
      runId: string | null;
      /** Working folder only: the `revertCheckpointFile` path of the result. */
      undoPath?: string;
    }
  | { ok: false; error: string };

export interface WorkspaceFileIO {
  /** `depth` defaults to 4; `includeHidden` mirrors the Swift explorer. */
  listDir(
    path: string,
    options?: { depth?: number; includeHidden?: boolean }
  ): Promise<WorkspaceListing>;
  readFile(path: string, options?: { maxBytes?: number }): Promise<WorkspaceReadOutcome>;
  readFileBase64(
    path: string,
    options?: { maxBytes?: number }
  ): Promise<WorkspaceBinaryReadOutcome>;
  writeFile(
    path: string,
    content: string,
    expectedModifiedAtMs: number,
    force?: boolean
  ): Promise<WorkspaceWriteOutcome>;
  searchFiles(query: string, limit?: number): Promise<WorkspaceSearchHit[]>;
  /** The lines of the files that hold `query`. */
  searchText(query: string, limit?: number): Promise<WorkspaceTextMatches>;
  fileOperation(
    op: WorkspaceFileOp,
    path: string,
    extra?: { newPath?: string; content?: string }
  ): Promise<WorkspaceOpOutcome>;
  /** The same calls addressing another tree (the Folder tab uses `"working-folder"`). */
  forRoot(root: WorkspaceFileRoot): WorkspaceFileIO;
  /** The displayed chat's working folder; null when none is attached. Throws when the call fails. */
  workingFolderStatus(): Promise<WorkingFolderStatus | null>;
}

function failure(
  outcome: Awaited<ReturnType<ChatStore["executeRaw"]>>,
  result: unknown,
  fallback: string
): string {
  if (isRecord(result) && typeof result.error === "string" && result.error.length > 0) {
    return result.error;
  }
  return outcome.kind === "ok" ? fallback : outcome.message;
}

function sizeOf(result: unknown): { sizeBytes?: number; modifiedAtMs?: number } {
  if (!isRecord(result)) return {};
  const { sizeBytes, modifiedAtMs } = result;
  return {
    ...(typeof sizeBytes === "number" ? { sizeBytes } : {}),
    ...(typeof modifiedAtMs === "number" ? { modifiedAtMs } : {})
  };
}

function readFailure(
  outcome: Awaited<ReturnType<ChatStore["executeRaw"]>>,
  result: unknown
): WorkspaceReadFailure {
  return {
    ok: false,
    error: failure(outcome, result, uiText("app.errors.readFile")),
    ...(isRecord(result) && typeof result.reason === "string" ? { reason: result.reason } : {}),
    ...sizeOf(result)
  };
}

function readSearchHit(hit: unknown): WorkspaceSearchHit[] {
  if (!isRecord(hit) || typeof hit.path !== "string") return [];
  const { path, score, positions } = hit;
  return [
    {
      path,
      score: typeof score === "number" ? score : 0,
      positions: Array.isArray(positions)
        ? positions.filter((value): value is number => typeof value === "number")
        : []
    }
  ];
}

async function fetchWorkingFolderStatus(store: Executor): Promise<WorkingFolderStatus | null> {
  const outcome = await store.executeRaw("workingFolderStatus", {});
  const result = outcome.kind === "ok" ? outcome.result : null;
  if (!isRecord(result) || result.success !== true) {
    throw new Error(failure(outcome, result, uiText("app.errors.listFiles")));
  }
  return readWorkingFolderStatus(result);
}

function readEntry(entry: unknown): Array<{ path: string; name: string; isDirectory: boolean }> {
  return isRecord(entry) &&
    typeof entry.path === "string" &&
    typeof entry.name === "string" &&
    typeof entry.isDirectory === "boolean"
    ? [{ path: entry.path, name: entry.name, isDirectory: entry.isDirectory }]
    : [];
}

function executorFor(executor: Executor, chat: string): Executor {
  return {
    executeRaw: (method, params, options) =>
      executor.executeRaw(method, params, { ...options, sessionId: chat })
  };
}

/**
 * Every call but the workspace's names its tree by the enum, so the runtime
 * resolves the folder from the chat itself.
 */
export function createWorkspaceFileIO(
  store: Executor,
  root: WorkspaceFileRoot = "workspace"
): WorkspaceFileIO {
  const rootParam = root === "workspace" ? {} : { root };
  return {
    forRoot: (other) => createWorkspaceFileIO(store, other),

    async listDir(path, options) {
      const outcome = await store.executeRaw("listWorkspaceFiles", {
        path,
        depth: options?.depth ?? 4,
        ...(options?.includeHidden === true ? { includeHidden: true } : {}),
        ...rootParam
      });
      const result = outcome.kind === "ok" ? outcome.result : null;
      if (!isRecord(result) || result.success !== true || !Array.isArray(result.entries)) {
        throw new Error(failure(outcome, result, uiText("app.errors.listFiles")));
      }
      const entries = result.entries.flatMap(readEntry);
      return { entries, truncated: result.truncated === true };
    },

    async readFile(path, options) {
      const outcome = await store.executeRaw("readWorkspaceFile", {
        path,
        ...(options?.maxBytes !== undefined ? { maxBytes: options.maxBytes } : {}),
        ...rootParam
      });
      const result = outcome.kind === "ok" ? outcome.result : null;
      if (!isRecord(result) || result.success !== true || typeof result.content !== "string") {
        return readFailure(outcome, result);
      }
      return {
        ok: true,
        content: result.content,
        modifiedAtMs: typeof result.modifiedAtMs === "number" ? result.modifiedAtMs : 0,
        ...sizeOf(result)
      };
    },

    async readFileBase64(path, options) {
      const outcome = await store.executeRaw("readWorkspaceFile", {
        path,
        encoding: "base64",
        ...(options?.maxBytes !== undefined ? { maxBytes: options.maxBytes } : {}),
        ...rootParam
      });
      const result = outcome.kind === "ok" ? outcome.result : null;
      if (
        !isRecord(result) ||
        result.success !== true ||
        typeof result.contentBase64 !== "string"
      ) {
        return readFailure(outcome, result);
      }
      return {
        ok: true,
        contentBase64: result.contentBase64,
        mimeType:
          typeof result.mimeType === "string" ? result.mimeType : "application/octet-stream",
        modifiedAtMs: typeof result.modifiedAtMs === "number" ? result.modifiedAtMs : 0,
        sizeBytes: typeof result.sizeBytes === "number" ? result.sizeBytes : 0
      };
    },

    async writeFile(path, content, expectedModifiedAtMs, force) {
      const outcome = await store.executeRaw("writeWorkspaceFile", {
        path,
        content,
        expectedModifiedAtMs,
        ...(force === true ? { force: true } : {}),
        ...rootParam
      });
      const result = outcome.kind === "ok" ? outcome.result : null;
      if (!isRecord(result) || result.success !== true) {
        if (isRecord(result) && result.conflict === true) return { ok: false, conflict: true };
        return { ok: false, error: failure(outcome, result, uiText("app.errors.save")) };
      }
      return {
        ok: true,
        ...(typeof result.modifiedAtMs === "number" ? { modifiedAtMs: result.modifiedAtMs } : {})
      };
    },

    async searchFiles(query, limit) {
      const outcome = await store.executeRaw("searchWorkspaceFiles", {
        query,
        ...(limit !== undefined ? { limit } : {}),
        ...rootParam
      });
      const result = outcome.kind === "ok" ? outcome.result : null;
      if (!isRecord(result) || result.success !== true || !Array.isArray(result.results)) {
        throw new Error(failure(outcome, result, uiText("app.errors.search")));
      }
      return result.results.flatMap(readSearchHit);
    },

    async searchText(query, limit) {
      const outcome = await store.executeRaw("searchWorkspaceText", { query, limit, ...rootParam });
      const result = outcome.kind === "ok" ? outcome.result : null;
      if (!isRecord(result) || result.success !== true) {
        throw new Error(failure(outcome, result, uiText("app.errors.search")));
      }
      return readTextMatches(result);
    },

    async fileOperation(op, path, extra) {
      const outcome = await store.executeRaw("workspaceFileOperation", {
        op,
        path,
        ...(extra?.newPath !== undefined ? { newPath: extra.newPath } : {}),
        ...(extra?.content !== undefined ? { content: extra.content } : {}),
        ...rootParam
      });
      const result = outcome.kind === "ok" ? outcome.result : null;
      if (!isRecord(result) || result.success !== true) {
        return { ok: false, error: failure(outcome, result, uiText("app.errors.fileOperation")) };
      }
      return {
        ok: true,
        path: typeof result.path === "string" ? result.path : (extra?.newPath ?? path),
        runId: typeof result.runId === "string" ? result.runId : null,
        ...(typeof result.undoPath === "string" ? { undoPath: result.undoPath } : {})
      };
    },

    workingFolderStatus: () => fetchWorkingFolderStatus(store)
  };
}

/**
 * The files of the folder the shown chat works in. Those of its own copy are
 * bound to that chat: a call made while another chat comes to the front still
 * lands in the copy its file was read from.
 */
export function chatFileIO(
  store: Executor,
  shown: { workingCopyRoot: string | null; sessionId: string | null }
): WorkspaceFileIO {
  const { workingCopyRoot, sessionId } = shown;
  if (workingCopyRoot === null || sessionId === null) return createWorkspaceFileIO(store);
  return createWorkspaceFileIO(executorFor(store, sessionId), "working-copy");
}
