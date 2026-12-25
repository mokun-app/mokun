// Moving a chat to another chat project, for this GUI server's live chats.
import { updateSessionRecord, type MoveSessionToProjectResult } from "@mokun/runtime";
import { moveSessionBetweenProjects, type MoveFileOps } from "@mokun/runtime";

import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import { copySessionMemories } from "./session-project-move-memories.js";
import { saveSessionScope } from "./session-persist.js";
import { isScopeBusy } from "./session-scope.js";

export type { MoveFileOps };

/** Move chat `sessionId` to the chat project `projectId` (a project id, or `default-chat`). */
export function moveSessionToProject(
  ctx: GuiRuntimeContext,
  input: { sessionId: string; projectId: string; copyMemories?: boolean },
  ops?: MoveFileOps
): MoveSessionToProjectResult {
  return moveSessionBetweenProjects(
    {
      isChatMode: ctx.isChatMode,
      configDir: ctx.configDir,
      sessionHost: ctx.sessionHost,
      isBusy: (scope) => isScopeBusy(scope),
      saveScope: (scope) => saveSessionScope(ctx, scope),
      updateRecord: (id, change) => updateSessionRecord(id, change),
      copyMemories: (plan) => copySessionMemories(ctx, plan),
      refocus: (sessionId) => ctx.doSwitchSession(sessionId)
    },
    input,
    ops
  );
}
