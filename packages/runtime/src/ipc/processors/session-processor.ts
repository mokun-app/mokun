import { setSessionApprovalMode } from "../../agent/session/session-approval-mode.js";
import { orderSessionList } from "../../agent/session/session-list-filing.js";
import { DEFAULT_APPROVAL_MODE } from "../../permissions/approval-mode.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";
import { IpcRequestError } from "../ipc-request-error.js";
import { IPC_SESSION_METHODS, type IpcActionResult, type IpcMethod } from "../protocol.js";
import {
  handleAttachChatProjectDocument,
  handleAttachChatProjectReadOnlyPath,
  handleRemoveChatProjectReadOnlyPath,
  handleSetChatProjectWorkingFolder,
  handleAddChatProjectLibraryFile,
  handleAttachDesignFolderReadOnlyPath,
  handleCreateDesignFolder,
  handleDeleteDesignFolder,
  handleMoveDesignToFolder,
  handleUpdateDesignFolder,
  handleCreateChatProject,
  handleCreateDesignSystemSetupProject,
  handleDeleteProject,
  handleHandOffDesignToChatProject,
  handleGetChatProject,
  handleListProjects,
  handleReorderChatProjects,
  handleMarkChatProjectViewed,
  handleOpenChatProject,
  handleOpenInDesign,
  handleOpenRepoInDesign,
  handleRebuildChatProjectIndex,
  handleRemoveChatProjectDocument,
  handleUpdateChatProject
} from "./session-project-handlers.js";
import { keepingRestoredGrants } from "./restored-grant-actions.js";
import type { SessionHandler, SessionProcessorContext } from "./session-processor-types.js";
import {
  handleExportSession,
  handleFetchMessageDetails,
  handleFetchOlderMessages,
  handleFetchTurnDetails,
  handleLoadSession,
  handlePeekSession
} from "./session-transcript-handlers.js";

export type { SessionProcessorContext } from "./session-processor-types.js";

function handleListSessions({ deps }: SessionProcessorContext, params: unknown): unknown {
  // The one sidebar order for every client (pinned, recent, archived).
  const rows = deps.listSessions?.(params ?? undefined);
  return { sessions: rows ? orderSessionList(rows) : [] };
}

async function handleListCodeProjects({ deps }: SessionProcessorContext): Promise<unknown> {
  return deps.listCodeProjects ? await deps.listCodeProjects() : { enabled: false, projects: [] };
}

async function handleWakeCodeProject(
  { deps }: SessionProcessorContext,
  params: unknown
): Promise<unknown> {
  const { projectId } = params as { projectId: string };
  return deps.wakeCodeProject ? await deps.wakeCodeProject(projectId) : { status: "unknown" };
}

/** A chat project id names its folder server-side; a client never supplies that path with it. */
function resolveChatProjectTarget(
  deps: SessionProcessorContext["deps"],
  input: {
    chatProjectId: string | undefined;
    workspaceRoot: string | undefined;
    incognito: boolean | undefined;
  }
): string | undefined {
  if (typeof input.chatProjectId !== "string" || !input.chatProjectId) return input.workspaceRoot;
  if (input.workspaceRoot) {
    throw new IpcRequestError(400, "chatProjectId and workspaceRoot cannot be combined");
  }
  if (input.incognito === true) {
    throw new IpcRequestError(400, "An incognito chat cannot live in a chat project");
  }
  const root = deps.resolveChatProjectRootById?.(input.chatProjectId) ?? null;
  if (!root) throw new IpcRequestError(404, "Unknown chat project");
  return root;
}

async function handleCreateSession(
  context: SessionProcessorContext,
  params: unknown
): Promise<unknown> {
  const { deps } = context;
  if (!deps.createSession) throw new Error("createSession not available");
  const {
    workspaceRoot: requestedRoot,
    chatProjectId,
    useWorktree,
    branchName,
    background,
    incognito,
    projectId
  } = (params ?? {}) as {
    workspaceRoot?: string;
    chatProjectId?: string;
    useWorktree?: boolean;
    branchName?: string;
    background?: boolean;
    incognito?: boolean;
    projectId?: string;
  };
  if (typeof projectId === "string") {
    // The runtime names the repo behind its own project id; no other option rides along.
    const created = deps.createSession({ projectId });
    context.broadcastSessionListUpdated();
    return created;
  }
  const workspaceRoot = resolveChatProjectTarget(deps, {
    chatProjectId,
    workspaceRoot: requestedRoot,
    incognito
  });
  const createOpts =
    typeof workspaceRoot === "string" && workspaceRoot
      ? {
          workspaceRoot,
          ...(useWorktree === true ? { useWorktree: true as const } : {}),
          ...(typeof branchName === "string" && branchName ? { branchName } : {})
        }
      : useWorktree === true || (typeof branchName === "string" && branchName)
        ? {
            ...(useWorktree === true ? { useWorktree: true as const } : {}),
            ...(typeof branchName === "string" && branchName ? { branchName } : {})
          }
        : undefined;
  const result = deps.createSession(
    background === true || incognito === true
      ? {
          ...createOpts,
          ...(background === true ? { background: true } : {}),
          ...(incognito === true ? { incognito: true } : {})
        }
      : createOpts
  );
  let finalResult = result;
  if (useWorktree && deps.provisionSessionWorktree) {
    const wt = await deps.provisionSessionWorktree(result.sessionId, {
      ...(branchName ? { branchName } : {}),
      ...(workspaceRoot ? { repoRoot: workspaceRoot } : {})
    });
    if ("error" in wt) {
      finalResult = { ...result, worktreeError: wt.error };
    } else {
      finalResult = {
        ...result,
        worktreePath: wt.worktreePath,
        gitBranch: wt.gitBranch
      };
    }
  }
  context.broadcastSessionListUpdated();
  return finalResult;
}

async function handleDiscardSessionWorktree(
  context: SessionProcessorContext,
  params: unknown
): Promise<unknown> {
  const { deps } = context;
  if (!deps.discardSessionWorktree) throw new Error("discardSessionWorktree not available");
  const { sessionId, deleteBranch, forceDirty, forceUnmerged } = params as {
    sessionId: string;
    deleteBranch?: boolean;
    forceDirty?: boolean;
    forceUnmerged?: boolean;
  };
  const result = await deps.discardSessionWorktree({
    sessionId,
    ...(deleteBranch === true ? { deleteBranch: true } : {}),
    ...(forceDirty === true ? { forceDirty: true } : {}),
    ...(forceUnmerged === true ? { forceUnmerged: true } : {})
  });
  // A failed unbind still removed the checkout: the list row and the focused chat's facts changed.
  if (result.success || result.code === "unbind_failed") {
    context.broadcastSessionListUpdated();
    context.broadcastState?.();
  }
  return result;
}

function handleMoveSessionToProject(context: SessionProcessorContext, params: unknown): unknown {
  const { deps } = context;
  if (!deps.moveSessionToProject) throw new Error("moveSessionToProject not available");
  const { sessionId, projectId, copyMemories } = params as {
    sessionId: string;
    projectId: string;
    copyMemories?: boolean;
  };
  const result = deps.moveSessionToProject({
    sessionId,
    projectId,
    ...(copyMemories === true ? { copyMemories: true } : {})
  });
  // The chat's row changed project, and the focused chat's workspace facts with it.
  if (result.success) {
    context.broadcastSessionListUpdated();
    context.broadcastState?.();
  }
  return result;
}

function handleSwitchSession({ deps }: SessionProcessorContext, params: unknown): unknown {
  const { id } = params as { id: string };
  if (!deps.switchSession) throw new Error("switchSession not available");
  deps.switchSession(id);
  return { success: true };
}

function handleRenameSession(context: SessionProcessorContext, params: unknown): unknown {
  const { deps } = context;
  const { id, title } = params as { id: string; title: string };
  if (!deps.renameSession) throw new Error("renameSession not available");
  // `reason` is a stable code the client words in its own language.
  if (typeof title !== "string" || title.trim() === "") {
    return { success: false, reason: "empty_title" };
  }
  const success = deps.renameSession(id, title) !== false;
  if (!success) return { success, reason: "no_saved_chat" };
  context.broadcastSessionListUpdated();
  return { success };
}

function handleFileSession(
  context: SessionProcessorContext,
  params: unknown,
  method: string
): unknown {
  const { deps } = context;
  const p = params as { id: string; archived?: boolean; pinned?: boolean };
  if (!deps.fileSession) throw new Error(`${method} not available`);
  // Filing only: a running chat keeps running (archive is not cancel).
  const success = deps.fileSession(
    p.id,
    method === "setSessionArchived"
      ? { archived: p.archived === true }
      : { pinned: p.pinned === true }
  );
  if (success) context.broadcastSessionListUpdated();
  return { success };
}

async function handleDeleteSession(
  context: SessionProcessorContext,
  params: unknown
): Promise<unknown> {
  const { deps } = context;
  const { id } = params as { id: string };
  if (!deps.deleteSession) throw new Error("deleteSession not available");
  const outcome = await deps.deleteSession(id);
  if (!outcome.ok) {
    return { success: false, error: outcome.error?.message ?? "Session cleanup incomplete" };
  }
  context.broadcastSessionListUpdated();
  return { success: true };
}

function handleSetChatWorkingFolder(context: SessionProcessorContext, params: unknown): unknown {
  const { deps } = context;
  if (!deps.setChatWorkingFolder) {
    throw new Error("setChatWorkingFolder not available");
  }
  const { path } = (params ?? {}) as { path?: string | null };
  const result = deps.setChatWorkingFolder(path ?? null);
  // Without a folder the chat writes only its own deliverables and clients hide the
  // approval-mode chip, so the mode returns to the default instead of acting unseen.
  if (result.success && !deps.getWorkingFolder?.() && deps.store) {
    setSessionApprovalMode(deps.store, DEFAULT_APPROVAL_MODE);
  }
  context.broadcastState?.();
  return result;
}

function handleSetFolderIndexPaused(context: SessionProcessorContext, params: unknown): unknown {
  const { deps } = context;
  if (!deps.setFolderIndexPaused) {
    throw new Error("setFolderIndexPaused not available");
  }
  const { paused } = (params ?? {}) as { paused?: boolean };
  const result = deps.setFolderIndexPaused(paused === true);
  context.broadcastState?.();
  return result;
}

async function handleGetFolderIndexPlan(
  { deps }: SessionProcessorContext,
  params: unknown
): Promise<unknown> {
  if (!deps.getFolderIndexPlan) throw new Error("getFolderIndexPlan not available");
  const { path } = (params ?? {}) as { path?: string };
  if (typeof path !== "string" || path.trim() === "") return { error: "path is required" };
  try {
    return await deps.getFolderIndexPlan(path);
  } catch (error) {
    return { error: unknownErrorMessage(error) };
  }
}

async function handleGetFolderTranscriptionPlan({
  deps
}: SessionProcessorContext): Promise<unknown> {
  const plan = (await deps.getFolderTranscriptionPlan?.()) ?? null;
  return { success: true, plan };
}

async function handleSetFolderTranscription(
  context: SessionProcessorContext,
  params: unknown
): Promise<unknown> {
  const { deps } = context;
  if (!deps.setFolderTranscription) {
    throw new Error("setFolderTranscription not available");
  }
  const { enabled } = (params ?? {}) as { enabled?: boolean };
  const result = await deps.setFolderTranscription(enabled === true);
  context.broadcastState?.();
  return result;
}

function handlePatchSessionPins(context: SessionProcessorContext, params: unknown): unknown {
  const { deps } = context;
  if (!deps.patchSessionPins) {
    throw new Error("patchSessionPins not available");
  }
  const { chatMcpServers } = (params ?? {}) as { chatMcpServers?: string[] };
  const pins = deps.patchSessionPins({
    ...(Array.isArray(chatMcpServers) ? { chatMcpServers } : {})
  });
  context.broadcastState?.();
  return { success: true, chatMcpServers: pins.chatMcpServers };
}

function handleForkSession(context: SessionProcessorContext, params: unknown): unknown {
  const { deps } = context;
  if (!deps.forkSession) throw new Error("forkSession not available");
  const { userMessageId, sessionId } = (params ?? {}) as {
    userMessageId?: string;
    sessionId?: string;
  };
  if (typeof userMessageId !== "string" || !userMessageId.trim()) {
    throw new Error("userMessageId is required");
  }
  const result = deps.forkSession({
    userMessageId: userMessageId.trim(),
    ...(typeof sessionId === "string" && sessionId.trim() ? { sessionId: sessionId.trim() } : {})
  });
  context.broadcastSessionListUpdated();
  context.broadcastState?.();
  return { success: true, sessionId: result.sessionId };
}

const SESSION_HANDLERS: ReadonlyMap<string, SessionHandler> = new Map<string, SessionHandler>([
  ["listSessions", handleListSessions],
  ["listProjects", handleListProjects],
  ["listCodeProjects", handleListCodeProjects],
  ["wakeCodeProject", handleWakeCodeProject],
  ["rebuildChatProjectIndex", handleRebuildChatProjectIndex],
  ["attachChatProjectDocument", handleAttachChatProjectDocument],
  ["removeChatProjectDocument", handleRemoveChatProjectDocument],
  ["attachChatProjectReadOnlyPath", handleAttachChatProjectReadOnlyPath],
  ["removeChatProjectReadOnlyPath", handleRemoveChatProjectReadOnlyPath],
  ["setChatProjectWorkingFolder", handleSetChatProjectWorkingFolder],
  ["addChatProjectLibraryFile", handleAddChatProjectLibraryFile],
  ["createDesignFolder", handleCreateDesignFolder],
  ["updateDesignFolder", handleUpdateDesignFolder],
  ["deleteDesignFolder", handleDeleteDesignFolder],
  ["moveDesignToFolder", handleMoveDesignToFolder],
  ["handOffDesignToChatProject", handleHandOffDesignToChatProject],
  ["openInDesign", handleOpenInDesign],
  ["openRepoInDesign", handleOpenRepoInDesign],
  ["attachDesignFolderReadOnlyPath", handleAttachDesignFolderReadOnlyPath],
  ["createSession", handleCreateSession],
  ["discardSessionWorktree", handleDiscardSessionWorktree],
  ["moveSessionToProject", handleMoveSessionToProject],
  ["switchSession", handleSwitchSession],
  ["renameSession", handleRenameSession],
  ["setSessionArchived", handleFileSession],
  ["setSessionPinned", handleFileSession],
  ["deleteSession", handleDeleteSession],
  ["deleteProject", handleDeleteProject],
  ["createChatProject", handleCreateChatProject],
  ["updateChatProject", handleUpdateChatProject],
  ["openChatProject", handleOpenChatProject],
  ["createDesignSystemSetupProject", handleCreateDesignSystemSetupProject],
  ["markChatProjectViewed", handleMarkChatProjectViewed],
  ["reorderChatProjects", handleReorderChatProjects],
  ["getChatProject", handleGetChatProject],
  ["peekSession", handlePeekSession],
  ["fetchTurnDetails", handleFetchTurnDetails],
  ["fetchMessageDetails", handleFetchMessageDetails],
  ["fetchOlderMessages", handleFetchOlderMessages],
  ["loadSession", handleLoadSession],
  ["setChatWorkingFolder", handleSetChatWorkingFolder],
  ["setFolderIndexPaused", handleSetFolderIndexPaused],
  ["getFolderIndexPlan", handleGetFolderIndexPlan],
  ["getFolderTranscriptionPlan", handleGetFolderTranscriptionPlan],
  ["setFolderTranscription", handleSetFolderTranscription],
  ["patchSessionPins", handlePatchSessionPins],
  ["exportSession", handleExportSession],
  ["forkSession", handleForkSession]
]);

export async function handleSessionAction(
  context: SessionProcessorContext,
  method: string,
  params: unknown
): Promise<IpcActionResult> {
  if (!IPC_SESSION_METHODS.has(method as IpcMethod)) return { handled: false };
  const handler = SESSION_HANDLERS.get(method);
  if (!handler) return { handled: false };
  const run = () => handler(context, params, method);
  return { handled: true, result: await keepingRestoredGrants(context.deps, method, params, run) };
}
