import os from "node:os";
import path from "node:path";
import { getGlobalConfigDirFromEnv } from "@mokun/core";
import {
  MediaService,
  ModelSelectionStore,
  configureConfigDirStores,
  disposeRuntimeProcessResources,
  listSessions,
  unknownErrorMessage,
  noteSuppressedError,
  pruneStaleCompileCaches,
  recoverInterruptedRestore
} from "@mokun/runtime";
import { ProjectContexts } from "./gui/project-context.js";
import { runStartupMigrations } from "./gui/migrations.js";
import { ensureChatProjectIndex } from "./gui/chat-project-index.js";
import { createAttachmentRegistry } from "./gui/attachment-wiring.js";
import { deleteLockfile } from "./gui/lockfile.js";
import {
  hardShutdown,
  installCrashGuards,
  registerHardShutdownHook,
  safeErrorMessage
} from "./gui/hard-shutdown.js";
import { runShutdown } from "./gui/runtime-shutdown.js";
import { startAgentAutomation } from "./gui/agent-runs/agent-automation.js";
import {
  createSpeechHost,
  IpcServer,
  loadMcpAllowedTools,
  protectSandboxLoopbackPort,
  startEventLoopLagMonitor
} from "@mokun/runtime";
import {
  createEmptyGuiRuntimeContext,
  type GuiRuntimeContext,
  type IpcPort
} from "./gui/gui-runtime-context.js";
import { bootstrapProviderAndSettings } from "./gui/provider-bootstrap.js";
import { bootstrapMemory } from "./gui/memory-bootstrap.js";
import { wireSharedAgentServices } from "./gui/wire-agent-controller.js";
import { setupMcpLifecycle } from "./gui/mcp-lifecycle.js";
import {
  openBootSession,
  setupCrossProcessSessionWatch,
  setupSessionLifecycle
} from "./gui/session-lifecycle.js";
import { installFocusedSessionView, SessionHost } from "./gui/session-host.js";
import { UnsavedSessionStash } from "./gui/unsaved-session-stash.js";
import { sweepOrphanedIncognitoChats } from "./gui/incognito-session-wiring.js";
import { processIsAlive } from "./gui/process-liveness.js";
import { setupSessionStorage } from "./gui/session-storage-wiring.js";
import { openPhoneListener } from "./gui/phone-listener.js";
import {
  installCodeActivityFeed,
  startCodeActivityPublisher
} from "./gui/code-session-activity.js";
import { createSettingsUpdater } from "./gui/settings-apply.js";
import { buildIpcServerDeps } from "./gui/build-ipc-server-deps.js";
import {
  acquireRuntimeLease,
  announceReady,
  beginBootLog,
  cleanupOnParentDeathOrSignal,
  resolveRuntimeIdentity
} from "./gui/boot-log.js";
import { startCodegraphForWorkspace } from "./gui/codegraph-manager.js";
import {
  startWorkspaceBoundary,
  toonDelimiterChar,
  wireWebSearch,
  wireWorkspaceSummaryRefresh,
  wireWorkspaceSummaryState
} from "./gui/runtime-boot-wiring.js";
import { createServingProbeCaches, wireModelCatalog } from "./gui/model-catalog-wiring.js";

// ── Server entry point ────────────────────────────────────────────────────────

export interface GuiServerOptions {
  /** Workspace root (defaults to process.cwd() for backward compatibility). */
  workspace?: string;
  /** Port to listen on. 0 = OS-assigned free port (default). */
  port?: number;
}

export {
  loadGlobalAllowedCommands,
  saveGlobalAllowedCommands,
  resolveAllowedCommandsForSettingsUpdate,
  isShellCommandAllowed,
  splitShellCommandSegments,
  suggestShellCommandAllowPrefixes
} from "@mokun/runtime";

/** What a booted runtime hands its front end (the GUI server or `mokun exec`). */
export interface RuntimeBoot {
  ctx: GuiRuntimeContext;
  requestedPort: number;
  startProviderProbes: () => void;
  stopKnowledgeFreshnessSync: () => void;
}

/** IPC stand-in for a runtime without clients (`mokun exec`): broadcasts go nowhere. */
const HEADLESS_IPC: IpcPort = {
  broadcastState: () => {},
  scheduleStateBroadcast: () => {},
  broadcastError: () => {},
  broadcastSessionListUpdated: () => {},
  refocusSession: () => {},
  getAuthToken: () => "",
  stop: () => {}
};

/**
 * Before any store opens: undo a restore a crash cut short, so a database is
 * never opened half swapped. A failed rollback leaves its journal for the next
 * start and must not stop the app. The bytecode caches of Node builds the app
 * does not ship are cleared in the background.
 */
async function prepareConfigDir(configDir: string): Promise<void> {
  try {
    await recoverInterruptedRestore(configDir);
  } catch (error) {
    noteSuppressedError("gui-server.recoverInterruptedRestore", error, "best-effort");
  }
  configureConfigDirStores(configDir);
  void pruneStaleCompileCaches(configDir);
}

/**
 * The one composition root: settings, provider,
 * sessions, MCP, skills, hooks, memory, checkpoints, web. The GUI server adds
 * IPC + lease on top; headless (`mokun exec`) adds a single run and never
 * reaps another runtime, writes a lease, or moves the GUI's active session.
 */
export async function bootRuntime(
  opts: GuiServerOptions = {},
  mode: { headless?: boolean; dangerouslySkipSandbox?: boolean } = {}
): Promise<RuntimeBoot> {
  const ctx: GuiRuntimeContext = createEmptyGuiRuntimeContext();
  if (mode.headless) {
    ctx.ipcServer = HEADLESS_IPC;
    // Run-level policy, read by every sandbox re-apply (`shell-sandbox-wiring.ts`).
    ctx.headlessRun = { dangerouslySkipSandbox: mode.dangerouslySkipSandbox === true };
  }

  ctx.workspaceRoot = opts.workspace ?? process.cwd();
  const requestedPort = opts.port ?? 0;
  ctx.guiMode = process.env.MOKUN_GUI_MODE === "chat" ? "chat" : "code";
  ctx.isChatMode = ctx.guiMode === "chat";
  ctx.bootStartedAt = beginBootLog(ctx.guiMode, mode.headless === true);
  console.error(`[gui-server] boot started workspace=${ctx.workspaceRoot} mode=${ctx.guiMode}`);

  ({ workspaceHash: ctx.workspaceHash, buildHash: ctx.buildHash } = resolveRuntimeIdentity(
    ctx.workspaceRoot,
    !mode.headless
  ));

  ctx.configDir = getGlobalConfigDirFromEnv({ homeDir: os.homedir() });

  // Learned token calibration and deadlines, and the accepted git control
  // fingerprint (the user's consent), all resume after a restart.
  await prepareConfigDir(ctx.configDir);

  installCodeActivityFeed(ctx);

  // Run one-time idempotent migrations (non-fatal, fire-and-forget).
  void (async () => {
    // One process walks the known folders: the app's chat runtime.
    const sessionRoots =
      ctx.isChatMode && !mode.headless
        ? listSessions().flatMap((s) => (s.workspaceRoot ? [s.workspaceRoot] : []))
        : undefined;
    await runStartupMigrations({
      configDir: ctx.configDir,
      ...(sessionRoots ? { sessionRoots } : {})
    });
  })().catch((e: unknown) => {
    console.error("[gui-server] Startup migrations failed (non-fatal):", e);
  });

  // The shared chat space entry must exist before any client lists projects.
  try {
    ensureChatProjectIndex(ctx.configDir);
  } catch (e) {
    console.error("[gui-server] Chat project index check failed (non-fatal):", e);
  }

  ctx.selectionStore = new ModelSelectionStore(
    path.join(ctx.configDir, "model-selection.json"),
    process.env.MOKUN_DEFAULT_MODEL ?? ""
  );

  ctx.mcpAllowedTools = loadMcpAllowedTools(ctx.configDir);
  const currentSelection = await ctx.selectionStore.load();

  installCrashGuards();

  await bootstrapProviderAndSettings(ctx);
  // One context per project this runtime serves (the process root's first):
  // summary parts, grants, knowledge sources, memory scope (`project-context.ts`).
  // Persistent memory: always in projects and code workspaces; the general
  // Mokun Chat space only after the user opted in (`memoryEnabledFor`).
  ctx.projects = new ProjectContexts(ctx, ctx.workspaceRoot);
  // Resolve `ctx.sessionsDir` as soon as settings exist: the agent controller
  // (usage ledger, trace recorder) and IPC deps capture it at wire time.
  setupSessionStorage(ctx);

  // ── Sessions ──────────────────────────────────────────────────────────
  // Every live conversation is a scope of the host; `ctx.sessionId`,
  // `ctx.store`, … become read-only views of the focused one. The boot
  // session is opened once the shared services below exist.
  installFocusedSessionView(ctx, new SessionHost(ctx));
  ctx.unsavedSessions = new UnsavedSessionStash();
  ctx.pendingWorktreeBySession = new Map();

  ctx.mediaService = new MediaService(ctx.configDir, ctx.workspaceRoot);
  ctx.attachments = createAttachmentRegistry(ctx);
  ctx.speech = createSpeechHost();

  wireWebSearch(ctx);

  wireWorkspaceSummaryState(ctx, currentSelection.defaultModel);
  ctx.memoryService = undefined;
  ctx.memoryInjector = undefined;

  createServingProbeCaches(ctx);
  wireWorkspaceSummaryRefresh(ctx);
  ctx.toonDelimiterChar = toonDelimiterChar(ctx);

  // Provider-touching startup work is deferred until a UI client connects.
  // MCP/CodeGraph stay colder still — first sendMessage (or MCP settings edit)
  // calls ensureMcpReady so connect stays light.
  const startProviderProbes = wireModelCatalog(ctx);
  startWorkspaceBoundary(ctx);

  const { stopKnowledgeFreshnessSync } = bootstrapMemory(ctx);

  wireSharedAgentServices(ctx);
  setupMcpLifecycle(ctx);

  void ctx.docsyncController.init().catch((err) => {
    console.error("[gui-server] DocSync init failed (continuing without it):", err);
  });

  setupSessionLifecycle(ctx);
  // Before any chat goes live: incognito chats a crash left behind are purged.
  sweepOrphanedIncognitoChats(ctx, processIsAlive);
  return { ctx, requestedPort, startProviderProbes, stopKnowledgeFreshnessSync };
}

/**
 * Acquire the lease (atomic) with the fields a peer needs for an authenticated /health
 * handshake, then keep its heartbeat fresh so a boot never mistakes this live session for an
 * orphan. Whoever writes the lease removes it on a hard kill — inert boots included.
 */
function acquireLease(
  ctx: GuiRuntimeContext,
  ipcServer: IpcServer,
  port: number,
  phoneListener: { port: number; token: string } | null
): () => void {
  const stopHeartbeat = acquireRuntimeLease(ctx.workspaceHash, ctx.guiMode, port, {
    authToken: ipcServer.getAuthToken(),
    buildHash: ctx.buildHash,
    ...(phoneListener
      ? { companionListener: { port: phoneListener.port, token: phoneListener.token } }
      : {})
  });
  if (phoneListener && ctx.guiMode === "code") {
    registerHardShutdownHook(startCodeActivityPublisher(ctx));
  }
  return stopHeartbeat;
}

export async function runGuiServer(opts: GuiServerOptions = {}): Promise<void> {
  // Before boot: store opens and restores are among the stalls it attributes.
  const stopEventLoopLagMonitor = startEventLoopLagMonitor();
  const { ctx, requestedPort, startProviderProbes, stopKnowledgeFreshnessSync } =
    await bootRuntime(opts);
  openBootSession(ctx);
  if (ctx.availableModels.length === 0) {
    ctx.availableModels = [ctx.store.getState().activeModel].filter((id) => id.length > 0);
  }

  const settingsUpdater = createSettingsUpdater(ctx);

  const ipcServer = new IpcServer(
    buildIpcServerDeps(ctx, { startProviderProbes, settingsUpdater }),
    requestedPort
  );
  ctx.ipcServer = ipcServer;
  // Focus is not a run: the wire follows the focused store, other chats keep going.
  ctx.sessionHost.onFocusChange(() => ipcServer.refocusSession());

  // ── Error reporting helper ──────────────────────────────────────────
  // Categories stay free-form strings owned by call sites (provider, mcp, …);
  // normalize unknown → message through the shared helper.
  ctx.reportError = (category: string, err: unknown): void => {
    const message = unknownErrorMessage(err);
    console.error(`[gui-server] [${category}] ${message}`);
    ipcServer.broadcastError(category, message);
  };

  // A port that cannot be bound is fatal and says why: the half-booted host
  // would otherwise sit on its timers and watchers with no server.
  const actualPort = await ipcServer
    .start()
    .catch((error: unknown) =>
      hardShutdown(`IPC server failed to listen: ${safeErrorMessage(error)}`, 1)
    );
  // The runtime's own IPC port is never reachable from a sandboxed shell.
  protectSandboxLoopbackPort(actualPort);

  setupCrossProcessSessionWatch(ctx, ctx.sessionsDir);

  // The chat runtime and a code runtime also open the phone's listener; its port and token ride the lease.
  const phoneListener = await openPhoneListener(ctx, ipcServer, startProviderProbes);
  const stopLeaseHeartbeat = acquireLease(ctx, ipcServer, actualPort, phoneListener);

  // `console.log` in runtime/src is reserved for the hardening CLIs that run
  // standalone — never for code reachable from `gui run`.
  announceReady(actualPort, ipcServer.getAuthToken(), ctx.buildHash);
  console.error(`[gui-server] ready port=${actualPort} boot_ms=${Date.now() - ctx.bootStartedAt}`);

  // ── CodeGraph: auto-init + live sync ──────────────────────────────────
  // Keep this to code workspaces. Chat projects can attach large read-only
  // roots; eagerly indexing and watching each one on startup makes opening chats
  // CPU-heavy and delays the first render.
  const stopCodegraphSync = ctx.isChatMode ? null : startCodegraphForWorkspace(ctx.workspaceRoot);

  // Schedules and folder triggers of agents: chat runtime only, one per config dir.
  const stopAgentAutomation = startAgentAutomation(ctx);
  registerHardShutdownHook(stopAgentAutomation);

  let stopParentWatchdog: () => void = () => {};

  let cleaningUp = false;
  const cleanup = async (exitCode = 0) => {
    if (cleaningUp) return;
    cleaningUp = true;
    // Stop every in-flight run (and save every live chat), then the runtime's
    // process-wide pools (background shell tasks, watchers of every root, warm
    // Chromium) so nothing keeps burning CPU after we exit.
    await runShutdown(exitCode, [
      [
        ["sessions", () => ctx.sessionHost.shutdown()],
        ["speech", () => ctx.speech?.dispose()],
        ["knowledge-sync", stopKnowledgeFreshnessSync],
        ["parent-watchdog", () => stopParentWatchdog()],
        ["event-loop-lag", stopEventLoopLagMonitor],
        ["lease-heartbeat", stopLeaseHeartbeat],
        ["lockfile", () => deleteLockfile(ctx.workspaceHash, ctx.guiMode)],
        ["codegraph", () => stopCodegraphSync?.()],
        ["agent-automation", stopAgentAutomation],
        ["ipc", () => ipcServer.stop()],
        ["phone-listener", () => phoneListener?.stop()]
      ],
      // Pools are released synchronously on call; only Chromium/MCP closes are awaited.
      [
        [
          "process-resources",
          async () => {
            await disposeRuntimeProcessResources();
          }
        ],
        ["mcp", () => ctx.mcpStacks.shutdown()]
      ],
      [
        ["memory", () => ctx.memoryService?.close()],
        ["project-knowledge", () => ctx.projectKnowledgeIndex?.close()],
        ["docsync", () => ctx.docsyncController.close()]
      ]
    ]);
  };

  // ── Parent-death watchdog ─────────────────────────────────────────────
  // If the Swift app is killed abruptly (Xcode Stop = SIGKILL, Force-Quit, a
  // crash), applicationWillTerminate never fires and we'd be orphaned to
  // launchd, spinning the CPU forever. Prefer graceful cleanup; hardShutdown
  // is the fallback if async teardown hangs in a broken event loop.
  stopParentWatchdog = cleanupOnParentDeathOrSignal(cleanup, () => {
    try {
      process.stderr.write("[gui-server] parent process gone — shutting down (orphan watchdog).\n");
    } catch (error) {
      noteSuppressedError("gui-server.runGuiServer", error);
    }
  });
}
