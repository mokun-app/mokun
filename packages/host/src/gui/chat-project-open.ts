// ── Which conversation opens first ─────────────────────────────────────────
// Serving a chat project in this runtime, and the boot session.
import { randomUUID } from "node:crypto";
import path from "node:path";
import {
  EMPTY_SESSION_PINS,
  listSessions,
  loadProjectSettings,
  readChatProjectIndex
} from "@mokun/runtime";
import { appDefaultPickOf, projectOf } from "@mokun/runtime";
import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import type { SessionScope } from "./session-scope.js";
import { chatProjectRootOfSession } from "./session-worktree-wiring.js";
import {
  focusSessionScope,
  openSessionScope,
  windowChat,
  type ShownChat
} from "./session-focus.js";

/** True when `sessionId` is a chat of the project at `root` (live, unsaved or saved). */
function sessionBelongsToProject(ctx: GuiRuntimeContext, sessionId: string, root: string): boolean {
  return path.resolve(chatProjectRootOfSession(ctx, sessionId)) === root;
}

/** The chat a project's first conversation takes over (it already holds a seeded page), if any. */
function seedSessionOf(ctx: GuiRuntimeContext, root: string): string | undefined {
  const record = readChatProjectIndex(ctx.configDir).projects.find(
    (project) => path.resolve(project.rootPath) === root
  );
  return record?.seedSessionId ?? undefined;
}

/**
 * Serve a chat project in this runtime: `chat` shows `sessionId` (a chat of that
 * project), else its current chat when it already is one, else the project's
 * last chat, else its newest, else a new one. Never a restart; a running chat
 * of another project keeps running in the background.
 */
export function openChatProjectScope(
  ctx: GuiRuntimeContext,
  input: { projectRoot: string; sessionId?: string },
  chat: ShownChat = windowChat(ctx)
): { success: true; sessionId: string } | { success: false; error: string } {
  if (!ctx.isChatMode) return { success: false, error: "a code runtime serves one workspace" };
  const root = path.resolve(input.projectRoot);
  // Starts building the project's context now; every submit awaits it.
  ctx.projects.get(root);
  if (input.sessionId) {
    if (!sessionBelongsToProject(ctx, input.sessionId, root)) {
      return { success: false, error: "that conversation belongs to another project" };
    }
    chat.switchTo(input.sessionId);
    return { success: true, sessionId: chat.sessionId() };
  }
  if (chat.hasFocus() && projectOf(ctx, chat.focused()).root === root) {
    return { success: true, sessionId: chat.sessionId() };
  }
  const remembered = loadProjectSettings(root, ctx.configDir).activeSessionId;
  const saved = listSessions(root).filter(
    (s) => (s.messageCount ?? 0) > 0 && s.archivedAt === undefined
  );
  const target = remembered && saved.some((s) => s.id === remembered) ? remembered : saved[0]?.id;
  if (target) {
    chat.switchTo(target);
    return { success: true, sessionId: chat.sessionId() };
  }
  const seed = seedSessionOf(ctx, root);
  if (seed) {
    ctx.unsavedSessions.keep({
      sessionId: seed,
      workspaceOverride: root,
      workingFolder: null,
      pins: { ...EMPTY_SESSION_PINS }
    });
    chat.switchTo(seed);
    return { success: true, sessionId: seed };
  }
  const created = chat.createSession(
    false,
    root === path.resolve(ctx.workspaceRoot) ? undefined : root
  );
  return { success: true, sessionId: created.sessionId };
}

/**
 * The project a chat runtime opens first (`MOKUN_CHAT_PROJECT_ROOT`, set by a
 * client that runs one chat runtime for every project): a known chat
 * project's root other than the process root, else `null`.
 */
function bootChatProjectRoot(ctx: GuiRuntimeContext): string | null {
  const requested = process.env.MOKUN_CHAT_PROJECT_ROOT?.trim();
  if (!ctx.isChatMode || !requested) return null;
  const root = path.resolve(requested);
  if (root === path.resolve(ctx.workspaceRoot)) return null;
  const known = readChatProjectIndex(ctx.configDir).projects.some(
    (project) => path.resolve(project.rootPath) === root
  );
  if (!known) {
    console.error(`[gui-server] MOKUN_CHAT_PROJECT_ROOT is not a chat project: ${root}`);
    return null;
  }
  return root;
}

/** Boot: the project's last active conversation (or a new one) becomes the focused scope. */
export function openBootSession(ctx: GuiRuntimeContext): void {
  const projectRoot = bootChatProjectRoot(ctx);
  if (projectRoot) {
    try {
      if (openChatProjectScope(ctx, { projectRoot }).success) return;
    } catch (err) {
      console.error("[gui-server] boot project open failed:", err);
    }
  }
  const sessionId = ctx.settings.activeSessionId || randomUUID();
  let scope: SessionScope;
  try {
    scope = openSessionScope(ctx, sessionId);
  } catch (err) {
    // A broken record must not block boot: start that id empty.
    console.error("[gui-server] session restore failed:", err);
    scope = ctx.sessionHost.open({
      sessionId,
      record: null,
      workspaceOverride: null,
      modelPick: appDefaultPickOf(ctx),
      messages: [],
      todos: []
    });
  }
  focusSessionScope(ctx, scope);
}
