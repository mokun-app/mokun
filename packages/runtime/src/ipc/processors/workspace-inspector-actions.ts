import path from "node:path";
import {
  killInspectorShellTask,
  listInspectorShellTasks,
  readInspectorShellTask,
  resizeInspectorShellTask,
  shellTaskRoots,
  startInspectorShellTask,
  writeInspectorShellTask
} from "../inspector-shell-tasks.js";
import {
  writeWorkspaceFileForUser,
  type WorkspaceUserWriteResult
} from "../../tools/workspace/workspace-user-write.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import { resolveExplorerRoot, type WorkspaceFileRoot } from "../explorer-root.js";
import { renderDocumentPreview } from "../document-preview.js";
import { fileChangePreview, runFileChangePreview } from "../file-change-preview.js";
import { readMediaTranscript } from "../media-transcript.js";
import { readNotebookPreview } from "../notebook-preview.js";
import { readTablePreview } from "../table-preview.js";
import { gitDiscardNotice } from "../workspace-git-commit.js";
import { resolveChatFileAcrossRoots } from "../../chat/chat-files.js";

/** The caller's last `revision` of the git changes list, when it sent one. */
function gitChangesRevision(params: unknown): string | undefined {
  const { ifRevisionNot } = (params ?? {}) as { ifRevisionNot?: unknown };
  return typeof ifRevisionNot === "string" ? ifRevisionNot : undefined;
}

/** The chat whose working copy a git action is about, when it named one. */
function gitChatOf(params: unknown): string | undefined {
  const { sessionId } = (params ?? {}) as { sessionId?: unknown };
  return typeof sessionId === "string" && sessionId.trim() ? sessionId.trim() : undefined;
}

const GIT_UNAVAILABLE = { success: false, error: "Workspace git inspector not available" };
const PATH_REQUIRED = { success: false, error: "path is required" };

/** What finding the file a preview names takes. */
type PreviewFolders =
  "getPreviewRoots" | "getWorkingCopyRoot" | "resolveChatProjectRoots" | "workspaceRoot";

/** The user's terminal belongs to the project and opens in the folder the chat works in. */
export function startShellTask(
  deps: Pick<IpcServerDeps, "getWorkingCopyRoot" | "workspaceRoot">,
  params: unknown
) {
  const { cols, rows } = params as { cols?: number; rows?: number };
  const cwd = deps.getWorkingCopyRoot?.();
  return startInspectorShellTask(deps.workspaceRoot, {
    ...(cwd ? { cwd } : {}),
    ...(typeof cols === "number" ? { cols } : {}),
    ...(typeof rows === "number" ? { rows } : {})
  });
}

export async function readShellTask(
  deps: Pick<IpcServerDeps, "shellTaskRoots" | "workspaceRoot">,
  params: unknown,
  signal?: AbortSignal
) {
  const { taskId, offset, waitMs } = params as {
    taskId?: string;
    offset?: number;
    waitMs?: number;
  };
  return await readInspectorShellTask(
    shellTaskRoots(deps),
    taskId ?? "",
    typeof offset === "number" ? offset : 0,
    {
      ...(typeof waitMs === "number" ? { waitMs } : {}),
      ...(signal ? { signal } : {})
    }
  );
}

export function listShellTasks(
  deps: Pick<IpcServerDeps, "shellTaskRoots" | "workspaceRoot">,
  params: unknown
) {
  const { origin } = params as { origin?: "exec" | "start" | "inspector" };
  return listInspectorShellTasks(shellTaskRoots(deps), origin ? { origin } : undefined);
}

export function writeShellTask(
  deps: Pick<IpcServerDeps, "shellTaskRoots" | "workspaceRoot">,
  params: unknown
) {
  const { taskId, input } = params as { taskId?: string; input?: string };
  return writeInspectorShellTask(shellTaskRoots(deps), taskId ?? "", input ?? "");
}

export function killShellTask(
  deps: Pick<IpcServerDeps, "shellTaskRoots" | "workspaceRoot">,
  params: unknown
) {
  const { taskId } = params as { taskId?: string };
  return killInspectorShellTask(shellTaskRoots(deps), taskId ?? "");
}

export function resizeShellTask(
  deps: Pick<IpcServerDeps, "shellTaskRoots" | "workspaceRoot">,
  params: unknown
) {
  const { taskId, cols, rows } = params as { taskId?: string; cols?: number; rows?: number };
  if (typeof cols !== "number" || typeof rows !== "number") {
    return { success: false, error: "cols and rows are required" };
  }
  return resizeInspectorShellTask(shellTaskRoots(deps), taskId ?? "", cols, rows);
}

export async function loadGitChanges(
  deps: Pick<IpcServerDeps, "loadWorkspaceGitChanges">,
  params: unknown
) {
  return deps.loadWorkspaceGitChanges
    ? await deps.loadWorkspaceGitChanges(gitChangesRevision(params), gitChatOf(params))
    : GIT_UNAVAILABLE;
}

type DiscardNoteDeps = Pick<
  IpcServerDeps,
  "agentController" | "checkpointManager" | "getWorkingCopyRoot" | "store" | "workspaceRoot"
>;

/**
 * The chat's change list keeps the discard, also once something else writes the file, and the
 * conversation learns whose decision it was: to the model the edit would just be gone. A running
 * turn reads the files itself; a notice would land between its tool calls.
 */
function noteDiscarded(deps: DiscardNoteDeps, filePath: string, what: "file" | "part"): void {
  const root = deps.getWorkingCopyRoot?.() ?? deps.workspaceRoot;
  deps.checkpointManager?.noteDiscarded(path.resolve(root, filePath));
  if (deps.store.getState().generating) return;
  deps.agentController.warmSideCallLane().noteHistoryFact(gitDiscardNotice(filePath, what));
}

export async function discardGitFile(
  deps: DiscardNoteDeps & Pick<IpcServerDeps, "discardWorkspaceGitFile">,
  params: unknown
) {
  const { path: filePath, isUntracked } = params as { path?: string; isUntracked?: boolean };
  if (!filePath?.trim()) return PATH_REQUIRED;
  if (!deps.discardWorkspaceGitFile) return GIT_UNAVAILABLE;
  const target = filePath.trim();
  const result = await deps.discardWorkspaceGitFile(
    target,
    isUntracked === true,
    gitChatOf(params)
  );
  if (result.success) noteDiscarded(deps, target, "file");
  return result;
}

export async function discardGitHunk(
  deps: DiscardNoteDeps & Pick<IpcServerDeps, "discardWorkspaceGitHunk">,
  params: unknown
) {
  const { path: filePath, patchBody } = params as { path?: string; patchBody?: string };
  if (!filePath?.trim() || !patchBody?.trim()) {
    return { success: false, error: "path and patchBody are required" };
  }
  if (!deps.discardWorkspaceGitHunk) return GIT_UNAVAILABLE;
  const target = filePath.trim();
  const result = await deps.discardWorkspaceGitHunk(target, patchBody, gitChatOf(params));
  if (result.success) noteDiscarded(deps, target, "part");
  return result;
}

export async function documentPreview(deps: Pick<IpcServerDeps, PreviewFolders>, params: unknown) {
  const {
    path: filePath,
    sessionId,
    images
  } = params as { path?: string; sessionId?: string; images?: number[] };
  if (!filePath?.trim()) return PATH_REQUIRED;
  return await renderDocumentPreview(
    deps.workspaceRoot,
    chatPreviewPath(deps, filePath.trim(), sessionId),
    deps.getPreviewRoots?.(sessionId) ?? [],
    images
  );
}

type PreviewReader<T> = (root: string, path: string, roots: readonly string[]) => Promise<T>;

/** Reads the file an action names, wherever the chat may look. */
function previewWith<T>(read: PreviewReader<T>) {
  return async (deps: Pick<IpcServerDeps, PreviewFolders>, params: unknown) => {
    const { path: filePath, sessionId } = params as { path?: string; sessionId?: string };
    if (!filePath?.trim()) return PATH_REQUIRED;
    return await read(
      deps.workspaceRoot,
      chatPreviewPath(deps, filePath.trim(), sessionId),
      deps.getPreviewRoots?.(sessionId) ?? []
    );
  };
}

export const tablePreview = previewWith(readTablePreview);
export const notebookPreview = previewWith(readNotebookPreview);

export async function changePreview(
  deps: Pick<IpcServerDeps, "checkpointManager" | PreviewFolders>,
  params: unknown
) {
  const {
    path: filePath,
    sessionId,
    runId
  } = params as {
    path?: string;
    sessionId?: string;
    runId?: string;
  };
  if (!filePath?.trim()) return PATH_REQUIRED;
  const side = [
    deps.workspaceRoot,
    chatPreviewPath(deps, filePath.trim(), sessionId),
    deps.getPreviewRoots?.(sessionId) ?? [],
    deps.checkpointManager ?? undefined
  ] as const;
  return await (runId ? runFileChangePreview(...side, runId) : fileChangePreview(...side));
}

export async function mediaTranscript(deps: Pick<IpcServerDeps, PreviewFolders>, params: unknown) {
  const { path: filePath, sessionId } = params as { path?: string; sessionId?: string };
  if (!filePath?.trim()) return PATH_REQUIRED;
  return await readMediaTranscript(
    deps.workspaceRoot,
    chatPreviewPath(deps, filePath.trim(), sessionId),
    deps.getPreviewRoots?.(sessionId) ?? []
  );
}

export async function writeWorkspaceFileAction(
  deps: Pick<
    IpcServerDeps,
    "checkpointManager" | "getWorkingCopyRoot" | "getWorkingFolder" | "store" | "workspaceRoot"
  >,
  params: unknown
): Promise<WorkspaceUserWriteResult> {
  const {
    path: filePath,
    content,
    expectedModifiedAtMs,
    expectedContent,
    force,
    root
  } = params as {
    path?: string;
    content?: string;
    expectedModifiedAtMs?: number;
    expectedContent?: string;
    force?: boolean;
    root?: WorkspaceFileRoot;
  };
  if (!filePath?.trim() || typeof content !== "string") {
    return { success: false, error: "path and content are required" };
  }
  const target = resolveExplorerRoot(deps, root);
  if ("error" in target) return { success: false, error: target.error };
  if (!target.writable) return { success: false, error: "The folder is read-only." };
  return writeWorkspaceFileForUser({
    workspaceRoot: target.root,
    relativePath: filePath.trim(),
    content,
    ...(typeof expectedModifiedAtMs === "number" ? { expectedModifiedAtMs } : {}),
    ...(typeof expectedContent === "string" ? { expectedContent } : {}),
    ...(force === true ? { force: true } : {}),
    ...(deps.checkpointManager
      ? {
          userChange: deps.checkpointManager.userChange(
            {
              label: "Save in the editor",
              change: "edit",
              // Saves between two runs share one, so they take one retention slot.
              coalesceKey: "editor",
              duringRun: deps.store.getState().generating
            },
            target.extra ? { writeRoots: [target.root] } : {}
          )
        }
      : {})
  });
}

/**
 * A relative preview path is a chat file ref (`artifacts/x.docx`, `library/…`) of the session's
 * folder in Chat mode, and a file of the folder the chat works in otherwise, which a worktree chat
 * does not share with the project.
 */
function chatPreviewPath(
  deps: Pick<IpcServerDeps, "getWorkingCopyRoot" | "resolveChatProjectRoots">,
  requested: string,
  sessionId: string | undefined
): string {
  if (path.isAbsolute(requested)) return requested;
  const roots = sessionId ? (deps.resolveChatProjectRoots?.(sessionId) ?? []) : [];
  if (!sessionId || roots.length === 0) {
    return path.join(deps.getWorkingCopyRoot?.() ?? "", requested);
  }
  try {
    return resolveChatFileAcrossRoots(roots, sessionId, requested).abs;
  } catch {
    return requested;
  }
}
