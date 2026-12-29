// ── Session persistence (per scope) ───────────────────────────────────────
// The runtime's session persistence for this GUI server's chats: each function
// hands over the parts of the context that persistence reads.
import {
  applyChatWorkingFolder as applyWorkingFolder,
  hydrateContextEpochFromSession,
  loadSessionMigrating as loadMigrating,
  resolveWorkingFolder as resolveFolder,
  restoreWorkingFolderFromSession as restoreFolder,
  saveSessionScope as saveScope,
  type SessionPersistHost
} from "@mokun/runtime";

import { grantedFoldersChanged } from "./granted-folders.js";
import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import type { SessionScope } from "./session-scope.js";

/** The context as persistence reads it, taken at the call: settings and the IPC server are replaced over time. */
function persistHost(ctx: GuiRuntimeContext): SessionPersistHost {
  return {
    settings: ctx.settings,
    workspaceRoot: ctx.workspaceRoot,
    pendingWorktreeBySession: ctx.pendingWorktreeBySession,
    unsavedSessions: ctx.unsavedSessions,
    ipcServer: ctx.ipcServer,
    headlessRun: ctx.headlessRun,
    foldersChanged: () => grantedFoldersChanged(ctx)
  };
}

export { hydrateContextEpochFromSession };

export function loadSessionMigrating(
  ctx: Pick<GuiRuntimeContext, "settings" | "workspaceRoot">,
  id: string
): ReturnType<typeof loadMigrating> {
  return loadMigrating(ctx, id);
}

export function saveSessionScope(
  ctx: GuiRuntimeContext,
  scope: SessionScope,
  options: { emptied?: boolean } = {}
): void {
  saveScope(persistHost(ctx), scope, options);
}

export function resolveWorkingFolder(
  ctx: GuiRuntimeContext,
  sessionId: string,
  session: { workingFolder?: string; grants?: unknown } | null | undefined
): string | null {
  return resolveFolder(persistHost(ctx), sessionId, session);
}

export function restoreWorkingFolderFromSession(
  ctx: GuiRuntimeContext,
  scope: Pick<SessionScope, "sessionId" | "workingFolder">,
  session: { workingFolder?: string; grants?: unknown } | null | undefined
): void {
  restoreFolder(persistHost(ctx), scope, session);
}

export function applyChatWorkingFolder(
  ctx: GuiRuntimeContext,
  scope: SessionScope,
  folder: string | null
): void {
  applyWorkingFolder(persistHost(ctx), scope, folder);
}
