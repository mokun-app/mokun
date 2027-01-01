// ── Session scope ──────────────────────────────────────────────────────────
// One live conversation of this runtime: its store, controller, builtin
// executor binding, checkpoint + repair handles, skill / memory views, pins,
// working folder, project attribution, crash marker and autosave. Several
// scopes of one project run at the same time (`SessionHost` owns them);
// every per-session closure captures ITS scope — never `ctx.sessionId` /
// `ctx.store` / `ctx.agentController`, which name only the focused one.
import { existsSync } from "node:fs";
import { endDryRun } from "@mokun/runtime";
import { clearRunReadFolders } from "@mokun/runtime";
import {
  raiseSessionEnd,
  sessionEndReasonOf,
  watchWaitingOnUser,
  type SessionEndReason
} from "./session-hook-events.js";
import {
  AgentStore,
  CheckpointManager,
  CodeRepairSession,
  surfaceStorageEvents,
  toProviderHistoryMessages,
  keepSessionScratch,
  removeSessionScratch,
  unregisterActiveSessionWriteScope,
  AnalysisKernelHost,
  DebugSessionHost,
  BrowserPaneBaselines,
  BrowserPaneHost,
  captureBaselinesOnFirstWrite,
  refreshPageAfterRuns,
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

import type { ChromeBrowserPaneSlot } from "./chrome-browser-pane.js";
import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import { buildSessionController } from "./wire-agent-controller.js";
import { createBoundExecuteBuiltinTool } from "./wire-builtin-tool-executor.js";
import {
  applyContextWindowMeter,
  refreshContextWindowMeter,
  watchContextWindowMeter
} from "@mokun/runtime";
import {
  applySessionWorktreeBinding,
  getEffectiveWorkspaceRoot
} from "./session-worktree-wiring.js";
import { restoreSessionPinsFromRecord } from "./session-pins-wiring.js";
import { purgeIncognitoScope, registerIncognitoScope } from "./incognito-session-wiring.js";
import { applyProjectToScope } from "@mokun/runtime";
import { bindScopeSkills } from "@mokun/runtime";
import { hydrateContextEpochFromSession, saveSessionScope } from "./session-persist.js";
import {
  removeCrashMarker,
  surfaceInterruptedRun,
  watchRunEdges,
  type ScopeRunState
} from "./session-crash-marker.js";
import { createScopeSeed, createScopeStore, type Mutable } from "./session-scope-seed.js";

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
  /** The program this conversation has in the debugger, if any. */
  readonly debugSessions: DebugSessionHost;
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
  /** The stored revision this process last loaded, adopted or wrote; null = never on disk for it. */
  syncedRevision: string | null;
  /** The transcript as of `syncedRevision` (`saveSessionScope` never writes it over a peer's newer one). */
  syncedMessages: StoreMessage[] | null;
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
  /** The stored revision `record` was read at or after. */
  recordRevision?: string | null;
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

interface ScopeInternals extends ScopeRunState {
  disposers: Array<() => void>;
  saveTimer: ReturnType<typeof setTimeout> | null;
}

const internals = new WeakMap<SessionScope, ScopeInternals>();

/** The per-session handles that close over the scope: checkpoints, repair, executor, controller. */
function attachScopeHandles(
  ctx: GuiRuntimeContext,
  scope: Mutable<SessionScope>,
  incognito: boolean
): void {
  const checkpointManager = new CheckpointManager(
    getEffectiveWorkspaceRoot(ctx, scope),
    scope.sessionId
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
}

/** Hand the fresh controller the chat's history and surface what a last run left behind. */
function restoreScopeHistory(
  ctx: GuiRuntimeContext,
  scope: SessionScope,
  init: SessionScopeInit
): void {
  const { store } = scope;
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
}

/** Everything that follows the scope's store while it lives. */
function subscribeScope(
  ctx: GuiRuntimeContext,
  scope: SessionScope,
  hooks: SessionScopeHooks
): void {
  const { store } = scope;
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
    refreshPageAfterRuns({
      sessionId: scope.sessionId,
      store: scope.store,
      pane: scope.browserPane,
      checkpoints: () => scope.checkpointManager
    }),
    watchAutosave(ctx, scope, state),
    watchContextWindowMeter(ctx, store),
    watchWaitingOnUser(scope)
  );
}

/** Build a live scope: store, handles, views, controller (history restored), subscriptions. */
export function createSessionScope(
  ctx: GuiRuntimeContext,
  init: SessionScopeInit,
  hooks: SessionScopeHooks
): SessionScope {
  // A saved chat is never incognito; incognito is a chat-mode capability.
  const incognito = init.incognito === true && init.record === null && ctx.isChatMode;
  const store = createScopeStore(ctx, init, incognito);

  // Warm before the first prepare latches whether the tool offers the user's own Chrome.
  sharedExtensionProbe().warm();
  const scope = createScopeSeed(ctx, init, store, incognito) as Mutable<SessionScope>;
  restoreSessionPinsFromRecord(ctx, scope, init.record);
  if (incognito) registerIncognitoScope(ctx, scope);
  // Its project's structural skills and memory scope (chat: one runtime,
  // several projects); re-applied whenever that project's context is rebuilt.
  bindScopeSkills(ctx, scope);
  applyProjectToScope(ctx, scope);
  attachScopeHandles(ctx, scope, incognito);
  restoreScopeHistory(ctx, scope, init);
  subscribeScope(ctx, scope, hooks);
  return scope;
}

/**
 * Tear a scope down. The caller decided it may go (idle, deleted, shutdown);
 * a run still going is cancelled first. `save: false` for a deleted chat.
 */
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
  // Quitting cuts the run off like a crash does: the chat says so, and offers to go on.
  if (live.generating && options.save) scope.store.applyNotice("run_interrupted", {});
  if (options.save) scope.controller.settlePassiveQueue();
  if (state.saveTimer) clearTimeout(state.saveTimer);
  for (const dispose of state.disposers) dispose();
  if (options.save) saveSessionScope(ctx, scope);
  // Never saved (no user message yet): keep what the user set on it for a
  // reopen; a deleted chat leaves nothing behind.
  const unsaved = !scope.store.getState().messages.some((m) => m.role === "user");
  if (options.save && unsaved && !scope.incognito) {
    ctx.unsavedSessions.keep({ ...scope, approvalMode: live.approvalMode });
  } else ctx.unsavedSessions.forget(scope.sessionId);
  // Only our own marker: a peer process may be running this chat right now,
  // and its marker says so — then the scratch folder is not ours to clear.
  const peerRunning = !state.markerOwned && existsSync(scope.crashMarkerPath);
  if (state.markerOwned) removeCrashMarker(scope);
  if (state.ranHere && !peerRunning) {
    const root = scope.checkpointManager.workspaceRoot;
    if (endReason || scope.incognito) removeSessionScratch(root, scope.sessionId);
    else keepSessionScratch(root, scope.sessionId, () => existsSync(scope.crashMarkerPath));
  }
  ctx.speech?.stopTalk(scope.sessionId);
  scope.skillService.release();
  scope.memoryInjector?.release();
  scope.analysisKernels.dispose();
  scope.debugSessions.dispose();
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
