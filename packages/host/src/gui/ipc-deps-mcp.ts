import {
  attachMcpToolInventory,
  clearPersistedMcpOAuth,
  mergeMcpAllowedTools,
  loadMcpAllowedTools,
  saveMcpAllowedTools,
  readProjectMcpTrust,
  trustProjectMcpServer,
  unblockProjectMcpServer,
  type IpcServerDeps
} from "@mokun/runtime";
import { buildMcpAppHost } from "./mcp-app-host-wiring.js";
import { isMcpOAuthIdentityReferenced, type McpOAuthIdentity } from "@mokun/runtime";
import type { McpServerConfigLocal, McpServerListEntry } from "@mokun/runtime";
import { managedChatProjectRoot } from "@mokun/runtime";
import type { McpStack } from "@mokun/runtime";
import {
  blockMcpProjectServerEntry,
  grantedBuiltinMcpServers,
  loadPendingMcpProjectServers,
  mcpOAuthStorageDir,
  trustMcpProjectServer
} from "@mokun/runtime";
import { projectDisabled, setProjectDisabled } from "@mokun/runtime";
import { writeSealedServerJson } from "@mokun/runtime";
import { addGlobalMcpServer } from "./wire-agent-controller-mcp.js";
import type { GuiRuntimeContext } from "./gui-runtime-context.js";

type ListMcpOptions = Parameters<NonNullable<IpcServerDeps["listMcpServers"]>>[0];
type TrustedServer = Parameters<typeof trustProjectMcpServer>[2];
type McpTargetContext = Pick<GuiRuntimeContext, "isChatMode" | "configDir" | "mcpStacks">;

/** A reload nobody waits for (trust decisions, remote sign-in): a failure is reported, not thrown. */
function reloadMcpInBackground(ctx: GuiRuntimeContext, root?: string): void {
  void ctx.mcpStacks.reload(root).catch((err: unknown) => ctx.reportError("mcp", err));
}

function mcpSurface(ctx: GuiRuntimeContext) {
  return ctx.isChatMode ? ("chat" as const) : ("code" as const);
}

/**
 * The one answer to "which project does this MCP call act on". A chat runtime
 * serves many projects, so a client may name one; the name comes over IPC and
 * is honoured only for a chat project folder — anything else is ignored, never
 * written to. Without a name the call acts on the focused chat's project, or
 * the Chat Workspace for a shared-space chat or no focus.
 */
export function mcpTargetWorkspace(ctx: McpTargetContext, requested?: string): string {
  if (!ctx.isChatMode) return ctx.mcpStacks.focusedRoot();
  return managedChatProjectRoot(ctx.configDir, requested) ?? ctx.mcpStacks.focusedRoot();
}

/** The target's stack, launched on first need: a project opened or edited without a chat still connects its servers. */
async function acquireMcpTarget(ctx: GuiRuntimeContext, requested?: string): Promise<McpStack> {
  return ctx.mcpStacks.ensure(mcpTargetWorkspace(ctx, requested));
}

function mcpScopeFor(ctx: GuiRuntimeContext, workspaceRoot: string) {
  return { configDir: ctx.configDir, workspaceRoot, surface: mcpSurface(ctx) };
}

/**
 * A change to a global server reaches every project's stack; a project
 * server's change reaches only its project's.
 */
async function reloadAffected(
  ctx: GuiRuntimeContext,
  target: string,
  scope: "global" | "project" | undefined
): Promise<void> {
  await ctx.mcpStacks.reload(scope === "global" ? undefined : target);
}

function findListedServer(
  ctx: GuiRuntimeContext,
  target: string,
  name: string
): McpServerListEntry | undefined {
  return ctx.mcpServerManager
    .forWorkspace(target)
    .listServers()
    .find((server) => server.name === name);
}

/**
 * Servers the user typed in the GUI were reviewed by writing them: no second
 * consent (and writing one lifts an earlier block). Servers that arrived any
 * other way (repo file, toggle) stay pending.
 */
function trustTypedMcpServers(
  ctx: GuiRuntimeContext,
  workspaceRoot: string,
  servers: McpServerConfigLocal[]
): void {
  for (const server of servers) {
    // The manager already refused any transport it cannot write.
    const transport = server.transport as TrustedServer["transport"];
    trustProjectMcpServer(ctx.configDir, workspaceRoot, { ...server, transport });
  }
}

/** A row as this project's trust decisions leave it: a built-in it was given is on, a blocked server off. */
async function projectDecisions(ctx: GuiRuntimeContext, root: string) {
  const granted = await grantedBuiltinMcpServers(mcpScopeFor(ctx, root));
  const { blockedNames } = readProjectMcpTrust(ctx.configDir, root);
  return <T extends McpServerListEntry>(server: T): T => {
    if (server.bundled)
      return granted.includes(server.name) ? { ...server, enabled: true } : server;
    return server.scope === "project" && blockedNames.has(server.name)
      ? { ...server, enabled: false, blocked: true }
      : server;
  };
}

async function listMcpServers(ctx: GuiRuntimeContext, options: ListMcpOptions) {
  const global = options?.scope === "global";
  const stack = await acquireMcpTarget(ctx, global ? undefined : options?.workspaceRoot);
  const servers = ctx.mcpServerManager
    .forWorkspace(stack.root)
    .listServers(mcpSurface(ctx), global ? "global" : undefined);
  const health = stack.bridge.getHealth();
  const off = global ? [] : projectDisabled(ctx, stack.root).mcpServers;
  const decided = global ? null : await projectDecisions(ctx, stack.root);
  return {
    servers: attachMcpToolInventory(servers, stack.tools).map((listed) => {
      const server = decided ? decided(listed) : listed;
      const projectEnabled = !off.includes(server.name);
      const reason = health.signInReason(server.name);
      const needsSignIn = health.listAwaitingAuthorization().includes(server.name);
      // `needsSignIn`: a stored sign-in cannot be used and nobody has asked for a new one yet;
      // only Connect / Reconnect (`reconnectMcpServer`) opens the browser. `signInReason` says why.
      // `connectError`: an enabled server that never connected and is not waiting on the user
      // (sign-in) — health's last failure is why. A trust-gate wait records no failure time.
      const snapshot = health.getSnapshot(server.name);
      const connectError =
        server.enabled &&
        projectEnabled &&
        server.connected !== true &&
        !needsSignIn &&
        snapshot.lastFailureAt !== null
          ? snapshot.lastError
          : null;
      return {
        ...server,
        ...(global ? {} : { projectEnabled }),
        needsSignIn,
        ...(needsSignIn && reason ? { signInReason: reason } : {}),
        ...(connectError ? { connectError } : {})
      };
    })
  };
}

/**
 * Where a new connector is written when the call names no scope: a named chat
 * project keeps its own file, everything else (the Settings pages, the shared
 * space, a code workspace) writes the app's.
 */
function addScope(
  ctx: GuiRuntimeContext,
  workspaceRoot: string | undefined,
  scope: "global" | "project" | undefined
): "global" | "project" {
  if (scope) return scope;
  return managedChatProjectRoot(ctx.configDir, workspaceRoot) ? "project" : "global";
}

async function addMcpServer(
  ctx: GuiRuntimeContext,
  json: string,
  waitForAttach: boolean,
  workspaceRoot?: string,
  scope?: "global" | "project"
): Promise<void> {
  if (addScope(ctx, workspaceRoot, scope) === "global") {
    await addGlobalMcpServer(ctx, json, waitForAttach);
    return;
  }
  const { root } = await acquireMcpTarget(ctx, workspaceRoot);
  const project = ctx.mcpServerManager.forWorkspace(root);
  const written = await writeSealedServerJson(json, {}, (sealed) =>
    project.addProjectServer(sealed)
  );
  trustTypedMcpServers(ctx, root, written);
  if (waitForAttach) await ctx.mcpStacks.reload(root);
  else reloadMcpInBackground(ctx, root);
}

async function updateMcpServer(
  ctx: GuiRuntimeContext,
  name: string,
  json: string,
  scope: "global" | "project" | undefined,
  workspaceRoot?: string
) {
  const { root } = await acquireMcpTarget(ctx, workspaceRoot);
  const manager = ctx.mcpServerManager.forWorkspace(root);
  const inProject = manager.storedServers("project").some((server) => server.name === name);
  const existing = manager
    .storedServers(scope ?? (inProject ? "project" : "global"))
    .find((server) => server.name === name);
  const updated = await writeSealedServerJson(json, { existing }, (sealed) =>
    manager.updateServer(name, sealed, scope)
  );
  if (updated.scope === "project") trustTypedMcpServers(ctx, root, [updated.server]);
  await reloadAffected(ctx, root, updated.scope);
  return {
    envNames: Object.keys(updated.server.env ?? {}).sort(),
    headerNames: Object.keys(updated.server.headers ?? {}).sort()
  };
}

/**
 * `global` flips the app's server only. `project` flips a server the project's
 * own config holds; any other server is switched off or on again in the
 * project's `projectDisabledMcpServers`, leaving every other project as it is. A call
 * that names a project and no scope acts as `project`.
 */
async function toggleMcpServer(
  ctx: GuiRuntimeContext,
  name: string,
  enabled: boolean,
  scope?: "global" | "project",
  workspaceRoot?: string
): Promise<void> {
  const target = mcpTargetWorkspace(ctx, workspaceRoot);
  const entry = findListedServer(ctx, target, name);
  // A server another tool's repo file declares is not the project's to write.
  const owner = entry?.readOnly ? undefined : entry?.scope;
  const level = scope ?? (workspaceRoot || entry?.readOnly ? "project" : undefined);
  // Switching a blocked server on takes the block back: it is asked about again, not started.
  if (enabled && level !== "global" && entry?.scope === "project") {
    unblockProjectMcpServer(ctx.configDir, target, name);
  }
  if (level === "project" && owner !== "project") {
    if (!enabled && !entry) throw new Error(`MCP server not found: ${name}`);
    setProjectDisabled(ctx, target, "projectDisabledMcpServers", name, !enabled);
    await reloadAffected(ctx, target, "project");
    return;
  }
  ctx.mcpServerManager.forWorkspace(target).toggleServer(name, enabled, level);
  await reloadAffected(ctx, target, level ?? owner);
}

async function removeMcpServer(
  ctx: GuiRuntimeContext,
  name: string,
  workspaceRoot?: string
): Promise<void> {
  const target = mcpTargetWorkspace(ctx, workspaceRoot);
  const manager = ctx.mcpServerManager.forWorkspace(target);
  const entry = manager.listServers().find((server) => server.name === name);
  manager.removeServer(name);
  if (entry?.url) await revokeUnreferencedMcpOAuth(ctx, { name, url: entry.url }, target);
  await reloadAffected(ctx, target, entry?.scope);
}

/**
 * Drop the persisted sign-in so a later re-add re-prompts, unless another known
 * config still lists the same name and endpoint — in any project, loaded or
 * not. Disable must not do this.
 */
async function revokeUnreferencedMcpOAuth(
  ctx: GuiRuntimeContext,
  identity: McpOAuthIdentity,
  target: string
): Promise<void> {
  const label = `[mcp:${identity.name}]`;
  try {
    if (
      isMcpOAuthIdentityReferenced(identity, ctx.configDir, [
        ctx.workspaceRoot,
        target,
        ...ctx.mcpStacks.roots()
      ])
    ) {
      return;
    }
    const revoked = await clearPersistedMcpOAuth(
      identity.name,
      mcpOAuthStorageDir(ctx.configDir),
      identity.url
    );
    if (revoked) console.warn(`${label} Revoked persisted OAuth credentials`);
  } catch (err) {
    console.warn(`${label} Failed to revoke persisted OAuth credentials:`, err);
  }
}

async function setMcpDisabledTools(
  ctx: GuiRuntimeContext,
  name: string,
  disabledTools: string[],
  workspaceRoot?: string
): Promise<void> {
  const target = mcpTargetWorkspace(ctx, workspaceRoot);
  ctx.mcpServerManager.forWorkspace(target).setDisabledTools(name, disabledTools);
  // The change may be a global server's: every live project re-reads its lists.
  await ctx.mcpStacks.refreshDisabledTools();
}

async function reconnectMcpServer(
  ctx: GuiRuntimeContext,
  name: string,
  workspaceRoot?: string
): Promise<{ success: boolean; error?: string }> {
  const stack = await acquireMcpTarget(ctx, workspaceRoot);
  const pending = await loadPendingMcpProjectServers(mcpScopeFor(ctx, stack.root));
  if (pending.some((entry) => entry.server.name === name && !entry.reservedName)) {
    return {
      success: false,
      error: `"${name}" is waiting for your approval (Connectors page).`
    };
  }
  const result = await stack.bridge.reconnectServer(name);
  // Refresh the live surface immediately: a recovered server re-lists its
  // tools without waiting for the next onListChanged / reload trigger.
  await stack.reload();
  return result;
}

/** MCP server lifecycle, project-server trust and the MCP Apps host. */
export function mcpIpcDeps(
  ctx: GuiRuntimeContext
): Required<
  Pick<
    IpcServerDeps,
    | "addMcpAllowedTools"
    | "listMcpPromptCommands"
    | "listMcpServers"
    | "addMcpServer"
    | "addMcpServerGlobal"
    | "toggleMcpServer"
    | "reconnectMcpServer"
    | "updateMcpServer"
    | "removeMcpServer"
    | "mcpAppHost"
    | "setMcpDisabledTools"
    | "getPendingMcpProjectServers"
    | "trustMcpProjectServer"
    | "blockMcpProjectServer"
    | "resolveMcpProbeTarget"
  >
> {
  return {
    addMcpAllowedTools: (toolNames: string[]) => {
      saveMcpAllowedTools(
        ctx.configDir,
        mergeMcpAllowedTools(loadMcpAllowedTools(ctx.configDir), toolNames)
      );
    },
    listMcpPromptCommands: async () =>
      (await ctx.mcpStacks.peek(ctx.mcpStacks.focusedRoot())?.bridge.listPromptCommands()) ?? [],
    listMcpServers: (options) => listMcpServers(ctx, options),
    addMcpServer: (json: string, waitForAttach = true, workspaceRoot?: string, scope?) =>
      addMcpServer(ctx, json, waitForAttach, workspaceRoot, scope),
    addMcpServerGlobal: (json: string, waitForAttach = true) =>
      addGlobalMcpServer(ctx, json, waitForAttach),
    toggleMcpServer: (name: string, enabled: boolean, scope?, workspaceRoot?: string) =>
      toggleMcpServer(ctx, name, enabled, scope, workspaceRoot),
    reconnectMcpServer: (name: string, workspaceRoot?: string) =>
      reconnectMcpServer(ctx, name, workspaceRoot),
    updateMcpServer: (
      name: string,
      json: string,
      scope?: "global" | "project",
      workspaceRoot?: string
    ) => updateMcpServer(ctx, name, json, scope, workspaceRoot),
    removeMcpServer: (name: string, workspaceRoot?: string) =>
      removeMcpServer(ctx, name, workspaceRoot),
    mcpAppHost: buildMcpAppHost(ctx),
    setMcpDisabledTools: (name: string, disabledTools: string[], workspaceRoot?: string) =>
      setMcpDisabledTools(ctx, name, disabledTools, workspaceRoot),
    getPendingMcpProjectServers: async (options) => {
      const target = mcpTargetWorkspace(ctx, options?.workspaceRoot);
      return { pending: await loadPendingMcpProjectServers(mcpScopeFor(ctx, target)) };
    },
    trustMcpProjectServer: async (name: string, launchDigest: string, workspaceRoot?: string) => {
      const target = mcpTargetWorkspace(ctx, workspaceRoot);
      await trustMcpProjectServer(mcpScopeFor(ctx, target), name, launchDigest);
      reloadMcpInBackground(ctx, target);
    },
    blockMcpProjectServer: (name: string, workspaceRoot?: string) => {
      const target = mcpTargetWorkspace(ctx, workspaceRoot);
      blockMcpProjectServerEntry(mcpScopeFor(ctx, target), name);
      reloadMcpInBackground(ctx, target);
    },
    // "Test connection" reads pasted JSON with the same parser as add-server.
    resolveMcpProbeTarget: (json: string) => ctx.mcpServerManager.resolveProbeTarget(json)
  };
}
