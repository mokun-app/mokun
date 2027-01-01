// ── New conversations ──────────────────────────────────────────────────────
// Creating an empty chat and forking a saved one from a user message.
import { randomUUID } from "node:crypto";
import path from "node:path";
import {
  EMPTY_SESSION_PINS,
  type AgentState,
  type ForkDraft,
  normalizeSessionPins,
  saveSession,
  sessionWorkingFolder,
  forkedMessages,
  forkFilesNote,
  forkTitle,
  listSessions,
  renameSession
} from "@mokun/runtime";
import { appDefaultPickOf, projectOf } from "@mokun/runtime";
import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import { isScopeBusy } from "./session-scope.js";
import { focusSessionScope, windowChat, type ShownChat } from "./session-focus.js";
import { boundWorktreeOf } from "./session-worktree-wiring.js";
import { loadSessionMigrating, saveSessionScope } from "./session-persist.js";

/**
 * The project new chats go to when a client names none: the shown chat's
 * (chat mode — one runtime serves several projects). `undefined` = the
 * process root, which a scope records as `null`.
 */
export function defaultChatTarget(
  ctx: GuiRuntimeContext,
  chat: Pick<ShownChat, "hasFocus" | "focused">
): string | undefined {
  if (!ctx.isChatMode || !chat.hasFocus()) return undefined;
  const root = projectOf(ctx, chat.focused()).root;
  return root === path.resolve(ctx.workspaceRoot) ? undefined : root;
}

/** A new empty chat; `background` creates one for a headless caller without opening it. */
export function createSession(
  ctx: GuiRuntimeContext,
  skipSave = false,
  requestedWorkspace?: string,
  options?: { background?: boolean; unfocused?: boolean; incognito?: boolean }
): { sessionId: string } {
  // A new chat joins the project on screen unless the client names one.
  const targetWorkspace = options?.unfocused
    ? requestedWorkspace
    : (requestedWorkspace ?? defaultChatTarget(ctx, windowChat(ctx)));
  if (options?.background) {
    // Created for a headless caller: not live and not focused — the window
    // keeps its chat. Its first send opens it in the background
    // (`openSessionDeps`), with the project it was created in.
    const sessionId = randomUUID();
    ctx.unsavedSessions.keep({
      sessionId,
      workspaceOverride: targetWorkspace ?? null,
      workingFolder: null,
      pins: { ...EMPTY_SESSION_PINS }
    });
    return { sessionId };
  }
  if (!skipSave && !options?.unfocused) ctx.saveCurrentSession();
  // Never written to disk here — a session file appears with its first user
  // message, so abandoned new chats leave no "New conversation" ghosts.
  // Project-scoped new chat: the target workspace groups it under that project.
  const scope = ctx.sessionHost.open({
    sessionId: randomUUID(),
    record: null,
    workspaceOverride: targetWorkspace ?? null,
    modelPick: appDefaultPickOf(ctx),
    messages: [],
    todos: [],
    ...(options?.incognito ? { incognito: true } : {})
  });
  if (!options?.unfocused) focusSessionScope(ctx, scope);
  return { sessionId: scope.sessionId };
}

/** The fork continues on its source chat's pick. */
function sourcePick(live: AgentState | undefined, disk: ReturnType<typeof loadSessionMigrating>) {
  return live
    ? {
        activeModel: live.activeModel,
        activeProvider: live.activeProvider,
        chatThinkingMode: live.chatThinkingMode ?? null,
        approvalMode: live.approvalMode ?? null
      }
    : {
        ...(typeof disk?.chatThinkingMode === "string"
          ? { chatThinkingMode: disk.chatThinkingMode }
          : {}),
        ...(typeof disk?.approvalMode === "string" ? { approvalMode: disk.approvalMode } : {}),
        ...(typeof disk?.activeModel === "string" ? { activeModel: disk.activeModel } : {}),
        ...(typeof disk?.activeProvider === "string" ? { activeProvider: disk.activeProvider } : {})
      };
}

/** A saved chat holding `sessionId`'s transcript up to `messageId` (`forkedMessages`); `chat` then shows it. */
export function forkSession(
  ctx: GuiRuntimeContext,
  messageId: string,
  sessionId?: string,
  chat: Pick<ShownChat, "sessionId" | "switchTo"> = windowChat(ctx)
): { sessionId: string } & ForkDraft {
  const sourceId = sessionId?.trim() || chat.sessionId();
  const source = ctx.sessionHost.get(sourceId);
  // A fork is a saved chat: it would keep what the incognito chat may not.
  if (source?.incognito) throw new Error("An incognito chat cannot be forked");
  if (source && isScopeBusy(source)) throw new Error("generation in progress");
  if (source) saveSessionScope(ctx, source);
  const disk = loadSessionMigrating(ctx, sourceId);
  const live = source?.store.getState();
  const transcript = live?.messages ?? disk?.messages ?? [];
  const { messages: prefix, ...rest } = forkedMessages(transcript, messageId);
  // Checkpoints belong to the source chat: a restore from here would find none and claim nothing changed.
  const forked = prefix.map((message) => ({ ...message, checkpointRunId: undefined }));
  const newId = randomUUID();
  const workspace = disk?.workspaceRoot ?? source?.workspaceOverride ?? ctx.workspaceRoot;
  if (prefix.length === 0) {
    // Nothing to copy: a new chat, stored like any other with its first message.
    const { sessionId: emptyId } = ctx.doCreateSession(false, workspace, { unfocused: true });
    chat.switchTo(emptyId);
    return { sessionId: emptyId, ...rest };
  }
  const pins = source
    ? source.pins
    : normalizeSessionPins({ chatMcpServers: disk?.chatMcpServers });
  const workingFolder = source ? source.workingFolder : sessionWorkingFolder(disk);
  saveSession(
    newId,
    {
      messages: forked,
      todos: [],
      activeTodoObligationEpochId: null,
      contextEpoch: null,
      workingFolder,
      chatMcpServers: pins.chatMcpServers,
      ...sourcePick(live, disk),
      repoRoot: null,
      worktreePath: null,
      gitBranch: null
    },
    ctx.settings,
    workspace
  );
  const title =
    disk &&
    forkTitle(
      disk,
      listSessions(workspace).map((session) => session.title)
    );
  if (title) renameSession(newId, title);
  chat.switchTo(newId);
  // A chat without a code folder has no files to share.
  const fork = ctx.isChatMode ? undefined : ctx.sessionHost.get(newId);
  if (fork) {
    const fromWorktree = typeof boundWorktreeOf(ctx, sourceId) === "object";
    const filesNote = forkFilesNote(transcript, prefix.length, fromWorktree);
    fork.store.applyNotice("chat_forked", { fromWorktree }, undefined, filesNote);
    saveSessionScope(ctx, fork);
  }
  return { sessionId: newId, ...rest };
}
