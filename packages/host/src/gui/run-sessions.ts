// The session operations agent runs ask of the GUI server (`RunSessions`).
import { renameSession, runAgentScript, setSessionOrigin, type RunSessions } from "@mokun/runtime";

import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import { openBackgroundSession } from "./ipc-session-deps.js";
import { saveSessionScope } from "./session-persist.js";
import type { SessionScope } from "./session-scope.js";

export function runSessionsOf(ctx: GuiRuntimeContext): RunSessions<SessionScope> {
  return {
    open: (sessionId) => openBackgroundSession(ctx, sessionId),
    save: (scope) => saveSessionScope(ctx, scope),
    setOrigin: (id, origin) => setSessionOrigin(id, origin),
    rename: (id, title) => renameSession(id, title),
    runScript: (input) => runAgentScript(input)
  };
}
