/**
 * GUI wiring for WS-K session ↔ worktree binding and cross-session write scope.
 */

import path from "node:path";
import {
  chatSessionRoot,
  createSessionWorktree,
  discardSessionWorktree,
  loadSession,
  noteSuppressedError,
  registerActiveSessionWriteScope,
  resolveSessionEffectiveWorkspace,
  resolveSessionRepoRoot,
  unbindSessionWorktree,
  unregisterActiveSessionWriteScope,
  type DiscardSessionWorktreeResult,
  type SessionData
} from "@mokun/runtime";
import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import type { SessionScope } from "./session-scope.js";

/** The chat project a session belongs to: its own attribution, else this process's root. */
export function chatProjectRootFor(
  ctx: Pick<GuiRuntimeContext, "workspaceRoot">,
  scope: Pick<SessionScope, "workspaceOverride">
): string {
  return scope.workspaceOverride ?? ctx.workspaceRoot;
}

/**
 * The chat project of any session id: a live chat's attribution, else the
 * project an unsaved chat was created in, else its record's, else this
 * process's root. Every session-id → project read goes through here (uploads,
 * chat files, artifacts), so a chat of project A never resolves into B.
 */
export function chatProjectRootOfSession(
  ctx: Pick<GuiRuntimeContext, "workspaceRoot" | "sessionHost" | "unsavedSessions">,
  sessionId: string
): string {
  const live = ctx.sessionHost.get(sessionId);
  if (live) return chatProjectRootFor(ctx, live);
  const unsaved = ctx.unsavedSessions?.peek(sessionId)?.workspaceOverride;
  if (unsaved) return unsaved;
  try {
    const recordRoot = loadSession(sessionId)?.workspaceRoot;
    if (recordRoot) return recordRoot;
  } catch (error) {
    noteSuppressedError("session-worktree-wiring.chatProjectRootOfSession", error, "probe");
  }
  return ctx.workspaceRoot;
}

type ScopeIdentity = Pick<SessionScope, "sessionId" | "workspaceOverride">;

/**
 * The workspace every tool, the controller and the checkpoints of a session
 * run in: a chat session's own folder (`chats/<sessionId>/`, see
 * `chat-session-layout.ts`), a code session's worktree, else its workspace.
 */
export function getEffectiveWorkspaceRoot(ctx: GuiRuntimeContext, scope: ScopeIdentity): string {
  if (ctx.isChatMode) return chatSessionRoot(chatProjectRootFor(ctx, scope), scope.sessionId);
  const pending = ctx.pendingWorktreeBySession.get(scope.sessionId);
  if (pending) return pending.worktreePath;
  const session = loadSession(scope.sessionId);
  const effective = resolveSessionEffectiveWorkspace(session ?? undefined);
  if (effective) return effective;
  return scope.workspaceOverride ?? ctx.workspaceRoot;
}

export function getSessionRepoRoot(ctx: GuiRuntimeContext, scope: ScopeIdentity): string {
  const pending = ctx.pendingWorktreeBySession.get(scope.sessionId);
  if (pending) return pending.repoRoot;
  const session = loadSession(scope.sessionId);
  return (
    resolveSessionRepoRoot(session ?? undefined) ?? scope.workspaceOverride ?? ctx.workspaceRoot
  );
}

/**
 * Bind a scope to its effective root: checkpoints, controller cwd and the
 * cross-session write scope. The scope's checkpoint manager is re-rooted only
 * when the root moved (a worktree was provisioned for a live chat).
 */
export function applySessionWorktreeBinding(
  ctx: GuiRuntimeContext,
  scope: SessionScope,
  session: SessionData | null | undefined
): void {
  const pending = ctx.pendingWorktreeBySession.get(scope.sessionId);
  const binding =
    pending ??
    (session?.worktreePath && session.gitBranch
      ? {
          repoRoot: resolveSessionRepoRoot(session) ?? ctx.workspaceRoot,
          worktreePath: session.worktreePath
        }
      : null);

  const effectiveRoot = ctx.isChatMode
    ? getEffectiveWorkspaceRoot(ctx, scope)
    : (binding?.worktreePath ??
      resolveSessionEffectiveWorkspace(session ?? undefined) ??
      scope.workspaceOverride ??
      ctx.workspaceRoot);
  const repoRoot =
    binding?.repoRoot ?? resolveSessionRepoRoot(session ?? undefined) ?? effectiveRoot;

  if (path.resolve(effectiveRoot) !== scope.checkpointManager.workspaceRoot) {
    scope.checkpointManager.retarget(effectiveRoot, scope.sessionId);
    scope.codeRepairSession.reset();
  }
  scope.controller.syncWorkspaceRoot(effectiveRoot);

  unregisterActiveSessionWriteScope(scope.sessionId);
  registerActiveSessionWriteScope({ sessionId: scope.sessionId, repoRoot, effectiveRoot });
}

export async function provisionSessionWorktree(
  ctx: GuiRuntimeContext,
  sessionId: string,
  options?: { branchName?: string; repoRoot?: string }
): Promise<{ worktreePath: string; gitBranch: string } | { error: string }> {
  const scope = ctx.sessionHost.get(sessionId);
  const repoRoot = path.resolve(options?.repoRoot ?? scope?.workspaceOverride ?? ctx.workspaceRoot);
  const result = await createSessionWorktree(repoRoot, sessionId, options?.branchName);
  if ("error" in result) return result;

  ctx.pendingWorktreeBySession.set(sessionId, result);

  if (scope) {
    applySessionWorktreeBinding(ctx, scope, {
      id: sessionId,
      messages: [],
      settings: ctx.settings,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      workspaceRoot: repoRoot,
      repoRoot: result.repoRoot,
      worktreePath: result.worktreePath,
      gitBranch: result.gitBranch
    });
  }

  return { worktreePath: result.worktreePath, gitBranch: result.gitBranch };
}

export function persistPendingWorktreeFields(
  ctx: GuiRuntimeContext,
  sessionId: string
): Pick<SessionData, "repoRoot" | "worktreePath" | "gitBranch"> | undefined {
  const pending = ctx.pendingWorktreeBySession.get(sessionId);
  if (!pending) return undefined;
  return {
    repoRoot: pending.repoRoot,
    worktreePath: pending.worktreePath,
    gitBranch: pending.gitBranch
  };
}

type DiscardRefusal = Extract<DiscardSessionWorktreeResult, { success: false }>;

/** The worktree a session is bound to: a pending bind (unsaved chat), else its saved record's. */
function boundWorktreeOf(
  ctx: GuiRuntimeContext,
  sessionId: string
): { repoRoot: string; worktreePath: string; gitBranch: string } | "no_worktree" | "not_found" {
  const pending = ctx.pendingWorktreeBySession.get(sessionId);
  if (pending) return pending;
  const record = loadSession(sessionId);
  if (!record) return ctx.sessionHost.get(sessionId) ? "no_worktree" : "not_found";
  const repoRoot = resolveSessionRepoRoot(record);
  if (!record.worktreePath || !record.gitBranch || !repoRoot) return "no_worktree";
  return { repoRoot, worktreePath: record.worktreePath, gitBranch: record.gitBranch };
}

/**
 * Remove a session's own worktree and unbind it; the chat continues in its
 * project folder. A chat whose folder is gone is already unusable (every tool
 * fails on the missing root), and Mokun has no ended-chat state — so the
 * chat keeps its transcript and runs where the project is.
 */
export async function discardBoundSessionWorktree(
  ctx: GuiRuntimeContext,
  input: {
    sessionId: string;
    deleteBranch?: boolean;
    forceDirty?: boolean;
    forceUnmerged?: boolean;
  }
): Promise<DiscardSessionWorktreeResult> {
  const { sessionId } = input;
  const refuse = (code: DiscardRefusal["code"], error: string): DiscardRefusal => ({
    success: false,
    code,
    error
  });
  const bound = boundWorktreeOf(ctx, sessionId);
  if (bound === "not_found") return refuse("session_not_found", "No such chat.");
  if (bound === "no_worktree") return refuse("no_worktree", "This chat has no worktree.");
  const scope = ctx.sessionHost.get(sessionId);
  const state = scope?.store.getState();
  if (state && (state.generating || state.isLoading)) {
    return refuse("session_running", "Stop the chat's turn before discarding its worktree.");
  }

  const outcome = await discardSessionWorktree({ ...input, ...bound });
  if (!outcome.ok) {
    return {
      success: false,
      code: outcome.code,
      error: outcome.message,
      ...(outcome.dirtyFiles !== undefined ? { dirtyFiles: outcome.dirtyFiles } : {}),
      ...(outcome.unmergedCommits !== undefined
        ? { unmergedCommits: outcome.unmergedCommits }
        : {}),
      ...(outcome.stoppedBackgroundTasks !== undefined
        ? { stoppedBackgroundTasks: outcome.stoppedBackgroundTasks }
        : {})
    };
  }

  ctx.pendingWorktreeBySession.delete(sessionId);
  const saved = loadSession(sessionId);
  // The checkout is gone either way; a retry finds it missing and unbinds again.
  if (saved && !unbindSessionWorktree(sessionId)) {
    return refuse(
      "unbind_failed",
      "The worktree was removed but the chat could not be updated; discard again to finish."
    );
  }
  if (scope) applySessionWorktreeBinding(ctx, scope, loadSession(sessionId));
  return {
    success: true,
    worktreeRemoved: outcome.worktreeRemoved,
    branch: bound.gitBranch,
    branchDeleted: outcome.branchDeleted,
    ...(outcome.branchDeleteError ? { branchDeleteError: outcome.branchDeleteError } : {}),
    stoppedBackgroundTasks: outcome.stoppedBackgroundTasks
  };
}
