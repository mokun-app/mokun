import type { AgentControllerDeps } from "./agent-controller-deps.js";
import { McpServerHold } from "../../tools/mcp-server-hold.js";
import {
  buildMcpServerCatalog,
  filterMcpServersToPool,
  mcpActivationPoolFromTools,
  omitDisabledMcpTools
} from "../../tools/mcp-tool-policy.js";
import { parseMcpServerId } from "../../tools/mcp-tool-names.js";
import { summarizeMcpServers, type ToolDiagnostics } from "../prepare-tools.js";
import { matchDeclaredMcpServersToPool } from "../../skills/skill-tool-vocabulary-declared.js";

function emptyToolDiagnostics(): ToolDiagnostics {
  return {
    profile: "code",
    visibleToolNames: [],
    alwaysOnToolNames: [],
    mcpToolNames: [],
    mcpServers: [],
    mcpConfiguredServerNames: [],
    mcpConnectedServerNames: [],
    mcpMissingServerNames: [],
    codeGraphVisible: false,
    codeGraphStatus: "not-visible",
    mcpStatus: "none",
    shellVisible: false,
    gitVisible: false,
    artifactToolsVisible: false,
    rerankedToolCount: 0,
    totalToolCount: 0,
    lazyMcpEnabled: false,
    taskEnabledMcpServerNames: [],
    mcpServerCatalog: []
  };
}

/**
 * What the MCP surface reads from the controller's dependencies. The server and
 * tool lists are also written here: a hot reload or a circuit-open strip
 * replaces them for every reader of the same object.
 */
export type McpSurfaceDeps = Pick<
  AgentControllerDeps,
  | "mcpTools"
  | "pinnedMcpToolNames"
  | "mcpConfiguredServerNames"
  | "mcpConnectedServerNames"
  | "mcpDisabledServerNames"
  | "mcpDisabledToolsByServer"
  | "getMcpUnavailableServers"
  | "getChatMcpServers"
  | "skillService"
>;

/**
 * The MCP half of a conversation's tool surface: which servers are task-enabled,
 * pinned or held, and the catalog snapshot the GUI reads.
 */
export class ControllerMcpSurface {
  toolDiagnostics: ToolDiagnostics = emptyToolDiagnostics();
  taskEnabledMcpServers = new Set<string>();
  /**
   * Inspector picker snapshot. Adds land immediately; drops wait for
   * compaction so a mid-session unpin does not rewrite the tool-block prefix.
   */
  inspectorTaskEnabledMcpServers: Set<string> | null = null;
  /**
   * Composer MCP pins for this conversation — the session `getChatMcpServers`
   * owner. Settings-pool membership is required; a new chat starts empty so
   * the model (or user) opts in.
   */
  sessionComposerMcpPins = new Set<string>();
  /** MCP servers the model loaded mid-session, held until compaction. */
  mcpServerHold = new McpServerHold();

  constructor(private readonly deps: McpSurfaceDeps) {}

  /** Session switch: enables, pins and holds belong to the conversation that made them. */
  resetForSession(): void {
    this.mcpServerHold.clear();
    this.inspectorTaskEnabledMcpServers = null;
    this.sessionComposerMcpPins.clear();
    this.taskEnabledMcpServers.clear();
  }

  /**
   * Compaction: release the task-enabled servers nothing pins and nothing used
   * this epoch. `usedToolNames` are the tool calls made since the last prune.
   */
  releaseUnusedServers(usedToolNames: readonly string[]): void {
    this.mcpServerHold.noteUsedToolNames(usedToolNames);
    this.mcpServerHold.pruneUnused();

    const pinned = new Set([
      ...this.sessionComposerMcpPins,
      ...(this.deps.getChatMcpServers?.() ?? [])
    ]);
    const skillMcpKeep = matchDeclaredMcpServersToPool(
      this.deps.skillService?.getActiveSkillDeclaredMcpServers?.() ?? [],
      this.resolveMcpActivationPool()
    );
    const keep = new Set<string>([
      ...pinned,
      ...(this.inspectorTaskEnabledMcpServers ?? []),
      ...this.mcpServerHold.active(),
      ...skillMcpKeep
    ]);
    for (const server of [...this.taskEnabledMcpServers]) {
      if (!keep.has(server)) this.taskEnabledMcpServers.delete(server);
    }
  }

  /** Hot-reloaded MCP tool set (toggle / add / remove server). */
  applyMcpToolsUpdate(
    tools: NonNullable<AgentControllerDeps["mcpTools"]>,
    pinnedNames?: string[],
    configuredServerNames?: string[],
    connectedServerNames?: string[],
    disabledServerNames?: string[],
    disabledToolsByServer?: Record<string, string[]>
  ): void {
    this.deps.mcpTools = tools;
    this.deps.pinnedMcpToolNames = pinnedNames ?? [];
    if (configuredServerNames !== undefined) {
      this.deps.mcpConfiguredServerNames = configuredServerNames;
    }
    if (connectedServerNames !== undefined) {
      this.deps.mcpConnectedServerNames = connectedServerNames;
    }
    if (disabledServerNames !== undefined) {
      this.deps.mcpDisabledServerNames = disabledServerNames;
    }
    if (disabledToolsByServer !== undefined) {
      this.deps.mcpDisabledToolsByServer = disabledToolsByServer;
    }
    this.pruneMcpServersOutsidePool();
    this.refreshMcpCatalogSnapshot();
  }

  applyMcpDisabledTools(disabledToolsByServer: Record<string, string[]>): void {
    this.deps.mcpDisabledToolsByServer = disabledToolsByServer;
    this.refreshMcpCatalogSnapshot();
  }

  /** Circuit-open strip of one server. Returns false for a blank id (no-op). */
  stripMcpServer(serverId: string): boolean {
    const normalized = serverId.trim();
    if (!normalized) return false;
    const remaining = (this.deps.mcpTools ?? []).filter((tool) => {
      if (tool.serverId === normalized) return false;
      return parseMcpServerId(tool.name) !== normalized;
    });
    const connected = (this.deps.mcpConnectedServerNames ?? []).filter((id) => id !== normalized);
    this.deps.mcpTools = remaining;
    this.deps.mcpConnectedServerNames = connected;
    this.taskEnabledMcpServers.delete(normalized);
    this.mcpServerHold.drop(normalized);
    this.refreshMcpCatalogSnapshot();
    return true;
  }

  isMcpServerAvailable(serverId: string): boolean {
    const normalized = serverId.trim();
    if (!normalized) return false;
    const unavailable = new Set(this.deps.getMcpUnavailableServers?.() ?? []);
    if (unavailable.has(normalized)) return false;
    const connected = this.deps.mcpConnectedServerNames;
    if (connected && connected.length > 0) return connected.includes(normalized);
    return (this.deps.mcpTools ?? []).some(
      (tool) => tool.serverId === normalized || parseMcpServerId(tool.name) === normalized
    );
  }

  /**
   * Populate the MCP server catalog (and connected/configured names) into the
   * diagnostics snapshot as soon as tools are known — before the first turn —
   * so the chat MCP picker lists connected servers immediately on connect. A
   * full run later recomputes the complete diagnostics in prepareTools.
   */
  refreshMcpCatalogSnapshot(): void {
    const allMcpTools = this.deps.mcpTools ?? [];
    const mcpTools = omitDisabledMcpTools(allMcpTools, this.deps.mcpDisabledToolsByServer);
    const connected =
      this.deps.mcpConnectedServerNames ??
      summarizeMcpServers(allMcpTools.map((tool) => tool.name)).map((server) => server.name);
    const unavailable = this.resolveMcpUnavailableServers();
    this.toolDiagnostics = {
      ...this.toolDiagnostics,
      mcpServerCatalog: buildMcpServerCatalog(mcpTools, new Set(), this.taskEnabledMcpServers, {
        excludeServerIds: this.deps.mcpDisabledServerNames,
        pinnedToolNames: this.deps.pinnedMcpToolNames
      }),
      mcpConnectedServerNames: [...connected].sort(),
      mcpMissingServerNames: [
        ...new Set([
          ...(this.deps.mcpConfiguredServerNames ?? []).filter((name) => !connected.includes(name)),
          ...unavailable
        ])
      ].sort(),
      ...(this.deps.mcpConfiguredServerNames
        ? { mcpConfiguredServerNames: [...this.deps.mcpConfiguredServerNames].sort() }
        : {})
    };
  }

  resolveMcpUnavailableServers(): string[] {
    const disabled = new Set(this.deps.mcpDisabledServerNames ?? []);
    return [...new Set(this.deps.getMcpUnavailableServers?.() ?? [])]
      .map((name) => name.trim())
      .filter((name) => name.length > 0 && !disabled.has(name))
      .sort();
  }

  /** Connected minus settings-disabled — the only servers a session or the model may load. */
  private resolveMcpActivationPool(): Set<string> {
    return mcpActivationPoolFromTools(this.deps.mcpTools, this.deps.mcpDisabledServerNames);
  }

  private pruneMcpServersOutsidePool(): void {
    const pool = this.resolveMcpActivationPool();
    for (const server of [...this.taskEnabledMcpServers]) {
      if (!pool.has(server)) {
        this.taskEnabledMcpServers.delete(server);
        this.mcpServerHold.drop(server);
      }
    }
    if (this.inspectorTaskEnabledMcpServers) {
      for (const server of [...this.inspectorTaskEnabledMcpServers]) {
        if (!pool.has(server)) this.inspectorTaskEnabledMcpServers.delete(server);
      }
    }
    for (const server of [...this.sessionComposerMcpPins]) {
      if (!pool.has(server)) this.sessionComposerMcpPins.delete(server);
    }
  }

  seedAutoAttachedMcpServers(serverIds: Iterable<string>): void {
    const pool = this.resolveMcpActivationPool();
    let added = false;
    for (const raw of serverIds) {
      const id = raw.trim();
      if (!id || !pool.has(id)) continue;
      if (!this.taskEnabledMcpServers.has(id)) {
        this.taskEnabledMcpServers.add(id);
        added = true;
      }
    }
    if (added) {
      this.refreshMcpCatalogSnapshot();
    }
  }

  /**
   * Inspector / explicit picker: ADD immediately so newly chosen servers
   * are callable. Drops wait for compaction — replacing the live set here
   * would yank schemas out of the prefix and force a full KV re-prefill.
   */
  setInspectorTaskEnabledMcpServers(servers: string[]): void {
    const pool = this.resolveMcpActivationPool();
    const next = new Set(filterMcpServersToPool(servers, pool));
    this.inspectorTaskEnabledMcpServers = next;
    for (const server of next) this.taskEnabledMcpServers.add(server);
  }
}
