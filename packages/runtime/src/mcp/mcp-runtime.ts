import { createHash } from "node:crypto";
import path from "node:path";

import { HttpMcpClient } from "./http-client.js";
import { McpAutoOnboardingService } from "./auto-onboarding-service.js";
import { StdioMcpClient } from "./stdio-client.js";
import { expandMcpLaunchPath, resolveMcpLaunchCwd } from "./launch-path.js";
import { approvePendingToolSurface, pendingToolSurfaces } from "./mcp-tool-surface-trust.js";
import {
  blockProjectMcpServer,
  findPendingServer,
  toPendingMcpServerWire,
  trustProjectMcpServer,
  type PendingMcpServerWire
} from "./project-trust.js";
import type { McpClientHandlers } from "./mcp-capabilities.js";
import type { McpOAuthConfig, McpServerConfig } from "../contracts/mcp-types.js";
import type { OsSecretStore } from "../utils/os-secret-core.js";

import {
  BUNDLED_MCP_SERVER_NAMES,
  getBundledMcpDefinition,
  isBundledMcpAvailableInSurface,
  isBundledMcpName,
  resolveBundledMcpLaunch,
  type BundledMcpSurface
} from "./bundled-mcp.js";
import { sealStoredMcpSecrets } from "./mcp-secret-migration.js";
import { McpServerManager } from "./mcp-server-manager.js";

export type EnabledMcpServer =
  | {
      kind: "stdio";
      name: string;
      command: string;
      args?: string[];
      env?: Record<string, string>;
      cwd?: string;
      /** A repo server the user approved for this workspace: it may run with the workspace as cwd. */
      workspaceTrusted?: boolean;
      timeoutMs?: number;
      /** Host-declared read-only (a bundled server's `readOnly`). */
      readOnly?: boolean;
      /** Launched from the app's own binaries, so the tool-surface trust does not apply. */
      hostOwned?: boolean;
    }
  | {
      kind: "http";
      name: string;
      url: string;
      transport: "streamable-http" | "sse";
      headers?: Record<string, string>;
      oauth?: McpOAuthConfig;
      timeoutMs?: number;
    };

export type McpRuntimePaths = {
  configDir: string;
  workspaceRoot: string;
  /** Active GUI surface — filters surface-scoped bundled servers. */
  surface?: BundledMcpSurface;
};

/** Directory under the Mokun config dir that holds per-server OAuth JSON. */
export function mcpOAuthStorageDir(configDir: string): string {
  return path.join(configDir, "mcp-oauth");
}

export function collectMcpDisabledToolsByServer(
  servers: Array<{ name: string; disabledTools?: string[] }>
): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const server of servers) {
    const names = (server.disabledTools ?? []).map((name) => name.trim()).filter(Boolean);
    if (names.length > 0) out[server.name] = [...new Set(names)];
  }
  return out;
}

/**
 * The one onboarding construction — GUI, headless and the `mokun mcp` CLI read
 * the same trust gate and reserved built-in names, so they agree on what runs.
 */
export function createOnboardingService(paths: McpRuntimePaths): McpAutoOnboardingService {
  return new McpAutoOnboardingService({
    globalConfigPath: path.join(paths.configDir, "mcp.json"),
    projectConfigPath: path.join(paths.workspaceRoot, ".mokun", "mcp.json"),
    dropInDirectoryPath: path.join(paths.workspaceRoot, ".mokun", "mcp.d"),
    effectiveConfigPath: path.join(paths.workspaceRoot, ".mokun", "mcp.effective.json"),
    configDir: paths.configDir,
    workspaceRoot: paths.workspaceRoot,
    reservedServerNames: BUNDLED_MCP_SERVER_NAMES
  });
}

/** Pending repo servers as clients see them — redacted, never env/header/OAuth values. */
export async function loadPendingMcpProjectServers(
  paths: McpRuntimePaths
): Promise<PendingMcpServerWire[]> {
  const result = await createOnboardingService(paths).build();
  const changedSurfaces = pendingToolSurfaces(paths.configDir, paths.workspaceRoot).flatMap(
    (entry): PendingMcpServerWire[] => {
      const server = result.effective.servers.find(
        (candidate) => candidate.name === entry.serverName
      );
      // A bundled server is never held, so a record parked for one asks nothing.
      if (!server || isBundledMcpName(server.name)) return [];
      return [
        {
          ...toPendingMcpServerWire({
            server,
            sourceKind: "project",
            sourcePath: "tools/list",
            commandSummary: `tools changed since you relied on this server: ${entry.changed.join(", ")}`,
            launchDigest: entry.digest
          }),
          toolSurfaceChanged: entry.changed
        }
      ];
    }
  );
  return [...(result.pendingServers ?? []).map(toPendingMcpServerWire), ...changedSurfaces];
}

/**
 * Approves a pending repo server for this workspace — only the launch the user
 * reviewed (`launchDigest` from the pending list): if the repo file changed
 * since, nothing is approved and the dialog shows the new version. For a built-in
 * name it is the host's own server that runs here, never the repo's.
 */
export async function trustMcpProjectServer(
  paths: McpRuntimePaths,
  serverName: string,
  launchDigest: string
): Promise<void> {
  // A server whose tools changed after the user relied on it is confirmed by
  // the digest of the listing they saw, like a changed launch.
  if (approvePendingToolSurface(paths.configDir, paths.workspaceRoot, serverName, launchDigest)) {
    return;
  }
  const result = await createOnboardingService(paths).build();
  const pending = findPendingServer(result.pendingServers ?? [], serverName);
  if (!pending) {
    throw new Error(`No pending MCP server to trust: ${serverName}`);
  }
  if (toPendingMcpServerWire(pending).launchDigest !== launchDigest) {
    throw new Error(`MCP server "${serverName}" changed since you reviewed it. Review it again.`);
  }
  trustProjectMcpServer(paths.configDir, paths.workspaceRoot, pending.server);
}

/** Built-in servers the user switched on for this workspace only (`applyProjectTrustGate`). */
export async function grantedBuiltinMcpServers(paths: McpRuntimePaths): Promise<string[]> {
  return (await createOnboardingService(paths).build()).grantedBuiltins ?? [];
}

export function blockMcpProjectServerEntry(paths: McpRuntimePaths, serverName: string): void {
  blockProjectMcpServer(paths.configDir, paths.workspaceRoot, serverName);
}

/** What a configured server of this surface launches or dials; nothing when it names neither. */
function enabledServerOf(
  server: McpServerConfig,
  workspaceRoot: string,
  trustedRepo: ReadonlySet<string>
): EnabledMcpServer[] {
  if (server.transport === "stdio" && (server.command || isBundledMcpName(server.name))) {
    const bundledLaunch = isBundledMcpName(server.name)
      ? resolveBundledMcpLaunch(server.name)
      : null;
    const rawCommand = bundledLaunch?.command ?? server.command;
    if (!rawCommand) return [];
    const command = bundledLaunch ? rawCommand : expandMcpLaunchPath(rawCommand, workspaceRoot);
    const launchCwd = resolveMcpLaunchCwd(server, workspaceRoot);
    const args =
      bundledLaunch?.args ?? server.args?.map((arg) => expandMcpLaunchPath(arg, workspaceRoot));
    const env = bundledLaunch?.env ? { ...(server.env ?? {}), ...bundledLaunch.env } : server.env;
    return [
      {
        kind: "stdio",
        name: server.name,
        command,
        ...(args && args.length > 0 ? { args } : {}),
        ...(env ? { env } : {}),
        ...(launchCwd ? { cwd: launchCwd } : {}),
        ...(trustedRepo.has(server.name) ? { workspaceTrusted: true } : {}),
        ...(typeof server.timeoutMs === "number" ? { timeoutMs: server.timeoutMs } : {}),
        // Bundled names always launch the bundled binary, so its declaration holds.
        ...(bundledLaunch && getBundledMcpDefinition(server.name)?.readOnly
          ? { readOnly: true }
          : {}),
        ...(bundledLaunch ? { hostOwned: true } : {})
      }
    ];
  }
  if ((server.transport === "streamable-http" || server.transport === "sse") && server.url) {
    return [
      {
        kind: "http",
        name: server.name,
        url: server.url,
        transport: server.transport,
        ...(server.headers ? { headers: server.headers } : {}),
        ...(server.oauth ? { oauth: server.oauth } : {}),
        ...(typeof server.timeoutMs === "number" ? { timeoutMs: server.timeoutMs } : {})
      }
    ];
  }
  return [];
}

/**
 * The servers a project starts: the effective config minus what the project
 * switched off for itself (`projectDisabled`, which lands in `disabled`).
 */
export async function loadEnabledMcpServers(
  paths: McpRuntimePaths,
  projectDisabled: readonly string[] = []
): Promise<{
  total: number;
  enabled: EnabledMcpServer[];
  disabled: string[];
  /** Per server, the raw tool names the user turned off: from the config that decides what starts. */
  disabledTools: Record<string, string[]>;
  /** Repo servers withheld until the user approves them (`applyProjectTrustGate`). */
  awaitingTrust: string[];
  /** Config files that exist but could not be read (mid-write, invalid JSON): their servers are not in `enabled`. */
  unreadable: string[];
}> {
  // Seed bundled servers into global mcp.json before the merge so their
  // enabled flag participates in effective config like any other server.
  const manager = new McpServerManager(paths.configDir, paths.workspaceRoot);
  manager.ensureBundledServers();
  await sealStoredMcpSecrets(manager, "global");
  await sealStoredMcpSecrets(manager, "project", undefined, {
    configDir: paths.configDir,
    workspaceRoot: paths.workspaceRoot
  });
  const surface = paths.surface ?? "code";

  const result = await createOnboardingService(paths).build();
  const surfaceServers = result.effective.servers
    .filter((server) => isBundledMcpAvailableInSurface(server.name, surface))
    .map((server) =>
      projectDisabled.includes(server.name) ? { ...server, enabled: false } : server
    );
  const trustedRepo = new Set(result.trustedRepoNames ?? []);
  const enabled = surfaceServers
    .filter((server) => server.enabled)
    .flatMap((server) => enabledServerOf(server, paths.workspaceRoot, trustedRepo));

  return {
    total: surfaceServers.length,
    enabled,
    disabled: surfaceServers.filter((server) => !server.enabled).map((server) => server.name),
    disabledTools: collectMcpDisabledToolsByServer(surfaceServers),
    awaitingTrust: (result.pendingServers ?? [])
      .filter((entry) => !entry.reservedName && !entry.replacesGlobal && entry.server.enabled)
      .map((entry) => entry.server.name),
    unreadable: result.unreadable ?? []
  };
}

/** Settings deny list for the MCP activation pool (master-off = every known name). */
export function resolveMcpDisabledServerNames(
  loaded: { enabled: EnabledMcpServer[]; disabled: string[] },
  mcpEnabled: boolean
): string[] {
  if (!mcpEnabled) {
    return [...new Set([...loaded.enabled.map((server) => server.name), ...loaded.disabled])];
  }
  return [...loaded.disabled];
}

type McpClientOptions = {
  oauthStorageDir?: string;
  /** Seals persisted OAuth secrets; null/absent → owner-only plaintext file. */
  oauthSecretStore?: OsSecretStore | null;
  handlers?: McpClientHandlers;
  workspaceRoot?: string;
};

/**
 * What a server launches or dials: two stacks whose entry for a name has the
 * same key may share one client. A repo-trusted stdio server also launches in
 * its workspace, so the workspace is part of its identity.
 */
export function mcpClientKey(server: EnabledMcpServer, workspaceRoot: string | undefined): string {
  const canonical = (value: unknown): unknown =>
    Array.isArray(value)
      ? value.map(canonical)
      : value && typeof value === "object"
        ? Object.fromEntries(
            Object.entries(value as Record<string, unknown>)
              .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
              .map(([key, entry]) => [key, canonical(entry)])
          )
        : value;
  const scoped = server.kind === "stdio" && server.workspaceTrusted ? workspaceRoot : undefined;
  return createHash("sha256")
    .update(JSON.stringify(canonical({ server, scoped })))
    .digest("hex");
}

export function createEnabledMcpClient(
  server: EnabledMcpServer,
  options: McpClientOptions = {}
): HttpMcpClient | StdioMcpClient {
  if (server.kind === "http") {
    return new HttpMcpClient({
      id: server.name,
      url: server.url,
      transport: server.transport,
      ...(server.headers ? { headers: server.headers } : {}),
      ...(typeof server.timeoutMs === "number" ? { timeoutMs: server.timeoutMs } : {}),
      // Enable the OAuth loopback flow for remote servers. Dormant unless
      // the server responds 401 (open servers connect unchanged).
      ...(options.oauthStorageDir ? { oauthStorageDir: options.oauthStorageDir } : {}),
      ...(options.oauthSecretStore ? { oauthSecretStore: options.oauthSecretStore } : {}),
      ...(server.oauth ? { oauth: server.oauth } : {}),
      ...(server.oauth?.scope ? { scope: server.oauth.scope } : {}),
      ...(options.handlers ? { handlers: options.handlers } : {})
    });
  }
  return new StdioMcpClient({
    id: server.name,
    command: server.command,
    ...(server.args ? { args: server.args } : {}),
    ...(server.env ? { env: server.env } : {}),
    ...(server.cwd ? { cwd: server.cwd } : {}),
    ...(server.workspaceTrusted && options.workspaceRoot
      ? { workspaceRoot: options.workspaceRoot }
      : {}),
    ...(typeof server.timeoutMs === "number" ? { timeoutMs: server.timeoutMs } : {}),
    ...(server.readOnly ? { readOnly: true } : {}),
    ...(options.handlers ? { handlers: options.handlers } : {})
  });
}
