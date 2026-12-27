// Moving a chat to another chat project, for this GUI server's live chats.
import { updateSessionRecord, type MoveSessionToProjectResult } from "@mokun/runtime";
import { moveSessionBetweenProjects, type MoveFileOps } from "@mokun/runtime";

import type { FocusCell } from "./focus-cell.js";
import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import { copySessionMemories } from "./session-project-move-memories.js";
import { saveSessionScope } from "./session-persist.js";
import { isScopeBusy } from "./session-scope.js";
import { windowChat } from "./session-focus.js";

export type { MoveFileOps };

/** Move chat `sessionId` to the chat project `projectId` (a project id, or `default-chat`). */
export function moveSessionToProject(
  ctx: GuiRuntimeContext,
  input: { sessionId: string; projectId: string; copyMemories?: boolean },
  ops?: MoveFileOps,
  view?: Pick<FocusCell, "ownsFocus" | "hasFocus" | "sessionId" | "switchTo">
): MoveSessionToProjectResult {
  const shownByView =
    view?.ownsFocus === true && view.hasFocus() && view.sessionId() === input.sessionId;
  const result = moveSessionBetweenProjects(
    {
      isChatMode: ctx.isChatMode,
      configDir: ctx.configDir,
      sessionHost: ctx.sessionHost,
      isBusy: (scope) => isScopeBusy(scope),
      saveScope: (scope) => saveSessionScope(ctx, scope),
      updateRecord: (id, change) => updateSessionRecord(id, change),
      copyMemories: (plan) => copySessionMemories(ctx, plan),
      refocus: (sessionId) => windowChat(ctx).switchTo(sessionId)
    },
    input,
    ops
  );
  // The move closed the chat: the view that showed it shows it again.
  if (shownByView) view.switchTo(input.sessionId);
  return result;
}
