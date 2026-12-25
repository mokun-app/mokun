// ── Incognito chats (host wiring) ─────────────────────────────────────────
// What an incognito chat is and what it leaves behind is runtime policy
// (`agent/session/incognito-sessions.ts`). This module binds it to the scopes: the
// marker when the chat goes live, the purge when it is disposed (leaving it,
// deleting it, quitting), and the boot sweep after a crash. Persistence
// skips (`saveSessionScope`, idle memory passes, peer sync) read
// `scope.incognito` at their own owner.
import {
  getSessionsDir,
  purgeIncognitoSession,
  registerIncognitoSession,
  sweepOrphanedIncognitoSessions
} from "@mokun/runtime";
import path from "node:path";

import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import type { SessionScope } from "./session-scope.js";
import { chatProjectRootFor } from "./session-worktree-wiring.js";

/** A cancelled run settles asynchronously; its last trace / tool writes must not outlive the purge. */
const SETTLE_PURGE_TIMEOUT_MS = 15_000;
/** After the run reports idle, its submit still unwinds (trace + usage flush). */
const SETTLE_PURGE_GRACE_MS = 1_000;

function sessionsDirsOf(ctx: Pick<GuiRuntimeContext, "sessionsDir">): string[] {
  return [...new Set([ctx.sessionsDir, getSessionsDir()].filter(Boolean))];
}

function crashMarkerPathFor(sessionId: string): string {
  return path.join(getSessionsDir(), `.crash-marker-${sessionId}`);
}

/** Mark a new incognito chat live before it can write anything. */
export function registerIncognitoScope(
  ctx: GuiRuntimeContext,
  scope: Pick<SessionScope, "sessionId" | "workspaceOverride">
): void {
  registerIncognitoSession(ctx.configDir, {
    sessionId: scope.sessionId,
    projectRoot: chatProjectRootFor(ctx, scope)
  });
}

/**
 * The incognito chat ended (its scope is being disposed). Purge now; when a
 * run was still going (cancelled by the disposal), purge again once it
 * settled — the registry marker stays until that second pass.
 */
export function purgeIncognitoScope(
  ctx: GuiRuntimeContext,
  scope: SessionScope,
  options: { runWasLive: boolean }
): void {
  const target = {
    configDir: ctx.configDir,
    sessionId: scope.sessionId,
    projectRoot: chatProjectRootFor(ctx, scope),
    sessionsDirs: sessionsDirsOf(ctx),
    extraFiles: [scope.crashMarkerPath]
  };
  const purge = (keepMarker: boolean) => {
    try {
      purgeIncognitoSession(target, { keepMarker });
    } catch (error) {
      // The marker stays: the next boot sweeps what is left.
      console.error(`[gui-server] incognito purge of ${scope.sessionId} failed:`, error);
    }
  };
  purge(options.runWasLive);
  if (!options.runWasLive) return;
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    unsubscribe();
    clearTimeout(timer);
    if (graceTimer) clearTimeout(graceTimer);
    purge(false);
  };
  let graceTimer: ReturnType<typeof setTimeout> | null = null;
  const settled = () => {
    if (graceTimer) return;
    graceTimer = setTimeout(finish, SETTLE_PURGE_GRACE_MS);
    graceTimer.unref?.();
  };
  const unsubscribe = scope.store.subscribe((state) => {
    if (!state.generating && !state.isLoading) settled();
  });
  // Shutdown may exit first: the marker stays and the next boot sweeps.
  const timer = setTimeout(finish, SETTLE_PURGE_TIMEOUT_MS);
  timer.unref?.();
  const now = scope.store.getState();
  if (!now.generating && !now.isLoading) settled();
}

/** Boot: purge incognito chats a crashed or force-quit process left behind. */
export function sweepOrphanedIncognitoChats(
  ctx: GuiRuntimeContext,
  isProcessAlive: (pid: number) => boolean
): void {
  try {
    const purged = sweepOrphanedIncognitoSessions({
      configDir: ctx.configDir,
      sessionsDirs: sessionsDirsOf(ctx),
      isProcessAlive,
      extraFilesFor: (sessionId) => [crashMarkerPathFor(sessionId)]
    });
    if (purged.length > 0) {
      console.log(`[gui-server] purged ${purged.length} orphaned incognito chat(s)`);
    }
  } catch (error) {
    console.error("[gui-server] incognito sweep failed:", error);
  }
}
