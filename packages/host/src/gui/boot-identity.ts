// ── What a boot knows before any service exists ────────────────────────────
// The runtime's identity (mode, workspace, build, config dir) and what the
// config dir holds before the provider is built.
import os from "node:os";
import path from "node:path";
import { getGlobalConfigDirFromEnv } from "@mokun/core";
import {
  ModelSelectionStore,
  configureConfigDirStores,
  noteSuppressedError,
  pruneStaleCompileCaches,
  recoverInterruptedRestore,
  loadMcpAllowedTools,
  focusedProject,
  runStartupMigrations,
  ensureChatProjectIndex
} from "@mokun/runtime";
import type { GuiServerOptions } from "../gui-server.js";
import { beginBootLog, resolveRuntimeIdentity } from "./boot-log.js";
import { installCodeActivityFeed } from "./code-session-activity.js";
import type { GuiRuntimeContext, IpcPort } from "./gui-runtime-context.js";
import { modelEndpoints } from "./model-endpoints.js";
import { runSessionsOf } from "./run-sessions.js";
import { createSettingsUpdater } from "./settings-apply.js";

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
export async function prepareConfigDir(configDir: string): Promise<void> {
  try {
    await recoverInterruptedRestore(configDir);
  } catch (error) {
    noteSuppressedError("boot-identity.recoverInterruptedRestore", error, "best-effort");
  }
  configureConfigDirStores(configDir);
  void pruneStaleCompileCaches(configDir);
}

/** What the runtime is and where it lives: mode, workspace, build identity, config dir. */
export async function identifyRuntime(
  ctx: GuiRuntimeContext,
  opts: GuiServerOptions,
  mode: { headless?: boolean; dangerouslySkipSandbox?: boolean }
): Promise<{ requestedPort: number }> {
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

  ({ workspaceHash: ctx.workspaceHash, buildHash: ctx.buildHash } = await resolveRuntimeIdentity(
    ctx.workspaceRoot,
    !mode.headless
  ));

  ctx.configDir = getGlobalConfigDirFromEnv({ homeDir: os.homedir() });

  ctx.modelEndpoints = modelEndpoints;
  ctx.runSessions = runSessionsOf(ctx);
  ctx.changeSettings = (change) => createSettingsUpdater(ctx).changeSettings(change);
  ctx.focusedProjectRoot = () => focusedProject(ctx).root;

  return { requestedPort };
}

/**
 * What the config dir holds before the provider is built: migrations, the chat
 * project index, the model selection and the trusted MCP tools.
 */
export async function loadConfigDirState(
  ctx: GuiRuntimeContext
): Promise<{ defaultModel: string }> {
  installCodeActivityFeed(ctx);

  // One-time idempotent migrations; each sweep logs its own failure and retries next boot.
  runStartupMigrations({ configDir: ctx.configDir });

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

  return currentSelection;
}
