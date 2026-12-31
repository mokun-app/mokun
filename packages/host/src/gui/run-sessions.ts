// The session operations agent runs ask of the GUI server (`RunSessions`).
import {
  noteSuppressedError,
  renameSession,
  runAgentScript,
  setSessionOrigin,
  type RunSessions
} from "@mokun/runtime";

import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import { openBackgroundSession } from "./ipc-session-deps.js";
import { saveSessionScope } from "./session-persist.js";
import type { SessionScope } from "./session-scope.js";
import { discardBoundSessionWorktree } from "./session-worktree-wiring.js";

export function runSessionsOf(ctx: GuiRuntimeContext): RunSessions<SessionScope> {
  return {
    open: (sessionId) => openBackgroundSession(ctx, sessionId),
    save: (scope) => saveSessionScope(ctx, scope),
    setOrigin: (id, origin) => setSessionOrigin(id, origin),
    rename: (id, title) => renameSession(id, title),
    runScript: (input) => runAgentScript(input),
    provisionWorktree: async (sessionId, branchName, start) => {
      const made = await ctx.provisionSessionWorktree(sessionId, { branchName, start });
      if ("error" in made) throw new Error(made.error);
      return made.worktreePath;
    },
    releaseWorktree: async (sessionId) => {
      // Uncommitted work keeps the checkout: the refusal is the answer.
      const outcome = await discardBoundSessionWorktree(ctx, { sessionId });
      if (!outcome.success) {
        noteSuppressedError("run-sessions.releaseWorktree", outcome.code, "best-effort");
      }
    }
  };
}
