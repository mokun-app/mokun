import {
  MediaService,
  disposeRuntimeProcessResources,
  unknownErrorMessage,
  noteSuppressedError
} from "@mokun/runtime";
import { ProjectContexts } from "@mokun/runtime";
import { createAttachmentRegistry } from "./gui/attachment-wiring.js";
import { deleteLockfile } from "@mokun/runtime";
import {
  hardShutdown,
  installCrashGuards,
  registerHardShutdownHook,
  safeErrorMessage
} from "./gui/hard-shutdown.js";
import { runShutdown } from "./gui/runtime-shutdown.js";
import { startAgentAutomation } from "@mokun/runtime";
import {
  createSpeechHost,
  IpcServer,
  protectSandboxLoopbackPort,
  startEventLoopLagMonitor,
  type RuntimeLifetime
} from "@mokun/runtime";
import { createEmptyGuiRuntimeContext, type GuiRuntimeContext } from "./gui/gui-runtime-context.js";
import { bootstrapProviderAndSettings } from "./gui/provider-bootstrap.js";
import { bootstrapMemory } from "./gui/memory-bootstrap.js";
import { wireSharedAgentServices } from "./gui/wire-agent-controller.js";
import { setupMcpLifecycle } from "./gui/mcp-lifecycle.js";
import { openBootSession } from "./gui/chat-project-open.js";
import { setupSessionLifecycle } from "./gui/session-lifecycle.js";
import { setupCrossProcessSessionWatch } from "./gui/session-store-watch.js";
import { installFocusedSessionView, SessionHost } from "./gui/session-host.js";
import { UnsavedSessionStash } from "./gui/unsaved-session-stash.js";
import { sweepOrphanedIncognitoChats } from "./gui/incognito-session-wiring.js";
import { processIsAlive } from "@mokun/runtime";
import { setupSessionStorage } from "./gui/session-storage-wiring.js";
import { openPhoneListener } from "./gui/phone-listener.js";
import { claimBootFolder, EXIT_RUNTIME_TAKEN } from "./gui/boot-claim.js";
import { createGuiRuntimeLifecycle, type GuiRuntimeLifecycle } from "./gui/runtime-lifecycle.js";
import { startCodeActivityPublisher } from "./gui/code-session-activity.js";
import { createSettingsUpdater } from "./gui/settings-apply.js";
import { buildIpcServerDeps } from "./gui/build-ipc-server-deps.js";
import { localViews } from "./gui/client-views.js";
import {
  acquireRuntimeLease,
  announceReady,
  cleanupOnParentDeathOrSignal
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
import { identifyRuntime, loadConfigDirState, prepareConfigDir } from "./gui/boot-identity.js";
import { installTerminalCommand } from "./gui/terminal-command.js";

// ── Server entry point ────────────────────────────────────────────────────────

export interface GuiServerOptions {
  /** Workspace root (defaults to process.cwd() for backward compatibility). */
  workspace?: string;
  /** Port to listen on. 0 = OS-assigned free port (default). */
  port?: number;
  /** `clients`: started detached for whoever attaches (`runtime serve`); default `owned`. */
  lifetime?: RuntimeLifetime;
}

export {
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

/**
 * The session host and the services a chat scope is built from, up to the
 * workspace summary. `ctx.sessionId`, `ctx.store`, … become read-only views of
 * the focused scope.
 */
function createSessionServices(ctx: GuiRuntimeContext, defaultModel: string): void {
  // Every live conversation is a scope of the host. The boot session is opened
  // once the shared services exist.
  installFocusedSessionView(ctx, new SessionHost(ctx));
  ctx.unsavedSessions = new UnsavedSessionStash();
  ctx.pendingWorktreeBySession = new Map();

  ctx.mediaService = new MediaService(ctx.configDir, ctx.workspaceRoot);
  ctx.attachments = createAttachmentRegistry(ctx);
  ctx.speech = createSpeechHost();

  wireWebSearch(ctx);

  wireWorkspaceSummaryState(ctx, defaultModel);
  ctx.memoryService = undefined;
  ctx.memoryInjector = undefined;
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
  const { requestedPort } = await identifyRuntime(ctx, opts, mode);

  // Learned token calibration and deadlines, and the accepted git control
  // fingerprint (the user's consent), all resume after a restart.
  await prepareConfigDir(ctx.configDir);

  const currentSelection = await loadConfigDirState(ctx);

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

  createSessionServices(ctx, currentSelection.defaultModel);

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
  lifecycle: GuiRuntimeLifecycle,
  ipcServer: IpcServer,
  port: number,
  phoneListener: { port: number; token: string } | null
): () => void {
  const stopHeartbeat = acquireRuntimeLease(ctx.workspaceHash, ctx.guiMode, port, {
    ...lifecycle.leaseFacts(),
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

/** Categories stay free-form strings owned by call sites (provider, mcp, …). */
function wireErrorReporting(ctx: GuiRuntimeContext, ipcServer: IpcServer): void {
  // Normalize unknown → message through the shared helper.
  ctx.reportError = (category: string, err: unknown): void => {
    const message = unknownErrorMessage(err);
    console.error(`[gui-server] [${category}] ${message}`);
    ipcServer.broadcastError(category, message);
  };
}

/** Bind the IPC server and fence its port off from sandboxed shells. */
async function listenOnLoopback(ipcServer: IpcServer): Promise<number> {
  // A port that cannot be bound is fatal and says why: the half-booted host
  // would otherwise sit on its timers and watchers with no server.
  const actualPort = await ipcServer
    .start()
    .catch((error: unknown) =>
      hardShutdown(`IPC server failed to listen: ${safeErrorMessage(error)}`, 1)
    );
  // The runtime's own IPC port is never reachable from a sandboxed shell.
  protectSandboxLoopbackPort(actualPort);
  return actualPort;
}

/** What a GUI server started on top of its booted runtime and has to stop again. */
interface GuiServerParts {
  stopKnowledgeFreshnessSync: () => void;
  stopParentWatchdog: () => void;
  stopEventLoopLagMonitor: () => void;
  stopLeaseHeartbeat: () => void;
  stopCodegraphSync: (() => void) | null;
  stopAgentAutomation: () => void;
  ipcServer: IpcServer;
  phoneListener: Awaited<ReturnType<typeof openPhoneListener>>;
  lifecycle: Pick<GuiRuntimeLifecycle, "closing">;
}

/** The one graceful shutdown: every run, watcher and pool, then exit; later calls do nothing. */
function createGracefulCleanup(
  ctx: GuiRuntimeContext,
  parts: GuiServerParts
): (exitCode?: number) => Promise<void> {
  const {
    stopKnowledgeFreshnessSync,
    stopParentWatchdog,
    stopEventLoopLagMonitor,
    stopLeaseHeartbeat,
    stopCodegraphSync,
    stopAgentAutomation,
    ipcServer,
    phoneListener,
    lifecycle
  } = parts;
  let cleaningUp = false;
  const cleanup = async (exitCode = 0) => {
    if (cleaningUp) return;
    cleaningUp = true;
    // From this turn on requests are refused; the listeners close after the teardown.
    lifecycle.closing();
    ipcServer.quiesce();
    phoneListener?.server.quiesce();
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
        ["agent-automation", stopAgentAutomation]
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
      ],
      [
        ["ipc", () => ipcServer.stop()],
        ["phone-listener", () => phoneListener?.stop()]
      ]
    ]);
  };
  return cleanup;
}

/**
 * How this runtime ends: a signal, its starter going away while nobody else is connected,
 * or (shared) nothing needing it any more.
 */
function stopWhenUnneeded(
  ctx: GuiRuntimeContext,
  lifecycle: GuiRuntimeLifecycle,
  parts: Omit<GuiServerParts, "stopParentWatchdog" | "lifecycle">
): void {
  let stopParentWatchdog: () => void = () => {};
  const cleanup = createGracefulCleanup(ctx, {
    ...parts,
    lifecycle,
    stopParentWatchdog: () => stopParentWatchdog()
  });
  lifecycle.attach([parts.ipcServer, parts.phoneListener?.server], () => void cleanup(0));

  // ── Parent-death watchdog ─────────────────────────────────────────────
  // If the Swift app is killed abruptly (Xcode Stop = SIGKILL, Force-Quit, a
  // crash), applicationWillTerminate never fires and we'd be orphaned to
  // launchd, spinning the CPU forever. Prefer graceful cleanup; hardShutdown
  // is the fallback if async teardown hangs in a broken event loop.
  stopParentWatchdog = cleanupOnParentDeathOrSignal(
    cleanup,
    () => {
      try {
        process.stderr.write(
          "[gui-server] parent process gone — shutting down (orphan watchdog).\n"
        );
      } catch (error) {
        noteSuppressedError("gui-server.runGuiServer", error);
      }
    },
    { keepsRunning: () => lifecycle.keepsRunning() }
  );
}

/** Boots and serves; the returned status is non-zero when the start was refused. */
export async function runGuiServer(opts: GuiServerOptions = {}): Promise<number> {
  const releaseBootLock = await claimBootFolder(opts.workspace ?? process.cwd());
  if (!releaseBootLock) return EXIT_RUNTIME_TAKEN;
  // Before boot: store opens and restores are among the stalls it attributes.
  const stopEventLoopLagMonitor = startEventLoopLagMonitor();
  const { ctx, requestedPort, startProviderProbes, stopKnowledgeFreshnessSync } =
    await bootRuntime(opts);
  openBootSession(ctx);
  if (ctx.availableModels.length === 0) {
    ctx.availableModels = [ctx.store.getState().activeModel].filter((id) => id.length > 0);
  }

  const settingsUpdater = createSettingsUpdater(ctx);
  const lifecycle = createGuiRuntimeLifecycle(ctx, opts.lifetime);
  ctx.runtimeLifecycle = lifecycle;

  const ipcServer = new IpcServer(
    buildIpcServerDeps(ctx, { startProviderProbes, settingsUpdater }),
    requestedPort,
    { openView: localViews(ctx, { startProviderProbes }) }
  );
  ctx.ipcServer = ipcServer;
  // Focus is not a run: the wire follows the focused store, other chats keep going.
  ctx.sessionHost.onFocusChange(() => ipcServer.refocusSession());

  wireErrorReporting(ctx, ipcServer);

  const actualPort = await listenOnLoopback(ipcServer);

  setupCrossProcessSessionWatch(ctx, ctx.sessionsDir);

  // The chat runtime and a code runtime also open the phone's listener; its port and token ride the lease.
  const phoneListener = await openPhoneListener(ctx, ipcServer, startProviderProbes);
  const stopLeaseHeartbeat = acquireLease(ctx, lifecycle, ipcServer, actualPort, phoneListener);
  releaseBootLock();

  // `console.log` in runtime/src is reserved for the hardening CLIs that run
  // standalone — never for code reachable from `gui run`.
  // A shared runtime's stdout is its log file: the token stays in the lease.
  if (opts.lifetime !== "clients") {
    announceReady(actualPort, ipcServer.getAuthToken(), ctx.buildHash);
  }
  console.error(`[gui-server] ready port=${actualPort} boot_ms=${Date.now() - ctx.bootStartedAt}`);
  setImmediate(installTerminalCommand);

  // ── CodeGraph: auto-init + live sync ──────────────────────────────────
  // Keep this to code workspaces. Chat projects can attach large read-only
  // roots; eagerly indexing and watching each one on startup makes opening chats
  // CPU-heavy and delays the first render.
  const stopCodegraphSync = ctx.isChatMode ? null : startCodegraphForWorkspace(ctx.workspaceRoot);

  // Schedules and folder triggers of agents: chat runtime only, one per config dir.
  const stopAgentAutomation = startAgentAutomation(ctx);
  registerHardShutdownHook(stopAgentAutomation);

  stopWhenUnneeded(ctx, lifecycle, {
    stopKnowledgeFreshnessSync,
    stopEventLoopLagMonitor,
    stopLeaseHeartbeat,
    stopCodegraphSync,
    stopAgentAutomation,
    ipcServer,
    phoneListener
  });
  return 0;
}
