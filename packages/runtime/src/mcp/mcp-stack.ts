// ── One project's MCP stack ───────────────────────────────────────────────
// What one project's chats share: the servers its config resolves to, the
// bridge that lists their tools, and the surface derived from both. A server
// another project launches identically is the same pooled client
// (`McpClientPool`), so a global server runs once per runtime.
import fs from "node:fs";

import { McpToolBridge } from "./mcp-tool-bridge.js";
import { createMcpToolOwnership, type McpToolOwnership } from "./mcp-tool-ownership.js";
import { createToolSurfaceTrust, pendingToolSurfaces } from "./mcp-tool-surface-trust.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { sharedOsSecretStore } from "../utils/os-secret-store.js";
import type { McpClientHandlers, McpListKind } from "./mcp-capabilities.js";
import type { McpClientPool } from "./mcp-client-pool.js";
import type { mirrorMcpServerSkills, removeMcpSkillMirror } from "./mcp-skill-mirror.js";
import type { StdioMcpClient } from "./stdio-client.js";
import type { ToolImageDeps } from "../tools/tool-result-vision.js";

import { projectMcpConfigPaths } from "./mcp-config-watch.js";
import { CODEGRAPH_SERVER_ID, isCodegraphServer } from "./codegraph-server-identity.js";
import { createMcpListChangeScheduler, replaceServerTools } from "./mcp-list-change.js";
import {
  type createEnabledMcpClient,
  type loadEnabledMcpServers,
  mcpClientKey,
  mcpOAuthStorageDir,
  resolveMcpDisabledServerNames,
  type EnabledMcpServer
} from "./mcp-runtime.js";
import {
  connectedConfiguredMcpServerNames,
  defaultPinnedMcpToolNames,
  type BridgedMcpTool
} from "./mcp-connected-servers.js";

/** What a chat of the project is handed: tools and the name lists that describe them, derived once. */
export interface McpSurface {
  tools: BridgedMcpTool[];
  pinned: string[];
  configured: string[];
  connected: string[];
  disabledNames: string[];
  disabledTools: Record<string, string[]>;
}

/** The disk and process work of a stack. */
export interface McpStackIo {
  loadEnabledServers: typeof loadEnabledMcpServers;
  createClient: typeof createEnabledMcpClient;
  mirrorSkills: typeof mirrorMcpServerSkills;
  removeSkillMirror: typeof removeMcpSkillMirror;
}

/** What a stack needs from the runtime around it. */
export interface McpStackHost {
  readonly configDir: string;
  readonly isChatMode: boolean;
  readonly workspaceRoot: string;
  readonly pool: McpClientPool<McpStack>;
  /** The project's own `mcpEnabled` (it inherits the process value until it stores one). */
  mcpEnabled(root: string): boolean;
  /** Server names the project switched off for itself (its own settings file). */
  disabledServersOf(root: string): string[];
  /** Handlers for a pooled client, answering for every stack that holds it. */
  handlersFor(holders: () => ReadonlySet<McpStack>): McpClientHandlers;
  /** The stack's surface changed: push it to the project's chats. */
  surfaceChanged(stack: McpStack): void;
  /** A server's circuit opened: the project's running chats drop its tools. */
  serverUnavailable(stack: McpStack, serverId: string): void;
  /** The project's mirrored MCP server skills changed on disk: its skill catalog is discovered again. */
  skillsChanged(root: string): void;
  /** A newer stack of the project exists: the mirror on disk is its, not the released stack's. */
  projectHasStack(root: string): boolean;
  /** The set of stacks holding pooled servers changed, and with it the roots those servers see. */
  rootsChanged(): void;
  reportError(source: string, error: unknown): void;
  /** Where an image in a tool result of `sessionId` is attached. */
  imageDepsFor(sessionId: string | undefined): ToolImageDeps;
  /** Reading the server config, starting a client and mirroring server skills: done by the host. */
  readonly io: McpStackIo;
  /** The workspace's code index, made ready before the first launch in code mode. */
  ensureCodegraphReady(root: string): Promise<void>;
  /** The client of the workspace's own CodeGraph server, attached under `id`. */
  createCodegraphClient(root: string, id: string): StdioMcpClient;
}

/**
 * Change stamp of the project MCP config. The workspace watcher skips `.mokun`,
 * so a repo edit of it would otherwise wait for an unrelated reload.
 */
function projectMcpConfigStamp(root: string): string {
  return projectMcpConfigPaths(root)
    .map((file) => {
      const stat = fs.statSync(file, { throwIfNoEntry: false });
      return stat ? `${stat.mtimeMs}:${stat.size}` : "-";
    })
    .join("|");
}

/**
 * Reload attempts after a server fails to connect.
 * @provenance design
 */
const MAX_MCP_RETRIES = 3;
/**
 * Spacing of those attempts, times the attempt number.
 * @provenance design
 */
const MCP_RETRY_STEP_MS = 1500;

export class McpStack {
  readonly bridge = new McpToolBridge();
  readonly ownership: McpToolOwnership = createMcpToolOwnership(() => this.tools);
  tools: BridgedMcpTool[] = [];
  enabledServers: EnabledMcpServer[] = [];
  connected: string[] = [];
  total = 0;
  private mcpOn = true;
  private disabledNames: string[] = [];
  private disabledTools: Record<string, string[]> = {};
  private stamp = "";
  /** What the last config read made of the servers: an edit that leaves it unchanged reloads nothing. */
  private applied = "";
  private externalEdit: Promise<void> | null = null;
  private externalEditAgain = false;
  private released = false;
  private started: Promise<void> | null = null;
  private configRead: Promise<void> | null = null;
  private chain: Promise<void> = Promise.resolve();
  private reloadQueued = false;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private retryAttempt = 0;
  /** Servers whose tools wait for the user's approval: their skills wait too. */
  private heldServers: readonly string[] = [];
  private readonly listChanges = createMcpListChangeScheduler((serverId) => {
    const run = this.chain.then(() => this.refreshServerTools(serverId));
    // The scheduler reports a failed refresh; the chain must outlive it.
    this.chain = run.catch((error: unknown) => {
      noteSuppressedError("mcp-stack.listChanges", error, "best-effort");
    });
    return run;
  });

  constructor(
    readonly root: string,
    private readonly host: McpStackHost
  ) {
    this.bridge.setOnServerUnavailable((serverId) => this.dropServerTools(serverId));
    this.bridge.setImageDeps((sessionId) => this.host.imageDepsFor(sessionId));
  }

  surface(): McpSurface {
    return {
      tools: this.tools,
      pinned: defaultPinnedMcpToolNames(this.tools, this.enabledServers),
      configured: this.mcpOn ? this.enabledServers.map((server) => server.name) : [],
      connected: this.connected,
      disabledNames: this.disabledNames,
      disabledTools: this.disabledTools
    };
  }

  /** The project's per-server tool deny lists changed on disk. */
  async refreshDisabledTools(): Promise<void> {
    try {
      const read = await this.loadConfig();
      // A file caught mid-write would read as fewer blocked tools.
      if (this.released || read.unreadable.length > 0) return;
      this.disabledTools = read.disabledTools;
      this.host.surfaceChanged(this);
    } catch (error) {
      this.host.reportError("mcp", error);
    }
  }

  /** Forward a pooled server's list-changed notification to this stack's refresher. */
  notifyListChanged(serverId: string, kind: McpListKind): void {
    this.listChanges.notify(serverId, kind);
    // A server's skills are resources: a changed resource list may be a changed skill.
    if (kind === "resources") this.chain = this.chain.then(() => this.mirrorSkills());
  }

  /**
   * Read the project's server config without launching anything (names for the
   * pickers). A load that starts meanwhile reads for itself; once it has applied
   * its config, this older read has nothing to say any more.
   */
  prime(): Promise<void> {
    if (this.configRead) return this.configRead;
    this.stamp = projectMcpConfigStamp(this.root);
    this.configRead = this.loadConfig().then(
      (read) => {
        if (this.released || this.applied !== "") return;
        this.applyConfig(read);
        this.host.surfaceChanged(this);
      },
      (error: unknown) => this.host.reportError("mcp", error)
    );
    return this.configRead;
  }

  isStarted(): boolean {
    return this.started !== null;
  }

  /** Launch the servers on first need; a changed project config or toggle reloads. */
  async ready(): Promise<void> {
    this.started ??= (async () => {
      if (!this.host.isChatMode) {
        await this.host.ensureCodegraphReady(this.root).catch((error: unknown) => {
          noteSuppressedError("mcp-stack.ready", error, "probe");
        });
      }
      await this.reload();
      this.host.rootsChanged();
    })().catch((error: unknown) => {
      this.started = null;
      throw error;
    });
    await this.started;
    if (this.stale()) await this.reload();
  }

  /** Reconnect from the current config; one reload runs at a time, a queued one covers every later request. */
  reload(): Promise<void> {
    if (this.reloadQueued) return this.chain;
    this.reloadQueued = true;
    this.chain = this.chain.then(() => {
      this.reloadQueued = false;
      return this.released ? undefined : this.load();
    });
    return this.chain;
  }

  /** The project has no live chat: its own servers close, the ones other stacks hold stay. */
  async release(): Promise<void> {
    this.released = true;
    this.listChanges.dispose();
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    await this.chain.catch((error: unknown) => {
      noteSuppressedError("mcp-stack.release", error, "best-effort");
    });
    await this.bridge.shutdown();
    this.bridge.clearClients();
    await this.host.pool.retain(this);
    this.host.rootsChanged();
    if (!this.host.projectHasStack(this.root) && this.host.io.removeSkillMirror(this.root)) {
      this.host.skillsChanged(this.root);
    }
  }

  /** Servers named in `candidates` whose tools the rug-pull guard holds back until the user approves. */
  private holdAwaitingToolTrust(
    tools: BridgedMcpTool[],
    candidates: string[]
  ): { tools: BridgedMcpTool[]; held: string[] } {
    const pending = new Set(
      pendingToolSurfaces(this.host.configDir, this.root).map((entry) => entry.serverName)
    );
    const held = candidates.filter((id) => pending.has(id) && !this.bridge.isHostOwned(id));
    if (held.length === 0) return { tools, held };
    for (const id of held) this.bridge.getHealth().markAwaitingTrust(id);
    const isHeld = (tool: BridgedMcpTool): boolean =>
      held.some((id) => tool.serverId === id || tool.name.startsWith(`mcp_${id}_`));
    return { tools: tools.filter((tool) => !isHeld(tool)), held };
  }

  private stale(): boolean {
    return (
      projectMcpConfigStamp(this.root) !== this.stamp ||
      this.host.mcpEnabled(this.root) !== this.mcpOn
    );
  }

  private async loadConfig(): Promise<
    Awaited<ReturnType<typeof loadEnabledMcpServers>> & { mcpOn: boolean }
  > {
    const mcpOn = this.host.mcpEnabled(this.root);
    const mcp = await this.host.io.loadEnabledServers(
      {
        configDir: this.host.configDir,
        workspaceRoot: this.root,
        surface: this.host.isChatMode ? "chat" : "code"
      },
      this.host.disabledServersOf(this.root)
    );
    return { ...mcp, mcpOn };
  }

  private applyConfig(
    read: Awaited<ReturnType<typeof loadEnabledMcpServers>> & { mcpOn: boolean }
  ) {
    this.mcpOn = read.mcpOn;
    this.enabledServers = read.enabled;
    this.total = read.total;
    this.disabledNames = resolveMcpDisabledServerNames(read, read.mcpOn);
    this.disabledTools = read.disabledTools;
    this.applied = JSON.stringify(read);
  }

  private async readConfig(): Promise<
    Awaited<ReturnType<typeof loadEnabledMcpServers>> & { mcpOn: boolean }
  > {
    this.stamp = projectMcpConfigStamp(this.root);
    const read = await this.loadConfig();
    this.applyConfig(read);
    return read;
  }

  /**
   * A config file changed on disk (not through the GUI): apply it like a GUI
   * edit — a reload, which keeps every pooled client whose launch is unchanged.
   * A file that cannot be read right now (mid-write, invalid JSON) keeps the
   * current servers; the next change event tries again. Edits apply one at a
   * time: a notification that arrives during a reload (file events can come
   * late, in two bursts) runs once after it, against the fingerprint it stored.
   */
  applyExternalEdit(): Promise<void> {
    if (this.externalEdit) {
      this.externalEditAgain = true;
      return this.externalEdit;
    }
    this.externalEdit = (async () => {
      do {
        this.externalEditAgain = false;
        await this.applyExternalEditOnce();
      } while (this.externalEditAgain);
    })().finally(() => {
      this.externalEdit = null;
    });
    return this.externalEdit;
  }

  private async applyExternalEditOnce(): Promise<void> {
    if (this.released) return;
    const stamp = projectMcpConfigStamp(this.root);
    const read = await this.loadConfig();
    if (read.unreadable.length > 0) {
      noteSuppressedError(
        "mcp-stack.externalEdit",
        new Error(`MCP config not applied, unreadable: ${read.unreadable.join(", ")}`),
        "probe"
      );
      return;
    }
    if (JSON.stringify(read) === this.applied) return;
    if (this.started) {
      await this.reload();
      return;
    }
    this.stamp = stamp;
    this.applyConfig(read);
    this.host.surfaceChanged(this);
  }

  /** The bridge's clients for the config just read: pooled ones are shared, the rest are this stack's. */
  private async attachClients(mcp: {
    enabled: EnabledMcpServer[];
    mcpOn: boolean;
    awaitingTrust: string[];
  }): Promise<void> {
    const { bridge, host } = this;
    await bridge.shutdown();
    bridge.clearClients();
    bridge.getHealth().reset();
    for (const name of mcp.awaitingTrust) bridge.getHealth().markAwaitingTrust(name);
    // Changed tools park under the workspace the pending list reads them from.
    bridge.setToolSurfaceTrust(createToolSurfaceTrust(host.configDir, this.root));
    const keep = new Set<string>();
    if (mcp.mcpOn) {
      for (const server of mcp.enabled) {
        const key = mcpClientKey(server, this.root);
        const { client, handle } = host.pool.acquire(key, this, (holders) =>
          host.io.createClient(server, {
            oauthStorageDir: mcpOAuthStorageDir(host.configDir),
            // OAuth tokens sealed under a Keychain / Secret Service key.
            oauthSecretStore: sharedOsSecretStore(),
            workspaceRoot: this.root,
            handlers: host.handlersFor(holders)
          })
        );
        bridge.addClient(client, handle, {
          hostOwned: server.kind === "stdio" && server.hostOwned === true
        });
        keep.add(key);
      }
      this.attachCodeWorkspaceCodegraph(mcp.enabled);
    }
    await host.pool.retain(this, keep);
  }

  /** Chat never auto-attaches CodeGraph: its watcher writes the shared SQLite DB of a source root open elsewhere. */
  private attachCodeWorkspaceCodegraph(enabled: EnabledMcpServer[]): void {
    if (this.host.isChatMode || enabled.some(isCodegraphServer)) return;
    this.bridge.addClient(
      this.host.createCodegraphClient(this.root, CODEGRAPH_SERVER_ID),
      undefined,
      { hostOwned: true }
    );
  }

  private async load(): Promise<void> {
    try {
      const mcp = await this.readConfig();
      await this.attachClients(mcp);
      await this.bridge.initialize();
      // A server with withheld tools waits for the user's approval: it is
      // neither a failure nor worth a retry, and clients see it as unavailable.
      const { tools, held } = this.holdAwaitingToolTrust(
        await this.bridge.getTools(),
        mcp.enabled.map((server) => server.name)
      );
      this.tools = tools;
      // Enabled config alone is not enough: a local HTTP MCP may be down or
      // still starting, and the model only sees tools that listed successfully.
      this.connected = connectedConfiguredMcpServerNames(tools, mcp.mcpOn ? mcp.enabled : []);
      this.host.surfaceChanged(this);
      this.heldServers = held;
      await this.mirrorSkills();
      this.scheduleRetryForMissing(mcp.enabled, held);
    } catch (error) {
      this.host.reportError("mcp", error);
      this.scheduleRetry("reload error");
    }
  }

  private scheduleRetryForMissing(enabled: EnabledMcpServer[], held: string[]): void {
    const connected = new Set(this.connected);
    // A sign-in the user left unfinished waits for the user like a held server:
    // a timed retry would only open the browser again.
    const awaitingUser = new Set([...held, ...this.bridge.getHealth().listAwaitingAuthorization()]);
    const missing = enabled
      .filter((server) => !connected.has(server.name) && !awaitingUser.has(server.name))
      .map((server) => server.name);
    if (missing.length === 0) {
      this.retryAttempt = 0;
      return;
    }
    console.warn(`[mcp] Some servers failed to connect: ${missing.join(", ")}`);
    this.scheduleRetry("missing configured servers");
  }

  private scheduleRetry(reason: string): void {
    if (this.retryTimer || this.released || this.retryAttempt >= MAX_MCP_RETRIES) return;
    this.retryAttempt += 1;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      console.warn(`[mcp] Retrying MCP tool reload after ${reason} (attempt ${this.retryAttempt})`);
      void this.reload();
    }, MCP_RETRY_STEP_MS * this.retryAttempt);
    this.retryTimer.unref?.();
  }

  /** Mirror the skills of the connected servers (a held one's wait for approval); the catalog follows a change. */
  private async mirrorSkills(): Promise<void> {
    if (this.released) return;
    const held = new Set(this.heldServers);
    const servers = this.mcpOn
      ? this.bridge.connectedSdkClients().filter((server) => !held.has(server.serverId))
      : [];
    try {
      const report = await this.host.io.mirrorSkills(this.root, servers);
      for (const refusal of report.refused) {
        const skill = refusal.skill ? ` skill ${refusal.skill}` : " skills";
        console.warn(`[mcp:${refusal.server}]${skill} not mirrored: ${refusal.reason}`);
      }
      if (report.changed) this.host.skillsChanged(this.root);
    } catch (error) {
      this.host.reportError("mcp-skills", error);
    }
  }

  /** A server's list-changed notification re-lists only that server's tools. */
  private async refreshServerTools(serverId: string): Promise<void> {
    const reserved = this.tools.filter((t) => t.serverId !== serverId).map((t) => t.name);
    const fresh = await this.bridge.getServerTools(serverId, reserved);
    if (!fresh || this.released) return;
    const next = replaceServerTools(this.tools, serverId, fresh);
    // A tool the rug-pull guard withheld puts the server on the awaiting-trust
    // plane even when the listing it leaves is unchanged, so the surface is
    // re-applied: that is what makes clients re-fetch the pending approvals.
    const { tools, held } = this.holdAwaitingToolTrust(next.tools, [serverId]);
    if (!next.changed && held.length === 0) return;
    this.tools = tools;
    console.log(`[mcp:${serverId}] tools changed — surface updated`);
    this.connected = connectedConfiguredMcpServerNames(
      tools,
      this.mcpOn ? this.enabledServers : []
    );
    this.host.surfaceChanged(this);
  }

  /** When a server's circuit opens mid-session its tools go, so the model cannot keep thrashing it. */
  private dropServerTools(serverId: string): void {
    console.warn(`[mcp] circuit open for ${serverId} — stripping tools`);
    this.tools = this.tools.filter(
      (tool) => tool.serverId !== serverId && !tool.name.startsWith(`mcp_${serverId}_`)
    );
    this.connected = connectedConfiguredMcpServerNames(
      this.tools,
      this.mcpOn ? this.enabledServers : []
    );
    this.host.surfaceChanged(this);
    this.host.serverUnavailable(this, serverId);
  }
}
