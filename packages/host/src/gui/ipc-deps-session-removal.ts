import path from "node:path";
import { deleteChatProjectData, type IpcServerDeps } from "@mokun/runtime";
import { hostFocusCell, type FocusCell } from "./focus-cell.js";
import { refocusAfterRemoval } from "./session-lifecycle.js";
import { projectOf, projectRootOf } from "@mokun/runtime";
import {
  deletedChatProjectIds,
  isOrphanProjectRoot,
  projectFolderIdOfRoot,
  readChatProjectIndex,
  removeChatProjectFromIndex
} from "@mokun/runtime";
import { hashWorkspace } from "@mokun/runtime";
import { deleteStoredChat, purgeOrphanProjectChats } from "./orphan-project-chats.js";
import type { GuiRuntimeContext } from "./gui-runtime-context.js";

type DeleteProjectParams = Parameters<NonNullable<IpcServerDeps["deleteProject"]>>[0];

/** The window, and a local view that asked while showing `id`: both move off it first. */
function chatsShowing(ctx: GuiRuntimeContext, id: string, view: FocusCell) {
  const window = hostFocusCell(ctx);
  const onWindow = id === window.sessionId();
  const onView =
    view.ownsFocus && view.audience === "host" && view.hasFocus() && view.sessionId() === id;
  return { window: onWindow ? window : null, view: onView ? view : null };
}

async function deleteSessionData(ctx: GuiRuntimeContext, id: string, view: FocusCell) {
  const showing = chatsShowing(ctx, id, view);
  // Never without a shown chat (every IPC read and broadcast needs one):
  // move first (never cancels). The chat's run is cancelled only once
  // every refusal check passed — a refused delete keeps it running and its
  // unsaved messages — and it is never saved back over the delete.
  if (showing.window) refocusAfterRemoval(ctx, id);
  if (showing.view) {
    refocusAfterRemoval(ctx, id, projectOf(ctx, showing.view.focused()).root, showing.view);
  }
  const outcome = await deleteStoredChat(ctx, id);
  // Nothing was deleted: show it again.
  if (!outcome.ok) {
    showing.window?.switchTo(id);
    showing.view?.switchTo(id);
  }
  return outcome;
}

/**
 * Live chats of a project that went away which the data cleanup did not name
 * (an unsaved chat has no record): left live they keep serving the deleted
 * folder and would write it back. A focused one hands focus to the runtime's
 * own project first, like a deleted focused chat. Returns the focused id lost.
 */
function retireProjectChats(ctx: GuiRuntimeContext, ids: readonly string[]): string | null {
  let focusLost: string | null = null;
  const window = hostFocusCell(ctx);
  for (const id of ids) {
    if (!ctx.sessionHost.get(id)) continue;
    if (id === window.sessionId()) {
      focusLost = id;
      window.createSession(true, ctx.workspaceRoot);
    }
    ctx.unsavedSessions.forget(id);
    ctx.disposeSession(id);
  }
  return focusLost;
}

async function deleteProjectData(ctx: GuiRuntimeContext, params: DeleteProjectParams) {
  const root = path.resolve(params.workspaceRoot);
  const folderId = projectFolderIdOfRoot(ctx.configDir, root);
  if (
    folderId !== null &&
    (params.projectId === undefined || params.projectId === folderId) &&
    deletedChatProjectIds(ctx.configDir).has(folderId) &&
    isOrphanProjectRoot(ctx.configDir, root)
  ) {
    return { deletedSessionIds: await purgeOrphanProjectChats(ctx, root) };
  }
  // Any chat of the project mid-run (this runtime serves several projects).
  const projectRunning = ctx.sessionHost.liveScopes().some((scope) => {
    const state = scope.store.getState();
    return (state.generating || state.isLoading) && projectRootOf(ctx, scope) === root;
  });
  if (
    projectRunning ||
    (ctx.sessionHost.anyGenerating() && hashWorkspace(params.workspaceRoot) === ctx.workspaceHash)
  ) {
    throw new Error("Stop the active turn before deleting its project");
  }
  const projectId =
    params.projectId ??
    readChatProjectIndex(ctx.configDir).projects.find((p) => path.resolve(p.rootPath) === root)
      ?.id ??
    "";
  const chatIds = ctx.sessionHost
    .liveScopes()
    .filter((scope) => projectRootOf(ctx, scope) === root)
    .map((scope) => scope.sessionId);
  let focusLost: string | null = null;
  try {
    return await deleteProjectAndIndexEntry();
  } finally {
    // After the data is gone (or the deletion failed half-way): the most
    // recent surviving chat of the runtime's own project, not the placeholder.
    if (focusLost) refocusAfterRemoval(ctx, focusLost, ctx.workspaceRoot);
    ctx.projects.forget(root);
  }
  async function deleteProjectAndIndexEntry() {
    const result = await deleteChatProjectData({
      ...params,
      configDir: ctx.configDir,
      workspaceHash: hashWorkspace(params.workspaceRoot),
      memoryService: ctx.memoryService,
      onSessionDeleted: (id) => {
        ctx.unsavedSessions.forget(id);
        // As for deleteSession: keep a focused chat (a fresh one for now),
        // then drop the deleted chat without saving it back.
        const window = hostFocusCell(ctx);
        if (id === window.sessionId()) {
          focusLost = id;
          // Never into the project going away.
          window.createSession(true, ctx.workspaceRoot);
        }
        ctx.disposeSession(id);
        params.onSessionDeleted?.(id);
      }
    });
    // The index is not touched by the data cleanup; drop the entry and any
    // memory links to it here, for every client.
    removeChatProjectFromIndex(ctx.configDir, projectId);
    focusLost = retireProjectChats(ctx, chatIds) ?? focusLost;
    return result;
  }
}

/** Removal of one chat or a whole chat project, with the focus handover each needs. */
export function sessionRemovalIpcDeps(
  ctx: GuiRuntimeContext,
  cell: FocusCell = hostFocusCell(ctx)
): Required<Pick<IpcServerDeps, "deleteSession" | "deleteProject">> {
  return {
    deleteSession: (id) => {
      // A client deletes only the conversations its view may show.
      cell.assertMayOpen(id);
      return deleteSessionData(ctx, id, cell);
    },
    deleteProject: (params) => deleteProjectData(ctx, params)
  };
}
