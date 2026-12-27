// ── Session lifecycle ──────────────────────────────────────────────────────
// The focus / create / fork / dispose functions every client call reaches
// through `ctx`, and where the focus goes when the shown chat is removed.
import path from "node:path";
import { listSessions, focusedProject } from "@mokun/runtime";

import { startOrphanChatPurge } from "./orphan-project-chats.js";
import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import { saveSessionScope } from "./session-persist.js";
import { provisionSessionWorktree } from "./session-worktree-wiring.js";
import { openChatProjectScope } from "./chat-project-open.js";
import { createSession, forkSession } from "./session-create.js";
import { switchFocusedSession, windowChat, type ShownChat } from "./session-focus.js";
import { setupSessionSearch } from "./session-search-wiring.js";

/** Populates the focus/create/fork/dispose session functions onto `ctx`. */
export function setupSessionLifecycle(ctx: GuiRuntimeContext): void {
  // Chats left behind by projects deleted earlier go once the runtime is up.
  startOrphanChatPurge(ctx);
  ctx.provisionSessionWorktree = (sessionId, options) =>
    provisionSessionWorktree(ctx, sessionId, options);

  setupSessionSearch(ctx);

  ctx.saveCurrentSession = () => {
    if (ctx.sessionHost.hasFocus()) saveSessionScope(ctx, ctx.sessionHost.focused);
  };

  ctx.doSwitchSession = (id: string) => switchFocusedSession(ctx, id);

  ctx.doOpenChatProject = (input) => openChatProjectScope(ctx, input);

  ctx.doCreateSession = (skipSave, requestedWorkspace, options) =>
    createSession(ctx, skipSave, requestedWorkspace, options);

  ctx.doForkSession = (userMessageId, sessionId) => forkSession(ctx, userMessageId, sessionId);

  ctx.disposeSession = (id: string) => {
    ctx.sessionHost.dispose(id, { save: false });
  };
}

/**
 * Move `chat` to the newest other chat with content (or a new one) after the
 * chat it shows went away (deleted here or by a peer). Archived chats are filed
 * away — never the fallback focus.
 */
export function refocusAfterRemoval(
  ctx: GuiRuntimeContext,
  removedId: string,
  /**
   * The removed chat's project, read before it went away; default: the
   * focused project (the removed chat is still the focused one). Never read
   * from its record: a corrupt file must reach the delete untouched.
   */
  projectRoot: string = focusedProject(ctx).root,
  chat: Pick<ShownChat, "switchTo" | "createSession"> = windowChat(ctx)
): void {
  // Stay in the removed chat's project (chat: the runtime serves several).
  const root = ctx.isChatMode ? path.resolve(projectRoot) : ctx.workspaceRoot;
  const remaining = listSessions(root).filter(
    (s) => s.id !== removedId && (s.messageCount ?? 0) > 0 && s.archivedAt === undefined
  );
  const target = ctx.isChatMode && root !== path.resolve(ctx.workspaceRoot) ? root : undefined;
  try {
    if (remaining[0]) chat.switchTo(remaining[0].id);
    else chat.createSession(true, target);
  } catch {
    chat.createSession(true, target);
  }
}
