import fs from "node:fs";
import path from "node:path";

import { assertSupportedMcpTransport } from "./validator.js";
import { expandMcpLaunchPath, resolveMcpLaunchCwd } from "./launch-path.js";
import { isRecord } from "../utils/unknown-record.js";
import { mcpBundlesRoot, removeMcpBundleDir } from "./mcpb-install.js";
import { mcpServerLaunchDigest, withGlobalSwitches } from "./project-trust.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { openHarnessOwnedDirSync } from "../utils/harness-fs.js";
import { parsePastedMcpText } from "./mcp-paste-text.js";
import { readForeignMcpConfigs } from "./foreign-repo-config.js";
import { readMcpConfigDocument } from "./mcp-config-normalize.js";
import { sharedMcpSecretVault, type McpSecretVault } from "./mcp-secret-vault.js";
import { updateFileAtomic } from "../utils/atomic-write.js";
import type { McpOAuthConfig } from "../contracts/mcp-types.js";
import type { McpProbeTarget, McpStdioProbeTarget } from "./mcp-preflight.js";

import {
  BUNDLED_MCP_SERVERS,
  bundledMcpSeedConfig,
  bundledMcpSurfaces,
  isBundledMcpAvailableInSurface,
  isBundledMcpName,
  type BundledMcpSurface
} from "./bundled-mcp.js";
import { droppedSecretIds } from "./mcp-secret-sealing.js";

export type McpServerConfigLocal = {
  name: string;
  transport: string;
  enabled: boolean;
  timeoutMs: number;
  command?: string;
  args?: string[];
  url?: string;
  env?: Record<string, string>;
  headers?: Record<string, string>;
  /** Start folder of a stdio server; an installed `.mcpb` bundle starts in its own folder. */
  cwd?: string;
  /** Start a stdio server in the project folder (`McpServerConfig.startInProject`). */
  startInProject?: boolean;
  /** OAuth client options (pre-registered client, CIMD URL, grant, scope). */
  oauth?: McpOAuthConfig;
  disabledTools?: string[];
};

export type McpServerListEntry = McpServerConfigLocal & {
  scope?: "global" | "project";
  /** True for Mokun-shipped servers: toggleable, not removable/editable. */
  bundled?: boolean;
  /** Which GUI surfaces expose this bundled server (omit for user servers). */
  surfaces?: BundledMcpSurface[];
  /** False iff the project the list was asked for switched this server off for itself. */
  projectEnabled?: boolean;
  /** True for a project row that launches what the app's switched-off server launches: no project can turn it on. */
  offInApp?: boolean;
  /** True for a project server another tool's repo file declares: listed, never edited or removed here. */
  readOnly?: boolean;
  /** Project-relative path of the file behind a `readOnly` row. */
  sourcePath?: string;
};

type McpConfig = {
  schemaVersion: string;
  servers: McpServerConfigLocal[];
};

/**
 * Launch fields the edit sheet does not show (args, env, headers, cwd,
 * timeoutMs): an edit whose JSON leaves one out keeps the stored
 * value instead of dropping it. The sheet always writes `startInProject`, so it
 * is not kept: leaving it out turns it off.
 */
const FIELDS_KEPT_ON_EDIT = ["args", "env", "headers", "cwd", "timeoutMs"] as const;

function editedServerObject(serverJson: string): Record<string, unknown> | undefined {
  let document: unknown;
  try {
    document = JSON.parse(serverJson);
  } catch (error) {
    noteSuppressedError("mcp-server-manager.editedServerObject", error, "probe");
    return undefined;
  }
  if (!isRecord(document)) return undefined;
  if (isRecord(document.mcpServers)) {
    const first = Object.values(document.mcpServers)[0];
    return isRecord(first) ? first : undefined;
  }
  return document;
}

/**
 * Stored secrets (headers, env, OAuth) belong to the address or program they
 * were written for: an edit that points at another one starts without them.
 * `args` do not decide this: which argument names the program cannot be told
 * from a flag's value, and a wrong guess would delete a credential unasked.
 */
function pointsElsewhere(updated: McpServerConfigLocal, existing: McpServerConfigLocal): boolean {
  return (
    updated.transport !== existing.transport ||
    updated.url !== existing.url ||
    updated.command !== existing.command
  );
}

/** Credentials live in these files (as references), so only the owner reads them. */
const OWNER_ONLY = { mode: 0o600 } as const;

const KEPT_WHEN_POINTING_ELSEWHERE: ReadonlySet<string> = new Set(["timeoutMs"]);

function keptLaunchFields(
  serverJson: string,
  updated: McpServerConfigLocal,
  existing: McpServerConfigLocal
): Partial<McpServerConfigLocal> {
  const edited = editedServerObject(serverJson);
  if (!edited) return {};
  const elsewhere = pointsElsewhere(updated, existing);
  const stored = existing as Record<string, unknown>;
  const kept: Record<string, unknown> = {};
  for (const field of FIELDS_KEPT_ON_EDIT) {
    if (elsewhere && !KEPT_WHEN_POINTING_ELSEWHERE.has(field)) continue;
    if (!(field in edited) && stored[field] !== undefined) kept[field] = stored[field];
  }
  return kept;
}

export class McpServerManager {
  /** A function root follows the host's active workspace; a string pins one project. */
  constructor(
    private readonly configDir: string,
    private readonly workspaceRoot: string | (() => string),
    /** Where the secrets of a removed or edited-away reference are deleted; the shared vault by default. */
    private readonly vault?: Pick<McpSecretVault, "delete">
  ) {}

  /** The same global config, project scope pinned to `root`. */
  forWorkspace(root: string): McpServerManager {
    return new McpServerManager(this.configDir, root, this.vault);
  }

  /** Persist missing bundled servers into global mcp.json (idempotent). */
  ensureBundledServers(): void {
    this.ensureBundledServersSeeded();
  }

  /** `scope: "global"` lists the app's servers only, whatever project this manager is pinned to. */
  listServers(surface?: BundledMcpSurface, scope?: "global" | "project"): McpServerListEntry[] {
    this.ensureBundledServersSeeded();
    const decorate = (
      server: McpServerConfigLocal,
      scope: "global" | "project"
    ): McpServerListEntry => {
      if (!isBundledMcpName(server.name)) {
        return { ...withoutClientSecret(server), scope };
      }
      return {
        ...server,
        scope,
        bundled: true,
        surfaces: [...bundledMcpSurfaces(server.name)]
      };
    };

    const appServers = this.readGlobal().servers;
    const appByName = new Map(appServers.map((server) => [server.name, server]));
    // Compared as stored: a row loses its client secret, which is part of the launch.
    const underAppSwitches = (server: McpServerConfigLocal): McpServerConfigLocal =>
      withGlobalSwitches(server, appByName.get(server.name));
    const offInApp = (server: McpServerConfigLocal): { offInApp?: true } => {
      const app = appByName.get(server.name);
      return app && !app.enabled && mcpServerLaunchDigest(app) === mcpServerLaunchDigest(server)
        ? { offInApp: true }
        : {};
    };
    const global = appServers.map((server) => decorate(server, "global"));
    const foreign =
      scope === "global"
        ? []
        : readForeignMcpConfigs(this.projectRoot()).flatMap((file) =>
            file.servers.map((server): McpServerListEntry => ({
              ...withoutClientSecret(underAppSwitches(server)),
              ...offInApp(server),
              scope: "project",
              readOnly: true,
              sourcePath: file.relPath
            }))
          );
    const project =
      scope === "global"
        ? []
        : this.readProject().servers.map((server) => ({
            ...decorate(underAppSwitches(server), "project"),
            ...offInApp(server)
          }));
    const byName = new Map<string, McpServerListEntry>();
    for (const server of [...global, ...foreign, ...project]) byName.set(server.name, server);
    const all = [...byName.values()];
    if (!surface) return all;
    return all.filter(
      (server) => !server.bundled || isBundledMcpAvailableInSurface(server.name, surface)
    );
  }

  /** Returns the servers written. */
  addProjectServer(serverJson: string): McpServerConfigLocal[] {
    const toAdd = this.parsePastedServers(serverJson, true);
    this.assertNoBundledNameClash(toAdd);
    this.mutate("project", (cfg) => {
      for (const server of toAdd) {
        const idx = cfg.servers.findIndex((candidate) => candidate.name === server.name);
        if (idx >= 0) cfg.servers[idx] = server;
        else cfg.servers.push(server);
      }
    });
    return toAdd;
  }

  addGlobalServer(serverJson: string): void {
    const toAdd = this.parsePastedServers(serverJson, true);
    this.assertNoBundledNameClash(toAdd);
    this.mutate("global", (cfg) => {
      for (const server of toAdd) {
        const idx = cfg.servers.findIndex((candidate) => candidate.name === server.name);
        if (idx >= 0) cfg.servers[idx] = server;
        else cfg.servers.push(server);
      }
    });
  }

  /** First server in pasted JSON, for the `probeMcpServer` preflight: remote when it has a url, else the stdio launch. */
  resolveProbeTarget(serverJson: string): McpProbeTarget | McpStdioProbeTarget {
    const servers = this.parsePastedServers(serverJson, true);
    const remote = servers.find(
      (server) => typeof server.url === "string" && server.url.length > 0
    );
    if (remote?.url) {
      return {
        url: remote.url,
        transport: remote.transport === "sse" ? "sse" : "streamable-http",
        ...(remote.headers ? { headers: remote.headers } : {}),
        ...(remote.oauth ? { oauth: remote.oauth } : {})
      };
    }
    const local = servers.find((server) => server.command?.trim());
    if (!local?.command) throw new Error("Test connection needs a server with a url or a command.");
    const root = this.projectRoot();
    const cwd = resolveMcpLaunchCwd(local, root);
    return {
      command: expandMcpLaunchPath(local.command, root),
      ...(local.args?.length
        ? { args: local.args.map((arg) => expandMcpLaunchPath(arg, root)) }
        : {}),
      ...(local.env ? { env: local.env } : {}),
      ...(cwd ? { cwd } : {})
    };
  }

  /** Returns where the edited server now lives. */
  updateServer(
    name: string,
    serverJson: string,
    scope?: "global" | "project"
  ): { server: McpServerConfigLocal; scope: "global" | "project" } {
    if (isBundledMcpName(name)) {
      throw new Error(
        `Bundled MCP server "${name}" cannot be edited. Toggle it on or off instead.`
      );
    }

    if (scope !== "global") this.assertNotReadOnly(name);
    const requestedScope =
      scope ??
      (this.readProject().servers.some((server) => server.name === name) ? "project" : "global");
    let result: McpServerConfigLocal | undefined;
    let previous: McpServerConfigLocal | undefined;
    this.mutate(requestedScope, (cfg) => {
      const existingIdx = cfg.servers.findIndex((server) => server.name === name);
      if (existingIdx < 0) {
        throw new Error(`MCP server not found: ${name}`);
      }

      const existing = cfg.servers[existingIdx]!;
      const parsed = this.parsePastedServers(serverJson, existing.enabled);
      if (parsed.length !== 1) {
        throw new Error("Editing expects exactly one MCP server JSON object.");
      }

      const updated = parsed[0]!;
      if (isBundledMcpName(updated.name) && updated.name !== name) {
        throw new Error(
          `"${updated.name}" is a bundled MCP server name and cannot be used for a custom server.`
        );
      }
      const duplicateIdx = cfg.servers.findIndex(
        (server, idx) => idx !== existingIdx && server.name === updated.name
      );
      if (duplicateIdx >= 0) {
        throw new Error(`Another MCP server already uses the name: ${updated.name}`);
      }

      result = {
        ...updated,
        ...keptLaunchFields(serverJson, updated, existing),
        // JSON edit must not wipe a deny-list the tool toggles own, unless the
        // pasted JSON explicitly includes disabledTools.
        ...(updated.disabledTools
          ? { disabledTools: updated.disabledTools }
          : existing.disabledTools
            ? { disabledTools: existing.disabledTools }
            : {}),
        // Same for OAuth client options: the GUI edit JSON does not carry them
        // (they may hold a client secret), so an edit keeps the stored block.
        ...(updated.oauth
          ? {
              oauth: pointsElsewhere(updated, existing)
                ? updated.oauth
                : keepStoredClientSecret(updated.oauth, existing.oauth)
            }
          : existing.oauth
            ? {
                oauth: pointsElsewhere(updated, existing)
                  ? withoutSecret(existing.oauth)
                  : existing.oauth
              }
            : {})
      };
      previous = existing;
      cfg.servers[existingIdx] = result;
    });
    if (previous && result) this.releaseSecrets(droppedSecretIds(previous, result));
    return { server: result!, scope: requestedScope };
  }

  /** Flip the server's own `enabled` in `scope`'s config; without `scope` the project's entry wins over the app's. */
  toggleServer(name: string, enabled: boolean, scope?: "global" | "project"): void {
    this.ensureBundledServersSeeded();
    const flip = (cfg: McpConfig): boolean => {
      const idx = cfg.servers.findIndex((server) => server.name === name);
      if (idx < 0) return false;
      cfg.servers[idx] = { ...cfg.servers[idx], enabled } as McpServerConfigLocal;
      return true;
    };
    if (scope === "project") this.assertNotReadOnly(name);
    const scopes = scope ? [scope] : (["project", "global"] as const);
    if (scopes.some((candidate) => this.mutate(candidate, flip))) return;
    throw new Error(`MCP server not found: ${name}`);
  }

  removeServer(name: string): void {
    let dropped: McpServerConfigLocal | undefined;
    const drop = (cfg: McpConfig): boolean => {
      dropped = cfg.servers.find((server) => server.name === name);
      const had = dropped !== undefined;
      cfg.servers = cfg.servers.filter((server) => server.name !== name);
      return had;
    };
    if (isBundledMcpName(name)) {
      this.toggleServer(name, false);
      const removed = this.readBundledRemoved();
      removed.add(name);
      this.writeBundledRemoved(removed);
      this.mutate("global", drop);
      return;
    }
    if (this.mutate("project", drop)) return this.releaseDropped(dropped);
    if (!this.readGlobal().servers.some((server) => server.name === name)) {
      this.assertNotReadOnly(name);
    }
    const removed = this.readGlobal().servers.find((server) => server.name === name);
    if (this.mutate("global", drop)) {
      // A project file may name the same bundle folder; only an app-wide entry owns it.
      removeMcpBundleDir(mcpBundlesRoot(this.configDir), removed?.cwd);
      this.releaseDropped(dropped);
    }
  }

  private releaseDropped(server: McpServerConfigLocal | undefined): void {
    if (server) this.releaseSecrets(droppedSecretIds(server));
  }

  /** Best effort: a vault that cannot delete never fails the user's edit. */
  private releaseSecrets(ids: string[]): void {
    if (ids.length === 0) return;
    (this.vault ?? sharedMcpSecretVault()).delete(ids).catch((error: unknown) => {
      noteSuppressedError("mcp-server-manager.releaseSecrets", error, "best-effort");
    });
  }

  /** The servers one scope's own file stores, as written (references unexpanded). */
  storedServers(scope: "global" | "project"): McpServerConfigLocal[] {
    return (scope === "global" ? this.readGlobal() : this.readProject()).servers;
  }

  /** Rewrites the stored servers of one scope in place; the file is written only when one changed. */
  rewriteServers(
    scope: "global" | "project",
    rewrite: (server: McpServerConfigLocal) => McpServerConfigLocal
  ): boolean {
    return this.mutate(scope, (cfg) => {
      const next = cfg.servers.map(rewrite);
      if (JSON.stringify(next) === JSON.stringify(cfg.servers)) return false;
      cfg.servers = next;
      return true;
    });
  }

  /**
   * Per-tool deny list. Allowed for bundled servers — this is not a launch-config
   * edit, it only hides tools from the model.
   */
  setDisabledTools(name: string, disabledTools: string[]): void {
    this.ensureBundledServersSeeded();
    if (!this.readGlobal().servers.some((server) => server.name === name)) {
      this.assertNotReadOnly(name);
    }
    const names = [
      ...new Set(disabledTools.map((tool) => tool.trim()).filter((tool) => tool.length > 0))
    ].sort();

    const patch = (cfg: McpConfig): boolean => {
      const idx = cfg.servers.findIndex((server) => server.name === name);
      if (idx < 0) return false;
      const next = { ...cfg.servers[idx] } as McpServerConfigLocal;
      if (names.length > 0) next.disabledTools = names;
      else delete next.disabledTools;
      cfg.servers[idx] = next;
      return true;
    };

    if (this.mutate("project", patch) || this.mutate("global", patch)) return;
    throw new Error(`MCP server not found: ${name}`);
  }

  /**
   * Ensure every bundled server has a global mcp.json entry so enable/disable
   * persists like a normal server. Re-seeds if the user deleted the file entry
   * by hand — bundled servers are not removable from the product surface.
   */
  private ensureBundledServersSeeded(): void {
    // A file that exists but does not parse is someone's edit in progress: seeding leaves it alone.
    const file = this.configPath("global");
    if (fs.existsSync(file) && !readStoredMcpConfig(fs.readFileSync(file, "utf-8"))) return;
    const removed = this.readBundledRemoved();
    this.mutate("global", (cfg) => {
      let seeded = false;
      for (const def of BUNDLED_MCP_SERVERS) {
        if (removed.has(def.name)) continue;
        if (cfg.servers.some((server) => server.name === def.name)) continue;
        cfg.servers.push(bundledMcpSeedConfig(def));
        seeded = true;
      }
      return seeded;
    });
  }

  private bundledRemovedPath(): string {
    return path.join(this.configDir, "mcp-bundled-removed.json");
  }

  private readBundledRemoved(): Set<string> {
    try {
      const raw = JSON.parse(fs.readFileSync(this.bundledRemovedPath(), "utf-8")) as {
        removed?: string[];
      };
      return new Set((raw.removed ?? []).filter((name) => typeof name === "string"));
    } catch (error) {
      noteSuppressedError("mcp-server-manager.readBundledRemoved", error, "probe");
      return new Set();
    }
  }

  private writeBundledRemoved(removed: Set<string>): void {
    fs.mkdirSync(this.configDir, { recursive: true });
    fs.writeFileSync(
      this.bundledRemovedPath(),
      JSON.stringify({ removed: [...removed].sort() }, null, 2),
      { mode: 0o600 }
    );
  }

  private assertNoBundledNameClash(servers: McpServerConfigLocal[]): void {
    for (const server of servers) {
      if (isBundledMcpName(server.name)) {
        throw new Error(
          `"${server.name}" is a bundled MCP server. Toggle it in the MCP list instead of adding a duplicate.`
        );
      }
    }
  }

  /** Names the repo's files of other tools declare and `.mokun/mcp.json` does not: Mokun never writes those files. */
  private assertNotReadOnly(name: string): void {
    if (this.readProject().servers.some((server) => server.name === name)) return;
    const file = readForeignMcpConfigs(this.projectRoot()).find((entry) =>
      entry.servers.some((server) => server.name === name)
    );
    if (file) {
      throw new Error(
        `MCP server "${name}" comes from ${file.relPath}, which Mokun does not edit. Change it in that file, or switch it off for this project.`
      );
    }
  }

  private readGlobal(): McpConfig {
    return readMcpConfigFile(this.configPath("global"));
  }

  private readProject(): McpConfig {
    return readMcpConfigFile(this.configPath("project"));
  }

  private configPath(scope: "global" | "project"): string {
    return scope === "global"
      ? path.join(this.configDir, "mcp.json")
      : path.join(this.projectRoot(), ".mokun", "mcp.json");
  }

  private projectRoot(): string {
    return typeof this.workspaceRoot === "function" ? this.workspaceRoot() : this.workspaceRoot;
  }

  /**
   * Read-modify-write of one config file, atomic and against what is on disk
   * now: several runtimes (every code workspace, the chat runtime) share the
   * global file, and none may write back an older copy over another's change.
   * `change` edits the config in place (a change that throws writes nothing)
   * and may answer `false` for "nothing to do"; the file is written only when
   * its content changed. A file that does not parse reads as empty and is never
   * written over. Returns what `change` answered.
   */
  private mutate(scope: "global" | "project", change: (cfg: McpConfig) => boolean | void): boolean {
    let outcome: boolean | undefined;
    const configPath = this.configPath(scope);
    updateFileAtomic(
      configPath,
      (current) => {
        const stored = readStoredMcpConfig(current);
        const cfg = stored ?? emptyMcpConfig();
        outcome = change(cfg) !== false;
        if (!outcome) return undefined;
        if (!stored) {
          throw new Error(
            `${configPath} cannot be read as an MCP config, so it was not changed. Fix or remove the file, then try again.`
          );
        }
        const next = JSON.stringify(cfg, null, 2);
        if (current === undefined && cfg.servers.length === 0) return undefined;
        // The project's `.mokun` is a folder of a repository someone else may have written: no link is followed.
        if (scope === "project") openHarnessOwnedDirSync(this.projectRoot(), ".mokun");
        return next;
      },
      OWNER_ONLY
    );
    return outcome === true;
  }

  /** Pasted text in any form `parsePastedMcpText` reads: server JSON, a URL, an install link or command. */
  private parsePastedServers(serverJson: string, defaultEnabled: boolean): McpServerConfigLocal[] {
    const servers = parsePastedMcpText(serverJson, defaultEnabled);
    if (!servers) {
      throw new Error(
        "Unrecognised MCP server. Paste server JSON (mcpServers, servers or one server object), a server URL, an install link or an install command such as `claude mcp add …` or `npx -y …`."
      );
    }
    for (const server of servers) assertSupportedMcpTransport(server.transport);
    return servers;
  }
}

/**
 * Listings go to every client (incl. the iPhone companion over the LAN): a
 * pre-registered OAuth client secret never leaves mcp.json.
 */
function withoutClientSecret<T extends { oauth?: McpOAuthConfig }>(server: T): T {
  if (!server.oauth?.clientSecret) return server;
  const { clientSecret: _omitted, ...oauth } = server.oauth;
  return { ...server, oauth };
}

function withoutSecret(oauth: McpOAuthConfig): McpOAuthConfig {
  const { clientSecret: _omitted, ...rest } = oauth;
  return rest;
}

/** An edit that re-sends a listed block (secret stripped) keeps the stored secret. */
function keepStoredClientSecret(
  next: McpOAuthConfig,
  stored: McpOAuthConfig | undefined
): McpOAuthConfig {
  if (next.clientSecret || !stored?.clientSecret) return next;
  if (next.clientId && stored.clientId && next.clientId !== stored.clientId) return next;
  return { ...next, clientSecret: stored.clientSecret };
}

const emptyMcpConfig = (): McpConfig => ({ schemaVersion: "1.0.0", servers: [] });

/**
 * A stored `mcp.json`, read through the runtime's one normalizer: a
 * hand-written `mcpServers` file lists like a Mokun one (and is rewritten in
 * Mokun's shape on the next edit). No file, a blank one and `{}` are empty;
 * undefined = it holds something this cannot read.
 */
function readStoredMcpConfig(text: string | undefined): McpConfig | undefined {
  if (text === undefined || text.trim() === "") return emptyMcpConfig();
  try {
    const parsed: unknown = JSON.parse(text);
    if (isRecord(parsed) && Object.keys(parsed).length === 0) return emptyMcpConfig();
    return readMcpConfigDocument(parsed);
  } catch (error) {
    noteSuppressedError("mcp-server-manager.readStoredMcpConfig", error, "probe");
    return undefined;
  }
}

function readMcpConfigFile(configPath: string): McpConfig {
  const text = fs.existsSync(configPath) ? fs.readFileSync(configPath, "utf-8") : undefined;
  return readStoredMcpConfig(text) ?? emptyMcpConfig();
}
