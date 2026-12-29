// ── What a session scope starts with ───────────────────────────────────────
// The store of one conversation and the handles that do not close over the
// finished scope: views, grants, kernel, browser panes.
import { mkdirSync } from "node:fs";
import path from "node:path";
import {
  AgentStore,
  appScopedState,
  createSessionShellGrants,
  getSessionsDir,
  loadProjectSandboxGrants,
  saveProjectSandboxGrants,
  AnalysisKernelHost,
  DebugSessionHost,
  BrowserPaneHost,
  browserPaneDownloadFolder,
  createRecentPagesStore,
  parseApprovalMode,
  resolveBrowserSearchTemplate,
  sessionStoredRevision
} from "@mokun/runtime";
import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import { createChromeBrowserPaneSlot } from "./chrome-browser-pane.js";
import { browserPaneCookieJar, workbenchHub } from "./workbench-wiring.js";
import { chatProjectRootFor, getEffectiveWorkspaceRoot } from "./session-worktree-wiring.js";
import { resolveWorkingFolder } from "./session-persist.js";
import type { SessionScope, SessionScopeInit } from "./session-scope.js";

export type Mutable<T> = { -readonly [K in keyof T]: T[K] };

/** The handles the executor, controller and checkpoint manager close over are attached after construction. */
type ScopeSeed = Omit<
  Mutable<SessionScope>,
  "controller" | "executeBuiltinTool" | "checkpointManager" | "codeRepairSession"
>;

function mcpCountersOf(
  ctx: GuiRuntimeContext,
  workspaceOverride: string | null
): { mcpConnected: number; mcpTotal: number } {
  const stack = ctx.mcpStacks.peekFor({ workspaceOverride });
  return { mcpConnected: stack?.connected.length ?? 0, mcpTotal: stack?.total ?? 0 };
}

/** The new scope's store: app fields, the chat's pick and its restored transcript. */
export function createScopeStore(
  ctx: GuiRuntimeContext,
  init: SessionScopeInit,
  incognito: boolean
): AgentStore {
  const approvalMode = init.record
    ? parseApprovalMode(init.record.approvalMode)
    : ctx.unsavedSessions.peek(init.sessionId)?.approvalMode;
  const store = new AgentStore({
    providerHealth: "healthy",
    ...(init.appState ? appScopedState(init.appState) : {}),
    // The counters are the project's own, not the focused chat's.
    ...mcpCountersOf(ctx, init.workspaceOverride),
    sessionId: init.sessionId,
    activeModel: init.modelPick.model,
    activeProvider: init.modelPick.provider,
    ...(init.record?.chatThinkingMode ? { chatThinkingMode: init.record.chatThinkingMode } : {}),
    ...(approvalMode ? { approvalMode } : {}),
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
  return store;
}

/**
 * Assembled in place: the executor and controller close over the scope and
 * only read their handles at call time, after construction finished.
 */
export function createScopeSeed(
  ctx: GuiRuntimeContext,
  init: SessionScopeInit,
  store: AgentStore,
  incognito: boolean
): ScopeSeed {
  const crashMarkerDir = getSessionsDir();
  mkdirSync(crashMarkerDir, { recursive: true });
  return {
    sessionId: init.sessionId,
    store,
    workspaceOverride: init.workspaceOverride,
    // Watched / indexed once the host made the scope live (`SessionHost.open`).
    workingFolder: resolveWorkingFolder(ctx, init.sessionId, init.record),
    pins: { chatMcpServers: [] },
    syncedRevision: init.record
      ? (init.recordRevision ?? sessionStoredRevision(init.sessionId))
      : null,
    syncedMessages: init.record ? store.getState().messages : null,
    dirty: false,
    crashMarkerPath: path.join(crashMarkerDir, `.crash-marker-${init.sessionId}`),
    incognito,
    skillService: ctx.skillService.forSession(),
    memoryInjector: ctx.memoryInjector?.forSession(),
    hookRunner: ctx.hookRunner?.forSession() ?? null,
    analysisKernels: new AnalysisKernelHost(),
    debugSessions: new DebugSessionHost(),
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
}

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
