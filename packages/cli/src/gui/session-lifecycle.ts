// ── Session lifecycle ──────────────────────────────────────────────────────
// Focus / create / fork / delete of conversations, the boot session, and the
// cross-process disk sync. Live conversations are `SessionScope`s owned by
// `ctx.sessionHost`; focusing one never cancels another (a busy chat keeps
// running in the background, an idle one is saved and disposed by the host).
import { watch, type FSWatcher } from "node:fs";
import { randomUUID } from "node:crypto";
import path from "node:path";
import {
  EMPTY_SESSION_PINS,
  GlobalSearchService,
  adoptPeerMainModelPick,
  listSessions,
  loadProjectSettings,
  loadSession,
  markSessionOpened,
  noteSuppressedError,
  normalizeSessionPins,
  onSessionRecordUpdated,
  restoreSessionMessages,
  restoreTodosFromSession,
  saveProjectSettings,
  saveSession,
  SessionSearchService,
  sessionDbPathFor,
  sessionStoredUpdatedAt,
  sessionWorkingFolder,
  sliceMessagesThroughUserMessage,
  timeSessionOp,
  toProviderHistoryMessages
} from "@mokun/runtime";

import { listChatProjects } from "./chat-project-admin.js";
import { startOrphanChatPurge } from "./orphan-project-chats.js";
import { classifyChatSession } from "./chat-project-context.js";
import { readChatProjectIndex } from "./chat-project-index.js";
import { registerHardShutdownHook } from "./hard-shutdown.js";
import { appDefaultPickOf, mainPickOf, sessionPickOf } from "./wire-agent-controller-serving.js";
import type { FocusAudience } from "./focus-cell.js";
import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import { isScopeBusy, type SessionScope } from "./session-scope.js";
import {
  chatProjectRootFor,
  chatProjectRootOfSession,
  provisionSessionWorktree
} from "./session-worktree-wiring.js";
import { focusedProject, projectRootOf } from "./project-context.js";
import { reapplyRunGrants } from "./agent-runs/agent-run-grants.js";
import { agentRunHub } from "./agent-runs/agent-run-hub.js";
import { restoreSessionPinsFromRecord } from "./session-pins-wiring.js";
import {
  hydrateContextEpochFromSession,
  loadSessionMigrating,
  restoreWorkingFolderFromSession,
  saveSessionScope
} from "./session-persist.js";

/**
 * Quiet time after the last write to the session store before the session list is re-broadcast:
 * one WAL commit touches several files.
 * @provenance design
 */
const SESSION_WATCH_DEBOUNCE_MS = 400;

/**
 * Make a conversation live: its persisted record (restored transcript, pick,
 * project, folder, pins) or, without a file, an empty chat attributed to
 * `targetWorkspace`. Returns the existing scope when it already is live.
 */
export function openSessionScope(
  ctx: GuiRuntimeContext,
  sessionId: string,
  targetWorkspace?: string | null
): SessionScope {
  const live = ctx.sessionHost.get(sessionId);
  if (live) return live;
  return timeSessionOp(
    "open.scope",
    () => {
      const record = loadSessionMigrating(ctx, sessionId);
      const messages = record
        ? restoreSessionMessages(record.messages, `restored-${sessionId}`)
        : [];
      const scope = ctx.sessionHost.open({
        sessionId,
        record,
        // Stamp the session's own project first — even an empty shell may
        // already belong to one (created, then abandoned before the first message).
        workspaceOverride:
          record?.workspaceRoot ??
          targetWorkspace ??
          ctx.unsavedSessions.peek(sessionId)?.workspaceOverride ??
          null,
        modelPick: record ? sessionPickOf(ctx, record) : appDefaultPickOf(ctx),
        messages,
        todos: record ? restoreTodosFromSession(record, messages) : [],
        activeTodoObligationEpochId: record?.activeTodoObligationEpochId ?? null
      });
      if (record) {
        reapplyRunGrants(ctx, sessionId, record, agentRunHub(ctx).ledger.get(sessionId));
      }
      return scope;
    },
    { sessionId }
  );
}

/** Show a live conversation and remember it as ITS project's active one. */
function focusSessionScope(ctx: GuiRuntimeContext, scope: SessionScope): void {
  ctx.sessionHost.focus(scope.sessionId);
  // The first focus of a run chat reads the run.
  if (markSessionOpened(scope.sessionId)) {
    agentRunHub(ctx).ledger.noteOpened(scope.sessionId, Date.now());
  }
  // An incognito chat is never reopened: the next launch shows the last saved one.
  if (scope.incognito) return;
  const root = projectRootOf(ctx, scope);
  if (root === path.resolve(ctx.workspaceRoot)) {
    ctx.settings = { ...ctx.settings, activeSessionId: scope.sessionId };
    ctx.persistProjectSettings(ctx.settings);
    return;
  }
  // Another project this runtime serves: only its "last chat" moves, in its
  // own file (the runtime's settings stay the process project's).
  const other = loadProjectSettings(root, ctx.configDir);
  if (other.activeSessionId === scope.sessionId) return;
  saveProjectSettings(root, { ...other, activeSessionId: scope.sessionId }, ctx.configDir);
}

/**
 * The project new chats go to when a client names none: the focused chat's
 * (chat mode — one runtime serves several projects). `undefined` = the
 * process root, which a scope records as `null`.
 */
function defaultChatTarget(ctx: GuiRuntimeContext): string | undefined {
  if (!ctx.isChatMode || !ctx.sessionHost.hasFocus()) return undefined;
  const root = focusedProject(ctx).root;
  return root === path.resolve(ctx.workspaceRoot) ? undefined : root;
}

/** A phone on the chat runtime sees every project's conversations; the Mac window one project's. */
function listsEveryProject(ctx: GuiRuntimeContext, audience: FocusAudience): boolean {
  return audience === "phone" && ctx.isChatMode;
}

/** The sessions a client lists for the project it shows. */
export function listFocusedProjectSessions(
  ctx: GuiRuntimeContext,
  audience: FocusAudience = "host"
): ReturnType<typeof listSessions> {
  if (listsEveryProject(ctx, audience)) return listSessions();
  return listSessions(ctx.isChatMode ? focusedProject(ctx).root : ctx.workspaceRoot);
}

/** What a client's chat search covers: its list, and on the phone only the chat runtime's own chats. */
export function sessionSearchRows(ctx: GuiRuntimeContext, audience: FocusAudience = "host") {
  const everyProject = listsEveryProject(ctx, audience);
  return listFocusedProjectSessions(ctx, audience)
    .filter(
      (s) => !everyProject || classifyChatSession(s.workspaceRoot, ctx.configDir).kind === "chat"
    )
    .map((s) => ({
      id: s.id,
      ...(s.title !== undefined ? { title: s.title } : {}),
      messageCount: s.messageCount ?? 0
    }));
}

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
 * Serve a chat project in this runtime: focus `sessionId` (a chat of that
 * project), else the focused chat when it already is one, else the project's
 * last chat, else its newest, else a new one. Never a restart; a running chat
 * of another project keeps running in the background.
 */
export function openChatProjectScope(
  ctx: GuiRuntimeContext,
  input: { projectRoot: string; sessionId?: string }
): { success: true; sessionId: string } | { success: false; error: string } {
  if (!ctx.isChatMode) return { success: false, error: "a code runtime serves one workspace" };
  const root = path.resolve(input.projectRoot);
  // Starts building the project's context now; every submit awaits it.
  ctx.projects.get(root);
  if (input.sessionId) {
    if (!sessionBelongsToProject(ctx, input.sessionId, root)) {
      return { success: false, error: "that conversation belongs to another project" };
    }
    ctx.doSwitchSession(input.sessionId);
    return { success: true, sessionId: ctx.sessionId };
  }
  if (ctx.sessionHost.hasFocus() && focusedProject(ctx).root === root) {
    return { success: true, sessionId: ctx.sessionId };
  }
  const remembered = loadProjectSettings(root, ctx.configDir).activeSessionId;
  const saved = listSessions(root).filter(
    (s) => (s.messageCount ?? 0) > 0 && s.archivedAt === undefined
  );
  const target = remembered && saved.some((s) => s.id === remembered) ? remembered : saved[0]?.id;
  if (target) {
    ctx.doSwitchSession(target);
    return { success: true, sessionId: ctx.sessionId };
  }
  const seed = seedSessionOf(ctx, root);
  if (seed) {
    ctx.unsavedSessions.keep({
      sessionId: seed,
      workspaceOverride: root,
      workingFolder: null,
      pins: { ...EMPTY_SESSION_PINS }
    });
    ctx.doSwitchSession(seed);
    return { success: true, sessionId: seed };
  }
  const created = ctx.doCreateSession(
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

/**
 * Focus another conversation. Re-opening the focused chat (e.g. tapping back
 * into a generating chat) is a no-op — the client already has its live state
 * and opens no switch gate for it. Leaving a chat persists it only when its
 * store moved since the last save (autosave covers message-count changes alone).
 */
function switchFocusedSession(ctx: GuiRuntimeContext, id: string): void {
  const previous = ctx.sessionHost.hasFocus() ? ctx.sessionHost.focused : null;
  if (previous?.sessionId === id) return;
  timeSessionOp(
    "switch.total",
    () => {
      if (previous?.dirty) {
        timeSessionOp("switch.savePrev", () => saveSessionScope(ctx, previous), {
          sessionId: previous.sessionId
        });
      }
      focusSessionScope(ctx, openSessionScope(ctx, id));
    },
    { sessionId: id }
  );
  // Consolidation is an alien full rewrite — session change only, never
  // chained after an idle fork pass.
  ctx.scheduleMemoryConsolidation();
}

/** Populates the focus/create/fork/dispose session functions onto `ctx`. */
export function setupSessionLifecycle(ctx: GuiRuntimeContext): void {
  // Chats left behind by projects deleted earlier go once the runtime is up.
  startOrphanChatPurge(ctx);
  ctx.provisionSessionWorktree = (sessionId, options) =>
    provisionSessionWorktree(ctx, sessionId, options);

  ctx.sessionSearchService = new SessionSearchService({
    listSessions: () => sessionSearchRows(ctx),
    loadSession: (id: string) => {
      const session = loadSession(id);
      if (!session) return null;
      return { messages: session.messages.map((m) => ({ role: m.role, text: m.text })) };
    },
    embed: async (texts, kind) =>
      ctx.memoryService ? ctx.memoryService.embeddings.embed(texts, kind) : null
  });

  // Every chat project's chats, projects and artifacts; a code runtime adds
  // its own workspace's chats.
  ctx.globalSearchService = new GlobalSearchService({
    listProjects: () => listChatProjects(ctx.configDir),
    listSessions: () => listSessions(),
    searchSessions: (query, limit, sessions) =>
      ctx.sessionSearchService.search(query, limit, { sessions }),
    previewChat: (session) => ctx.sessionSearchService.previewOf(session),
    servedWorkspaceRoot: () => (ctx.isChatMode ? null : ctx.workspaceRoot)
  });

  ctx.saveCurrentSession = () => {
    if (ctx.sessionHost.hasFocus()) saveSessionScope(ctx, ctx.sessionHost.focused);
  };

  ctx.doSwitchSession = (id: string) => switchFocusedSession(ctx, id);

  ctx.doOpenChatProject = (input) => openChatProjectScope(ctx, input);

  ctx.doCreateSession = (
    skipSave = false,
    requestedWorkspace?: string,
    options?: { background?: boolean; unfocused?: boolean; incognito?: boolean }
  ) => {
    // A new chat joins the project on screen unless the client names one.
    const targetWorkspace = options?.unfocused
      ? requestedWorkspace
      : (requestedWorkspace ?? defaultChatTarget(ctx));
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
  };

  ctx.doForkSession = (userMessageId: string, sessionId?: string) => {
    const sourceId = sessionId?.trim() || ctx.sessionId;
    const source = ctx.sessionHost.get(sourceId);
    // A fork is a saved chat: it would keep what the incognito chat may not.
    if (source?.incognito) throw new Error("An incognito chat cannot be forked");
    if (source && isScopeBusy(source)) throw new Error("generation in progress");
    if (source) saveSessionScope(ctx, source);
    const disk = loadSessionMigrating(ctx, sourceId);
    const live = source?.store.getState();
    const prefix = live
      ? sliceMessagesThroughUserMessage(live.messages, userMessageId)
      : sliceMessagesThroughUserMessage(disk?.messages ?? [], userMessageId);
    const newId = randomUUID();
    const workspace = disk?.workspaceRoot ?? source?.workspaceOverride ?? ctx.workspaceRoot;
    const pins = source
      ? source.pins
      : normalizeSessionPins({ chatMcpServers: disk?.chatMcpServers });
    const workingFolder = source ? source.workingFolder : sessionWorkingFolder(disk);
    saveSession(
      newId,
      {
        messages: prefix as Array<{
          role: string;
          text: string;
          createdAt: number;
          [key: string]: unknown;
        }>,
        todos: [],
        activeTodoObligationEpochId: null,
        contextEpoch: null,
        workingFolder,
        chatMcpServers: pins.chatMcpServers,
        // The fork continues on its source chat's pick.
        ...(live
          ? {
              activeModel: live.activeModel,
              activeProvider: live.activeProvider,
              chatThinkingMode: live.chatThinkingMode ?? null
            }
          : {
              ...(typeof disk?.chatThinkingMode === "string"
                ? { chatThinkingMode: disk.chatThinkingMode }
                : {}),
              ...(typeof disk?.activeModel === "string" ? { activeModel: disk.activeModel } : {}),
              ...(typeof disk?.activeProvider === "string"
                ? { activeProvider: disk.activeProvider }
                : {})
            }),
        repoRoot: null,
        worktreePath: null,
        gitBranch: null
      },
      ctx.settings,
      workspace
    );
    ctx.doSwitchSession(newId);
    return { sessionId: newId };
  };

  ctx.disposeSession = (id: string) => {
    ctx.sessionHost.dispose(id, { save: false });
  };
}

/**
 * Move focus to the newest other chat with content (or a new one) after the
 * focused chat went away (deleted here or by a peer). Archived chats are filed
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
  projectRoot: string = focusedProject(ctx).root
): void {
  // Stay in the removed chat's project (chat: the runtime serves several).
  const root = ctx.isChatMode ? path.resolve(projectRoot) : ctx.workspaceRoot;
  const remaining = listSessions(root).filter(
    (s) => s.id !== removedId && (s.messageCount ?? 0) > 0 && s.archivedAt === undefined
  );
  const target = ctx.isChatMode && root !== path.resolve(ctx.workspaceRoot) ? root : undefined;
  try {
    if (remaining[0]) ctx.doSwitchSession(remaining[0].id);
    else ctx.doCreateSession(true, target);
  } catch {
    ctx.doCreateSession(true, target);
  }
}

/**
 * Live cross-process sync: every runtime on this disk (the chat runtime, each
 * code runtime, a CLI or bench run) writes the shared session store. Each
 * watches it so the others' writes/deletes propagate within a moment (debounced):
 * - always re-broadcast the session list so clients refresh — in code mode too:
 *   the Mac is attached to one workspace's runtime and learns of a chat another
 *   workspace's runtime (bench driver, agent) creates only through the store;
 * - chat mode: a live chat whose file a peer advanced while it was idle adopts it;
 * - chat mode: a live chat whose file a peer DELETED (real, previously-saved chat) is
 *   abandoned so our autosave can't resurrect it.
 * A busy chat (running, or waiting on the user) is never touched
 * (last-write-wins). Must run after the IpcServer has started.
 */
export function setupCrossProcessSessionWatch(ctx: GuiRuntimeContext, sessionsDir: string): void {
  const adoptsPeerWrites = ctx.isChatMode;
  let watchDebounce: ReturnType<typeof setTimeout> | null = null;
  // Our own record edits (rename, filing) advance `updatedAt` like a peer's
  // write would; a chat that was in sync stays in sync through them.
  registerHardShutdownHook(
    onSessionRecordUpdated(({ id, previousUpdatedAt, updatedAt }) => {
      const scope = ctx.sessionHost.get(id);
      if (scope && scope.syncedUpdatedAt === previousUpdatedAt) scope.syncedUpdatedAt = updatedAt;
    })
  );
  const onStoreChange = () => {
    if (watchDebounce) clearTimeout(watchDebounce);
    watchDebounce = setTimeout(() => {
      ctx.ipcServer.broadcastSessionListUpdated();
      // Live chats adopt peer writes in chat mode only: a code runtime owns its workspace's chats.
      if (!adoptsPeerWrites) return;
      for (const scope of ctx.sessionHost.liveScopes()) {
        if (!isScopeBusy(scope)) syncScopeFromDisk(ctx, scope);
      }
    }, SESSION_WATCH_DEBOUNCE_MS);
    watchDebounce.unref?.();
  };
  // A WAL commit rewrites `sessions.db-wal` in place and adds no directory
  // entry; kqueue (macOS) reports that only to a watcher on the file itself.
  // The file is re-armed on every directory event: it appears with the first
  // connection and is replaced when the last one closes.
  const walPath = `${sessionDbPathFor(sessionsDir)}-wal`;
  let walWatcher: FSWatcher | null = null;
  const armWalWatch = () => {
    if (walWatcher) return;
    try {
      const armed = watch(walPath, { persistent: false }, (event) => {
        if (event === "rename") {
          armed.close();
          walWatcher = null;
        }
        onStoreChange();
      });
      armed.on("error", () => {
        armed.close();
        walWatcher = null;
      });
      walWatcher = armed;
    } catch (err) {
      noteSuppressedError("session-lifecycle.walWatch", err, "probe"); // no WAL file yet
    }
  };
  try {
    const watcher = watch(sessionsDir, { persistent: false }, () => {
      armWalWatch();
      onStoreChange();
    });
    registerHardShutdownHook(() => {
      watcher.close();
      walWatcher?.close();
    });
    armWalWatch();
  } catch (err) {
    console.error("[gui-server] session watch failed:", err);
  }
}

function syncScopeFromDisk(ctx: GuiRuntimeContext, scope: SessionScope): void {
  // No file by design — not a peer delete, and no peer can advance it.
  if (scope.incognito) return;
  const focused = scope.sessionId === ctx.sessionId;
  // Only a chat this process saved or loaded can have been deleted by a peer:
  // a new chat has no row until its debounced first autosave, and a run that
  // finishes before it must not read as a peer delete.
  const persisted = scope.syncedUpdatedAt > 0;
  const storedAt = sessionStoredUpdatedAt(scope.sessionId);
  if (persisted && storedAt === null) {
    // A peer deleted it: drop the live chat without saving it back.
    const projectRoot = chatProjectRootFor(ctx, scope);
    ctx.sessionHost.dispose(scope.sessionId, { save: false });
    if (focused) refocusAfterRemoval(ctx, scope.sessionId, projectRoot);
    ctx.ipcServer.broadcastState();
    return;
  }
  // Self-write guard: skip our own save (updatedAt not newer than ours) before
  // reading the transcript.
  if (storedAt === null || storedAt <= scope.syncedUpdatedAt) return;
  const disk = loadSessionMigrating(ctx, scope.sessionId);
  if (!disk || (disk.updatedAt ?? 0) <= scope.syncedUpdatedAt) return;
  // A peer advanced this chat while it was idle — adopt it.
  scope.syncedUpdatedAt = disk.updatedAt ?? 0;
  const restored = restoreSessionMessages(disk.messages, `synced-${scope.sessionId}`);
  scope.store.resetMessageCounter(restored.reduce((mx, m) => Math.max(mx, m.order), 0));
  // A peer may also have changed this chat's pick (model + provider) — unless
  // ours is not saved yet: the user's latest choice outlives the peer's write.
  const keepPick = scope.dirty;
  const pick = keepPick
    ? mainPickOf(ctx, scope.store)
    : adoptPeerMainModelPick(mainPickOf(ctx, scope.store), disk);
  scope.store.setState((prev) => ({
    ...prev,
    messages: restored,
    activeModel: pick.model,
    activeProvider: pick.provider
  }));
  // The state now mirrors the disk, except for a pick we kept.
  scope.dirty = keepPick;
  scope.controller.restoreHistory(
    toProviderHistoryMessages(
      { ...scope.store.getState(), messages: restored },
      Number.MAX_SAFE_INTEGER
    )
  );
  hydrateContextEpochFromSession(scope.controller, disk);
  restoreWorkingFolderFromSession(ctx, scope, disk);
  restoreSessionPinsFromRecord(ctx, scope, disk);
  if (focused) ctx.ipcServer.broadcastState();
}
