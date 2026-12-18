// ── Session scope ──────────────────────────────────────────────────────────
// One live conversation of this runtime: its store, controller, builtin
// executor binding, checkpoint + repair handles, skill / memory views, pins,
// working folder, project attribution, crash marker and autosave. Several
// scopes of one project run at the same time (`SessionHost` owns them);
// every per-session closure captures ITS scope — never `ctx.sessionId` /
// `ctx.store` / `ctx.agentController`, which name only the focused one.
import { endDryRun } from "./agent-runs/agent-dry-run-state.js";
import { clearRunReadFolders } from "./agent-runs/agent-run-read-folders.js";
import { createChromeBrowserPaneSlot, type ChromeBrowserPaneSlot } from "./chrome-browser-pane.js";
import { browserPaneCookieJar, workbenchHub } from "./workbench-wiring.js";
import { processIsAlive } from "./process-liveness.js";
import {
  raiseSessionEnd,
  sessionEndReasonOf,
  watchWaitingOnUser,
  type SessionEndReason
} from "./session-hook-events.js";
import { existsSync, mkdirSync, readFileSync, unlinkSync } from "node:fs";
import path from "node:path";
import {
  AgentStore,
  appScopedState,
  CheckpointManager,
  CodeRepairSession,
  createSessionShellGrants,
  getSessionsDir,
  loadProjectSandboxGrants,
  saveProjectSandboxGrants,
  surfaceStorageEvents,
  toProviderHistoryMessages,
  removeSessionScratch,
  unregisterActiveSessionWriteScope,
  writeFileAtomic,
  AnalysisKernelHost,
  BrowserPaneBaselines,
  BrowserPaneHost,
  browserPaneDownloadFolder,
  captureBaselinesOnFirstWrite,
  createRecentPagesStore,
  resolveBrowserSearchTemplate,
  sharedExtensionProbe,
  type AgentController,
  type AgentState,
  type MainModelPick,
  type MemoryContextInjector,
  type ProjectHookRunner,
  type ProviderToolCall,
  type SessionComposerPins,
  type SessionData,
  type SessionShellGrants,
  type SessionShellGrantsState,
  type SkillService,
  type StoreMessage,
  type TodoItem
} from "@mokun/runtime";

import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import { buildSessionController } from "./wire-agent-controller.js";
import { createBoundExecuteBuiltinTool } from "./wire-builtin-tool-executor.js";
import {
  applyContextWindowMeter,
  refreshContextWindowMeter,
  watchContextWindowMeter
} from "./wire-agent-controller-serving.js";
import {
  applySessionWorktreeBinding,
  chatProjectRootFor,
  getEffectiveWorkspaceRoot
} from "./session-worktree-wiring.js";
import { restoreSessionPinsFromRecord } from "./session-pins-wiring.js";
import { purgeIncognitoScope, registerIncognitoScope } from "./incognito-session-wiring.js";
import { applyProjectToScope } from "./project-context.js";
import { bindScopeSkills } from "./skill-projects.js";
import {
  hydrateContextEpochFromSession,
  resolveWorkingFolder,
  saveSessionScope
} from "./session-persist.js";

/**
 * Quiet time after the last message change before a scope is saved, so a streaming turn writes
 * once per pause instead of once per delta.
 * @provenance design
 */
const SCOPE_SAVE_DEBOUNCE_MS = 800;

export interface SessionScope {
  readonly sessionId: string;
  readonly store: AgentStore;
  readonly controller: AgentController;
  readonly executeBuiltinTool: (toolCall: ProviderToolCall) => Promise<string>;
  readonly checkpointManager: CheckpointManager;
  readonly codeRepairSession: CodeRepairSession;
  /** This conversation's run_analysis kernel (variables persist between calls). */
  readonly analysisKernels: AnalysisKernelHost;
  /** What this chat's user allowed for the shell: command prefixes, sandbox widenings. Ends with the chat. */
  readonly shellGrants: SessionShellGrants;
  /** This conversation's persistent browser (the browser pane; launched on first use). */
  readonly browserPane: BrowserPaneHost;
  /** The same tool's second browser: the user's own Chrome through the Mokun extension (made on first use). */
  readonly chromeBrowserPane: ChromeBrowserPaneSlot;
  /** This conversation's view over the shared skill catalog. */
  readonly skillService: SkillService;
  /** This conversation's submit snapshot over the shared memory scope. */
  readonly memoryInjector: MemoryContextInjector | undefined;
  /** Project hooks plus THIS conversation's active-skill hooks (code mode). */
  readonly hookRunner: ProjectHookRunner | null;
  /**
   * Project the chat is attributed to (`null` → the process workspace). Chat
   * mode reads it only through `chatProjectRootFor` / `projectOf`: everything
   * project-derived (summary, grants, memory, skills, knowledge) follows it.
   */
  workspaceOverride: string | null;
  /** Chat-mode working folder (extra read/write root). */
  workingFolder: string | null;
  pins: SessionComposerPins;
  /**
   * `updatedAt` of the session file as this process last loaded or wrote it
   * (peer-sync guard); `0` = never on disk for this process (peer-delete guard).
   */
  syncedUpdatedAt: number;
  /**
   * Store mutated since the last successful save. Autosave only persists
   * message-count changes — edits, picks and todos ride the switch-save
   * (`saveSessionScope` clears this; `doSwitchSession` skips a clean scope).
   */
  dirty: boolean;
  readonly crashMarkerPath: string;
  /** Never saved; purged when disposed (`incognito-session-wiring.ts`). Chat mode only. */
  readonly incognito: boolean;
  /**
   * Set once the scope left memory. Late async work settled after disposal
   * (cancellation edges, fork jobs) must never persist a chat the user
   * deleted or left — `saveSessionScope` refuses a disposed scope.
   */
  disposed?: boolean;
}

export interface SessionScopeInit {
  sessionId: string;
  /** The persisted record, or `null` for a chat without a file yet. */
  record: SessionData | null;
  workspaceOverride: string | null;
  modelPick: MainModelPick;
  messages: StoreMessage[];
  todos: TodoItem[];
  activeTodoObligationEpochId?: string | null;
  /** App-scoped fields to seed the new store with (the focused store's). */
  appState?: AgentState;
  /** Start an incognito chat (never with a record). */
  incognito?: boolean;
  /** What the chat's previous scope learned about shell grants (`SessionHost` keeps it). */
  shellGrantsState?: SessionShellGrantsState;
}

export interface SessionScopeHooks {
  /** A run started in this scope. */
  onRunStarted: (scope: SessionScope) => void;
  /** A run in this scope ended. */
  onRunEnded: (scope: SessionScope) => void;
}

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

/** The handles the executor, controller and checkpoint manager close over are attached after construction. */
type ScopeSeed = Omit<
  Mutable<SessionScope>,
  "controller" | "executeBuiltinTool" | "checkpointManager" | "codeRepairSession"
>;

interface ScopeInternals {
  disposers: Array<() => void>;
  saveTimer: ReturnType<typeof setTimeout> | null;
  /** This process wrote the crash marker (a run is live here). */
  markerOwned: boolean;
  /** A run of this chat started in this process (its scratch folder is ours). */
  ranHere: boolean;
}

const internals = new WeakMap<SessionScope, ScopeInternals>();

function mcpCountersOf(
  ctx: GuiRuntimeContext,
  workspaceOverride: string | null
): { mcpConnected: number; mcpTotal: number } {
  const stack = ctx.mcpStacks.peekFor({ workspaceOverride });
  return { mcpConnected: stack?.connected.length ?? 0, mcpTotal: stack?.total ?? 0 };
}

/** Build a live scope: store, handles, views, controller (history restored), subscriptions. */
export function createSessionScope(
  ctx: GuiRuntimeContext,
  init: SessionScopeInit,
  hooks: SessionScopeHooks
): SessionScope {
  // A saved chat is never incognito; incognito is a chat-mode capability.
  const incognito = init.incognito === true && init.record === null && ctx.isChatMode;
  const store = new AgentStore({
    providerHealth: "healthy",
    ...(init.appState ? appScopedState(init.appState) : {}),
    // The counters are the project's own, not the focused chat's.
    ...mcpCountersOf(ctx, init.workspaceOverride),
    sessionId: init.sessionId,
    activeModel: init.modelPick.model,
    activeProvider: init.modelPick.provider,
    ...(init.record?.chatThinkingMode ? { chatThinkingMode: init.record.chatThinkingMode } : {}),
    maxContextTokens: ctx.settings.maxContextTokens,
    ...(incognito ? { incognito: true } : {})
  });
  if (init.messages.length > 0) {
    store.beginSession({
      sessionId: init.sessionId,
      modelPick: init.modelPick,
      messages: init.messages,
      todos: init.todos,
      activeTodoObligationEpochId: init.activeTodoObligationEpochId ?? null
    });
  }

  // Warm before the first prepare latches whether the tool offers the user's own Chrome.
  sharedExtensionProbe().warm();
  const crashMarkerDir = getSessionsDir();
  mkdirSync(crashMarkerDir, { recursive: true });
  // Assembled in place: the executor and controller close over the scope and
  // only read their handles at call time, after construction finished.
  const seed: ScopeSeed = {
    sessionId: init.sessionId,
    store,
    workspaceOverride: init.workspaceOverride,
    // Watched / indexed once the host made the scope live (`SessionHost.open`).
    workingFolder: resolveWorkingFolder(ctx, init.sessionId, init.record),
    pins: { chatMcpServers: [] },
    syncedUpdatedAt: init.record?.updatedAt ?? 0,
    dirty: false,
    crashMarkerPath: path.join(crashMarkerDir, `.crash-marker-${init.sessionId}`),
    incognito,
    skillService: ctx.skillService.forSession(),
    memoryInjector: ctx.memoryInjector?.forSession(),
    hookRunner: ctx.hookRunner?.forSession() ?? null,
    analysisKernels: new AnalysisKernelHost(),
    shellGrants: createSessionShellGrants(incognito ? {} : projectSandboxGrantOptions(ctx, init)),
    chromeBrowserPane: createChromeBrowserPaneSlot(ctx, incognito),
    // Incognito: the pane starts signed out and nothing it signs into is kept.
    browserPane: new BrowserPaneHost({
      onStateChange: () => workbenchHub(ctx).notify(),
      developerMode: () => ctx.settings.browserDeveloperMode === true,
      searchTemplate: () =>
        resolveBrowserSearchTemplate(
          ctx.settings.browserSearchEngine,
          ctx.settings.browserSearchEngineCustomUrl
        ),
      downloadFolder: () =>
        browserPaneDownloadFolder(
          getEffectiveWorkspaceRoot(ctx, {
            sessionId: init.sessionId,
            workspaceOverride: init.workspaceOverride
          }),
          ctx.isChatMode
        ),
      ...(incognito
        ? {}
        : {
            cookies: browserPaneCookieJar(ctx),
            // The project, not this chat's folder: its later chats share the pages.
            recentPages: createRecentPagesStore(ctx.configDir, chatProjectRootFor(ctx, init))
          })
    })
  };
  const scope = seed as Mutable<SessionScope>;
  restoreSessionPinsFromRecord(ctx, scope, init.record);
  if (incognito) registerIncognitoScope(ctx, scope);
  // Its project's structural skills and memory scope (chat: one runtime,
  // several projects); re-applied whenever that project's context is rebuilt.
  bindScopeSkills(ctx, scope);
  applyProjectToScope(ctx, scope);

  const checkpointManager = new CheckpointManager(
    getEffectiveWorkspaceRoot(ctx, scope),
    init.sessionId
  );
  scope.checkpointManager = checkpointManager;
  // An incognito chat leaves nothing behind: no "before" is kept for it.
  if (!incognito) {
    captureBaselinesOnFirstWrite(checkpointManager, {
      pane: scope.browserPane,
      store: () => new BrowserPaneBaselines(scope.controller.workspaceRoot, scope.sessionId)
    });
  }
  scope.codeRepairSession = new CodeRepairSession(checkpointManager);
  scope.executeBuiltinTool = createBoundExecuteBuiltinTool(ctx, scope);
  scope.controller = buildSessionController(ctx, scope);

  scope.controller.restoreHistory(
    toProviderHistoryMessages(store.getState(), Number.MAX_SAFE_INTEGER)
  );
  // restoreHistory resets the epoch controller; rehydrate after it.
  hydrateContextEpochFromSession(scope.controller, init.record);
  applySessionWorktreeBinding(ctx, scope, init.record);
  surfaceInterruptedRun(ctx, scope);
  surfaceStorageEvents(store);

  // The meter follows pick changes from here on; start from the served window
  // already known for this pick (cache only). Past boot — where provider
  // probes wait for a client — a new chat also refreshes it like a pick change.
  applyContextWindowMeter(ctx, store);
  if (init.appState) void refreshContextWindowMeter(ctx, store);

  const state: ScopeInternals = {
    disposers: [],
    saveTimer: null,
    markerOwned: false,
    ranHere: false
  };
  internals.set(scope, state);
  state.disposers.push(
    // Any store mutation may leave persisted state behind — even ones the
    // count-based autosave never sees (edits, model picks, todos).
    scope.store.subscribe(() => {
      scope.dirty = true;
    }),
    watchRunEdges(scope, state, hooks),
    watchAutosave(ctx, scope, state),
    watchContextWindowMeter(ctx, store),
    watchWaitingOnUser(scope)
  );
  return scope;
}

/**
 * Tear a scope down. The caller decided it may go (idle, deleted, shutdown);
 * a run still going is cancelled first. `save: false` for a deleted chat.
 */
/**
 * The chat starts with the sandbox widenings its project keeps
 * (`project-sandbox-grants.ts`), and each yes that grows them is kept there.
 */
function projectSandboxGrantOptions(ctx: GuiRuntimeContext, init: SessionScopeInit) {
  // The project, not this chat's folder or worktree: later chats there share it.
  const root = chatProjectRootFor(ctx, init);
  return {
    ...(init.shellGrantsState ? { restore: init.shellGrantsState } : {}),
    projectWidening: loadProjectSandboxGrants(ctx.configDir, root),
    onWidened: (widening: Parameters<typeof saveProjectSandboxGrants>[2]) =>
      saveProjectSandboxGrants(ctx.configDir, root, widening)
  };
}

export function disposeSessionScope(
  ctx: GuiRuntimeContext,
  scope: SessionScope,
  options: { save: boolean; reason?: SessionEndReason }
): void {
  const state = internals.get(scope);
  if (!state) return;
  internals.delete(scope);
  const endReason = sessionEndReasonOf(options);
  if (endReason) raiseSessionEnd(scope, endReason);
  const live = scope.store.getState();
  const runWasLive = live.generating || live.isLoading;
  if (runWasLive) scope.controller.cancel({ silent: true });
  if (options.save) scope.controller.settlePassiveQueue();
  if (state.saveTimer) clearTimeout(state.saveTimer);
  for (const dispose of state.disposers) dispose();
  if (options.save) saveSessionScope(ctx, scope);
  // Never saved (no user message yet): keep what the user set on it for a
  // reopen; a deleted chat leaves nothing behind.
  const unsaved = !scope.store.getState().messages.some((m) => m.role === "user");
  if (options.save && unsaved && !scope.incognito) ctx.unsavedSessions.keep(scope);
  else ctx.unsavedSessions.forget(scope.sessionId);
  // Only our own marker: a peer process may be running this chat right now,
  // and its marker says so — then the scratch folder is not ours to clear.
  const peerRunning = !state.markerOwned && existsSync(scope.crashMarkerPath);
  if (state.markerOwned) removeCrashMarker(scope);
  if (state.ranHere && !peerRunning) {
    removeSessionScratch(scope.checkpointManager.workspaceRoot, scope.sessionId);
  }
  ctx.speech?.stopTalk(scope.sessionId);
  scope.skillService.release();
  scope.memoryInjector?.release();
  scope.analysisKernels.dispose();
  scope.shellGrants.dispose();
  void scope.browserPane.dispose();
  void scope.chromeBrowserPane.dispose();
  unregisterActiveSessionWriteScope(scope.sessionId);
  scope.disposed = true;
  ctx.permissionPolicy.clearSessionRules(scope.sessionId);
  clearRunReadFolders(ctx, scope.sessionId);
  endDryRun(ctx, scope.sessionId);
  // Staged (unsent) uploads and tool-lane images belong to the live chat only.
  void ctx.attachments.clearSession(scope.sessionId);
  void ctx.mediaService.cleanupSession(scope.sessionId);
  // An incognito chat ends with its scope: whatever it wrote goes now.
  if (scope.incognito) purgeIncognitoScope(ctx, scope, { runWasLive });
}

/** True while the scope is running or waits on the user (never disposed then). */
export function isScopeBusy(scope: SessionScope): boolean {
  const state = scope.store.getState();
  return Boolean(
    state.generating || state.isLoading || state.pendingPermission || state.pendingUserInput
  );
}

/**
 * A crash marker whose writer is gone: tell the user this chat's last run was
 * cut off. Markers live in the shared sessions directory, so a marker of a
 * peer process still running this chat (phone + Mac) is left alone.
 */
function surfaceInterruptedRun(ctx: GuiRuntimeContext, scope: SessionScope): void {
  if (!existsSync(scope.crashMarkerPath) || !crashMarkerIsStale(ctx, scope)) return;
  removeCrashMarker(scope);
  scope.store.applyNotice("run_interrupted", {});
}

function crashMarkerIsStale(ctx: GuiRuntimeContext, scope: SessionScope): boolean {
  let marker: { pid?: unknown; startedAt?: unknown };
  try {
    marker = JSON.parse(readFileSync(scope.crashMarkerPath, "utf8")) as typeof marker;
  } catch (error) {
    console.debug(`[gui-server] unreadable crash marker ${scope.sessionId}:`, error);
    return true;
  }
  if (typeof marker.pid === "number") return !processIsAlive(marker.pid);
  // Pre-pid marker: only one written before this process booted is stale.
  return typeof marker.startedAt !== "number" || marker.startedAt < ctx.bootStartedAt;
}

function removeCrashMarker(scope: SessionScope): void {
  if (!existsSync(scope.crashMarkerPath)) return;
  try {
    unlinkSync(scope.crashMarkerPath);
  } catch (error) {
    console.debug(`[gui-server] crash marker ${scope.sessionId} not removed:`, error);
  }
}

/** Crash marker while a run is live; run edges to the host (idle fork, idle disposal). */
function watchRunEdges(
  scope: SessionScope,
  internal: ScopeInternals,
  hooks: SessionScopeHooks
): () => void {
  let wasGenerating = scope.store.getState().generating;
  return scope.store.subscribe((state) => {
    if (state.generating && !wasGenerating) {
      internal.markerOwned = true;
      internal.ranHere = true;
      try {
        writeFileAtomic(
          scope.crashMarkerPath,
          JSON.stringify({ sessionId: scope.sessionId, startedAt: Date.now(), pid: process.pid })
        );
      } catch (error) {
        console.debug(`[gui-server] crash marker ${scope.sessionId} not written:`, error);
      }
      wasGenerating = true;
      hooks.onRunStarted(scope);
    } else if (!state.generating && wasGenerating) {
      removeCrashMarker(scope);
      internal.markerOwned = false;
      wasGenerating = false;
      hooks.onRunEnded(scope);
    }
  });
}

/** Persist once there is a user message (the first send), debounced per scope. */
function watchAutosave(
  ctx: GuiRuntimeContext,
  scope: SessionScope,
  state: ScopeInternals
): () => void {
  let lastSavedMessageCount = 0;
  return scope.store.subscribe((agentState) => {
    const count = agentState.messages.length;
    if (!agentState.messages.some((m) => m.role === "user") || count === lastSavedMessageCount) {
      return;
    }
    if (state.saveTimer) clearTimeout(state.saveTimer);
    state.saveTimer = setTimeout(() => {
      state.saveTimer = null;
      lastSavedMessageCount = scope.store.getState().messages.length;
      saveSessionScope(ctx, scope);
    }, SCOPE_SAVE_DEBOUNCE_MS);
    state.saveTimer.unref?.();
  });
}
