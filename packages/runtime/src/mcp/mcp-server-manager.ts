import fs from "node:fs";
import path from "node:path";

import { assertSupportedMcpTransport } from "./validator.js";
import { mcpBundlesRoot, removeMcpBundleDir } from "./mcpb-install.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { parsePastedMcpText } from "./mcp-paste-text.js";
import { readForeignMcpConfigs } from "./foreign-repo-config.js";
import { sharedMcpSecretVault, type McpSecretVault } from "./mcp-secret-vault.js";
import type { McpOAuthConfig } from "../contracts/mcp-types.js";
import type { McpProbeTarget, McpStdioProbeTarget } from "./mcp-preflight.js";

import {
  BUNDLED_MCP_SERVERS,
  bundledMcpSeedConfig,
  isBundledMcpName,
  type BundledMcpSurface
} from "./bundled-mcp.js";
import { droppedSecretIds } from "./mcp-secret-sealing.js";
import {
  mutateMcpConfig,
  readMcpConfigFile,
  readStoredMcpConfig,
  type McpConfig
} from "./mcp-config-store.js";
import { mergeEditedServer } from "./mcp-server-edit.js";
import { composeMcpServerList } from "./mcp-server-listing.js";
import { probeTargetOf } from "./mcp-probe-target.js";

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
  /** True for a project server the user blocked in this project; switching it on asks about it again. */
  blocked?: boolean;
  /** True for a project server another tool's repo file declares: listed, never edited or removed here. */
  readOnly?: boolean;
  /** Project-relative path of the file behind a `readOnly` row. */
  sourcePath?: string;
};

const UNRECOGNISED_PASTE =
  "Unrecognised MCP server. Paste server JSON (mcpServers, servers or one server object), a server URL, an install link or an install command such as `claude mcp add …` or `npx -y …`.";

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
    const appServers = this.readGlobal().servers;
    const foreign = scope === "global" ? [] : readForeignMcpConfigs(this.projectRoot());
    const project = scope === "global" ? [] : this.readProject().servers;
    return composeMcpServerList({ appServers, foreign, project }, surface);
  }

  /** Returns the servers written. */
  addProjectServer(serverJson: string): McpServerConfigLocal[] {
    const toAdd = this.serversToAdd(serverJson);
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
    const toAdd = this.serversToAdd(serverJson);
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
    return probeTargetOf(servers, () => this.projectRoot());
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

      result = mergeEditedServer(serverJson, updated, existing);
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

  /** `mutateMcpConfig` on one scope's file; the project's `.mokun` is opened through harness-fs. */
  private mutate(scope: "global" | "project", change: (cfg: McpConfig) => boolean | void): boolean {
    return mutateMcpConfig(
      this.configPath(scope),
      scope === "project" ? () => this.projectRoot() : undefined,
      change
    );
  }

  private serversToAdd(serverJson: string): McpServerConfigLocal[] {
    const servers = this.parsePastedServers(serverJson, true);
    if (servers.length === 0) throw new Error(UNRECOGNISED_PASTE);
    this.assertNoBundledNameClash(servers);
    return servers;
  }

  /** Pasted text in any form `parsePastedMcpText` reads: server JSON, a URL, an install link or command. */
  private parsePastedServers(serverJson: string, defaultEnabled: boolean): McpServerConfigLocal[] {
    const servers = parsePastedMcpText(serverJson, defaultEnabled);
    if (!servers) throw new Error(UNRECOGNISED_PASTE);
    for (const server of servers) assertSupportedMcpTransport(server.transport);
    return servers;
  }
}
