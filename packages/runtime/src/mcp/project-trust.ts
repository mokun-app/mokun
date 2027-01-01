import crypto from "node:crypto";
import path from "node:path";

import { isPathInside } from "@mokun/core";

import {
  hookScriptDigests,
  hookUnpinnableReason,
  scriptDigest
} from "../hooks/hook-script-refs.js";
import { normalizeMcpOAuthConfig, type NormalizedMcpServer } from "./mcp-config-normalize.js";
import { expandMcpLaunchPath, resolveMcpLaunchCwd } from "./launch-path.js";
import { compareMcpSourcePrecedence } from "./merger.js";
import { mcpPlaceholderTokens } from "./mcp-secret-refs.js";
import type {
  McpBuildResult,
  McpServerConfig,
  McpSourceConfig,
  PendingMcpServer
} from "../contracts/mcp-types.js";
import {
  readTrustStoreFile,
  workspaceTrustKey,
  writeTrustStoreFile
} from "../utils/trust-store-file.js";

export interface McpTrustStore {
  blockedByWorkspace: Record<string, string[]>;
  /** Workspace key → server name → the launch digest the user approved there. */
  trustedByWorkspace?: Record<string, Record<string, string>>;
  /** Workspace key → server name → tool name → declaration hash the user relied on (`mcp-tool-surface-trust.ts`). */
  toolSurfaceByWorkspace?: Record<string, Record<string, Record<string, string>>>;
  /** Workspace key → server name → a changed listing waiting for the user's confirmation. */
  pendingToolSurfaceByWorkspace?: Record<
    string,
    Record<string, { hashes: Record<string, string>; changed: string[]; digest: string }>
  >;
}

const MCP_TRUST_FILE = "mcp-project-trust.json";

export function readMcpTrustStore(configDir: string): McpTrustStore {
  return readTrustStoreFile<McpTrustStore>(configDir, MCP_TRUST_FILE, () => ({
    blockedByWorkspace: {}
  }));
}

export function writeMcpTrustStore(configDir: string, store: McpTrustStore): void {
  writeTrustStoreFile(configDir, MCP_TRUST_FILE, store);
}

/** The user's decisions for one workspace's repo servers. */
export interface ProjectMcpTrust {
  blockedNames: Set<string>;
  /** Server name → approved launch digest (`mcpServerLaunchDigest`). */
  trustedLaunches: Map<string, string>;
}

export function readProjectMcpTrust(configDir: string, workspaceRoot: string): ProjectMcpTrust {
  const store = readMcpTrustStore(configDir);
  const key = workspaceTrustKey(workspaceRoot);
  return {
    blockedNames: new Set(store.blockedByWorkspace?.[key] ?? []),
    trustedLaunches: new Map(Object.entries(store.trustedByWorkspace?.[key] ?? {}))
  };
}

/** Block and trust exclude each other: the later decision replaces the earlier one. */
function recordProjectDecision(
  configDir: string,
  workspaceRoot: string,
  serverName: string,
  decision: { block: true } | { trustDigest: string }
): void {
  const store = readMcpTrustStore(configDir);
  const key = workspaceTrustKey(workspaceRoot);
  const blocked = new Set(store.blockedByWorkspace?.[key] ?? []);
  const trusted = { ...(store.trustedByWorkspace?.[key] ?? {}) };
  if ("block" in decision) {
    blocked.add(serverName);
    delete trusted[serverName];
  } else {
    blocked.delete(serverName);
    trusted[serverName] = decision.trustDigest;
  }
  writeMcpTrustStore(configDir, {
    ...store,
    blockedByWorkspace: { ...store.blockedByWorkspace, [key]: [...blocked] },
    trustedByWorkspace: { ...store.trustedByWorkspace, [key]: trusted }
  });
}

export function blockProjectMcpServer(
  configDir: string,
  workspaceRoot: string,
  serverName: string
): void {
  recordProjectDecision(configDir, workspaceRoot, serverName, { block: true });
}

/** Lifts a block: the server is pending again, never started by this. False when it was not blocked. */
export function unblockProjectMcpServer(
  configDir: string,
  workspaceRoot: string,
  serverName: string
): boolean {
  const store = readMcpTrustStore(configDir);
  const key = workspaceTrustKey(workspaceRoot);
  const blocked = store.blockedByWorkspace?.[key] ?? [];
  if (!blocked.includes(serverName)) return false;
  writeMcpTrustStore(configDir, {
    ...store,
    blockedByWorkspace: {
      ...store.blockedByWorkspace,
      [key]: blocked.filter((name) => name !== serverName)
    }
  });
  return true;
}

/**
 * Approves one repo server for this workspace only, bound to its launch: any
 * later change to what it runs makes it pending again. The global config is not
 * touched — the approval is a record, not a copy.
 */
export function trustProjectMcpServer(
  configDir: string,
  workspaceRoot: string,
  server: McpServerConfig
): void {
  recordProjectDecision(configDir, workspaceRoot, server.name, {
    trustDigest: mcpServerLaunchDigest(server, workspaceRoot)
  });
}

/**
 * One line for the trust prompt. Env and header values can be credentials, so
 * the line names only their keys — enough to see that a server sets, say,
 * `NODE_OPTIONS` without carrying the value — and the `${…}` references a value
 * holds: approving sends what those name to this server.
 */
export function summarizeMcpServerCommand(server: McpServerConfig): string {
  const target =
    server.transport === "stdio"
      ? [server.command, ...(server.args ?? [])].filter(Boolean).join(" ") || "(no command)"
      : (server.url ?? `${server.transport} server`);
  const keys = (label: string, record: Record<string, string> | undefined): string[] => {
    const names = Object.keys(record ?? {})
      .sort()
      .map((name) => {
        const referenced = mcpPlaceholderTokens(record?.[name] ?? "");
        return referenced.length > 0 ? `${name} (${referenced.join(", ")})` : name;
      });
    return names.length > 0 ? [`${label}: ${names.join(", ")}`] : [];
  };
  return [target, ...keys("env", server.env), ...keys("headers", server.headers)].join(" · ");
}

/**
 * The client-facing shape of a pending server (`getPendingMcpProjectServers`).
 * It carries what the user decides on — what runs, from where — and never env,
 * header or OAuth values: the list reaches every client, the Companion included.
 * Shared fixture: `contracts/mcp-pending-trust-wire.json`.
 */
export interface PendingMcpServerWire {
  server: Pick<McpServerConfig, "name" | "transport" | "command" | "args" | "url" | "cwd">;
  sourceKind: PendingMcpServer["sourceKind"];
  sourcePath: string;
  commandSummary: string;
  replacesGlobal?: boolean;
  reservedName?: boolean;
  /** Echoed by `trustMcpProjectServer`: trust applies only to the launch the user saw. */
  launchDigest: string;
  /** Set when the server's tools changed after the user relied on it: these tools are withheld until approved. */
  toolSurfaceChanged?: string[];
}

export function toPendingMcpServerWire(entry: PendingMcpServer): PendingMcpServerWire {
  const { name, transport, command, args, url, cwd } = entry.server;
  return {
    server: {
      name,
      transport,
      ...(command ? { command } : {}),
      ...(args ? { args } : {}),
      ...(url ? { url } : {}),
      ...(cwd ? { cwd } : {})
    },
    sourceKind: entry.sourceKind,
    sourcePath: entry.sourcePath,
    commandSummary: entry.commandSummary,
    ...(entry.replacesGlobal ? { replacesGlobal: true } : {}),
    ...(entry.reservedName ? { reservedName: true } : {}),
    launchDigest: entry.launchDigest ?? mcpServerLaunchDigest(entry.server)
  };
}

/**
 * What a server starts or calls: command, args, cwd, env, endpoint, headers and
 * OAuth client. Name, enabled, timeout and disabled tools are user toggles, not
 * launch identity. OAuth goes through the paste normalizer, so inert unknown
 * keys never make a global copy differ. Stored as a digest: the trust file
 * never holds env or header values.
 *
 * With `workspaceRoot`, a stdio server's digest also covers the content of the
 * workspace scripts its command line runs (`node ./srv.js`): the command line
 * alone stays "approved" while the model rewrites the script it names. A
 * server that runs no workspace script digests the same with or without it.
 */
export function mcpServerLaunchDigest(server: NormalizedMcpServer, workspaceRoot?: string): string {
  const sorted = (record: object | undefined): [string, unknown][] =>
    Object.entries(record ?? {}).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const scripts = launchedScriptDigests(server, workspaceRoot);
  const launch = JSON.stringify({
    transport: server.transport,
    command: server.command ?? null,
    args: server.args ?? [],
    cwd: server.cwd ?? null,
    env: sorted(server.env),
    // Stored approvals hash this shape; the constant keeps them valid.
    inheritFullEnv: false,
    ...(server.startInProject === true ? { startInProject: true } : {}),
    url: server.url ?? null,
    headers: sorted(server.headers),
    oauth: sorted(normalizeMcpOAuthConfig(server.oauth)),
    ...(Object.keys(scripts).length > 0 ? { scripts } : {})
  });
  return crypto.createHash("sha256").update(launch).digest("hex");
}

/** Relative path → content digest of the workspace scripts a stdio server's command line runs. */
function launchedScriptDigests(
  server: NormalizedMcpServer,
  workspaceRoot: string | undefined
): Record<string, string> {
  if (!workspaceRoot || server.transport !== "stdio" || !server.command) return {};
  const expand = (word: string): string => expandMcpLaunchPath(word, workspaceRoot);
  const quote = (word: string): string => (/\s/.test(word) ? JSON.stringify(word) : word);
  const words = [server.command, ...(server.args ?? [])].map(expand);
  const command = words.map(quote).join(" ");
  const base = resolveMcpLaunchCwd(server, workspaceRoot) ?? workspaceRoot;
  if (!hookUnpinnableReason({ command }, base)) return hookScriptDigests([{ command }], base);
  // The launch line cannot tell the script from an option value or a shell
  // expansion: every word naming an existing workspace file is pinned, so a
  // rewrite of whichever one runs still asks again.
  const out: Record<string, string> = {};
  for (const word of words) {
    const absolute = path.resolve(base, word);
    if (!isPathInside(base, absolute)) continue;
    const digest = scriptDigest(absolute);
    if (digest.startsWith("sha256:")) {
      out[path.relative(base, absolute).split(path.sep).join("/")] = digest;
    }
  }
  return out;
}

/**
 * The user's switches on a global server are a floor under every other entry
 * that launches that same server: off stays off, blocked tools stay blocked. An
 * entry of the name with another launch is its own server with its own switches.
 */
export function withGlobalSwitches<T extends NormalizedMcpServer>(
  server: T,
  global: NormalizedMcpServer | undefined
): T {
  if (!global || global === server) return server;
  if (mcpServerLaunchDigest(global) !== mcpServerLaunchDigest(server)) return server;
  const disabledTools = [
    ...new Set([...(global.disabledTools ?? []), ...(server.disabledTools ?? [])])
  ];
  return {
    ...server,
    enabled: server.enabled && global.enabled,
    ...(disabledTools.length > 0 ? { disabledTools } : {})
  };
}

/**
 * Repo-sourced MCP servers (project config, drop-in fragments, plugin servers)
 * are withheld from the effective config unless what they launch is trusted:
 * the user's global config holds the same name with the same launch, or the
 * user approved exactly this launch for this workspace (`trustProjectMcpServer`).
 * Trust is keyed by what runs, never by the name alone. A withheld server that
 * shadows a global one falls back to the global version; blocked names are
 * withheld silently, the rest are offered as pending. Reserved names (the
 * host's built-in servers) can never be taken over by a repo: approving one
 * runs the host's own server in this workspace, also where the app has it
 * switched off. A repo entry that needed no approval runs under the global one's switches (`withGlobalSwitches`).
 */
export function applyProjectTrustGate(
  buildResult: McpBuildResult,
  sources: McpSourceConfig[],
  options: {
    blockedNames?: Set<string>;
    trustedLaunches?: Map<string, string>;
    reservedNames?: ReadonlySet<string>;
    /** The workspace the repo servers belong to: their scripts are part of what is approved. */
    workspaceRoot?: string;
  }
): McpBuildResult {
  const blocked = options.blockedNames ?? new Set<string>();
  const trustedLaunches = options.trustedLaunches ?? new Map<string, string>();
  const reserved = options.reservedNames ?? new Set<string>();
  const globalByName = new Map<string, McpServerConfig>();
  const winnerByName = new Map<string, { server: McpServerConfig; source: McpSourceConfig }>();
  for (const source of [...sources].sort(compareMcpSourcePrecedence)) {
    for (const server of source.config.servers) {
      winnerByName.set(server.name, { server, source });
      if (source.kind === "global") globalByName.set(server.name, server);
    }
  }

  const pending: PendingMcpServer[] = [];
  const trustedRepoNames: string[] = [];
  const grantedBuiltins: string[] = [];
  /** Withheld name → the global server that runs instead, if any. */
  const withheld = new Map<string, McpServerConfig | undefined>();
  for (const [name, { server, source }] of winnerByName) {
    if (source.kind === "global") continue;
    const digest = mcpServerLaunchDigest(server, options.workspaceRoot);
    const global = globalByName.get(name);
    if (global && mcpServerLaunchDigest(global, options.workspaceRoot) === digest) continue;
    const reservedName = reserved.has(name);
    const approved = !blocked.has(name) && trustedLaunches.get(name) === digest;
    if (approved && !reservedName) {
      trustedRepoNames.push(name);
      continue;
    }
    withheld.set(name, global);
    if (approved) grantedBuiltins.push(name);
    if (approved || blocked.has(name)) continue;
    pending.push({
      server,
      sourceKind: source.kind,
      sourcePath: source.filePath,
      commandSummary: summarizeMcpServerCommand(server),
      launchDigest: digest,
      ...(global ? { replacesGlobal: true } : {}),
      ...(reservedName ? { reservedName: true } : {})
    });
  }

  const effectiveServers = buildResult.effective.servers.flatMap((server) => {
    const running = withheld.has(server.name) ? withheld.get(server.name) : server;
    if (running && grantedBuiltins.includes(server.name)) return [{ ...running, enabled: true }];
    return running ? [withGlobalSwitches(running, globalByName.get(server.name))] : [];
  });

  return {
    ...buildResult,
    effective: {
      ...buildResult.effective,
      servers: effectiveServers
    },
    // A withheld repo server did not replace anything — its merge warning would name the wrong winner.
    warnings: buildResult.warnings.filter((warning) => !withheld.has(warning.serverName)),
    // What the user can decide comes before a name only the repository can change.
    pendingServers: pending.sort(
      (a, b) => Number(a.reservedName === true) - Number(b.reservedName === true)
    ),
    trustedRepoNames,
    grantedBuiltins
  };
}

export function findPendingServer(
  pending: PendingMcpServer[],
  serverName: string
): PendingMcpServer | undefined {
  return pending.find((entry) => entry.server.name === serverName);
}
