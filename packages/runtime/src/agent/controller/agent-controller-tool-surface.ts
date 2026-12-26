/**
 * Session-scoped tool surface owned by {@link AgentController}: task-enabled
 * MCP servers, composer/inspector MCP pins, held MCP servers, the monotonic
 * exposed-tool list, and the diagnostics snapshot the GUI reads.
 *
 * The tool block sits at the front of the prompt prefix, so this state only
 * grows mid-session; drops wait for compaction ({@link pruneAutoSurfaceAtCompaction})
 * or a session switch ({@link resetForSession}).
 */
import type { AgentStore } from "../store/agent-store.js";
import type { AgentControllerDeps } from "./agent-controller-deps.js";
import type { ToolDescriptor } from "../sub-agent.js";
import type {
  ProviderToolCall,
  ProviderToolDefinition
} from "../../provider/openai-compatible-gateway.js";
import {
  resolveChatClientProfile,
  type ChatClientProfile
} from "../../tools/chat-tool-profiles.js";
import { resolveChatDeferredToolNames } from "../../tools/chat-tool-surface.js";
import { McpServerHold } from "../../tools/mcp-server-hold.js";
import {
  buildMcpServerCatalog,
  filterMcpServersToPool,
  mcpActivationPoolFromTools,
  omitDisabledMcpTools
} from "../../tools/mcp-tool-policy.js";
import { parseMcpServerId } from "../../tools/mcp-tool-names.js";
import {
  prepareControllerTools,
  readChatProjectFacts,
  summarizeMcpServers,
  type ChatProjectFacts,
  type ToolDiagnostics
} from "../prepare-tools.js";
import { buildFrozenWireToolSpecs } from "../../tools/wire-tool-specs.js";
import { sharesSerialLane } from "../../provider/serving-slots.js";
import { withSerialLaneNote } from "../spawn-sub-agent-tool.js";
import { readCodeSessionFacts, resolveCodeDeferredToolNames } from "../code-surface-policy.js";
import { CHAT_SURFACE_SENTINEL } from "../prepare-tools-shared.js";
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

export class ControllerToolSurface {
  /**
   * Router tool names already exposed in this session, in first-exposure order.
   * Keeps the tool surface monotonic so a follow-up never drops or reorders the
   * schema — the tool block sits at the front of the prefix, so any change
   * re-prefills the whole conversation. Cleared on session switch.
   */
  sessionExposedToolNames: string[] = [];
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
  /** Lifecycle-log index already consumed by auto-surface usage tracking. */
  autoSurfaceUseWatermark = 0;
  lastPrepareQuery = "";
  /** MCP servers the model loaded mid-session, held until compaction. */
  mcpServerHold = new McpServerHold();
  /**
   * Description served for each MCP tool already on the wire this session. A
   * server that reconnects with reworded descriptions must not rewrite the
   * warm tool block; parameter changes still pass (a real capability change).
   * Released at compaction (a sanctioned rewrite) and on session switch.
   */
  mcpDescriptionPins = new Map<string, string>();
  /**
   * Tool profile of this conversation, latched at its first prepare: a design
   * project's output type narrows the builtin block, which must not change
   * mid-session (KV). Cleared on session switch.
   */
  private sessionToolProfile: ChatClientProfile | undefined;
  /**
   * Browser Developer mode, latched at the first prepare like the profile: it
   * decides which `browser` actions the schema offers, so it must not change
   * mid-session (KV). Turning it on later reaches the model with the next
   * conversation; the handler reads the live setting. Cleared on session switch.
   */
  private sessionBrowserDeveloperMode: boolean | undefined;
  /**
   * Builtins kept off the wire (the surface's default pool, chat switches), as the last prepare's pool holds them.
   * Search and capability-call admission reach them by name; running one never
   * changes the tool block.
   */
  deferredBuiltinTools: readonly ToolDescriptor[] = [];
  /** Wire-rendered card of a deferred builtin, built once per name (what `search_mcp_tools` returns). */
  private readonly deferredWireCards = new Map<
    string,
    { description?: string; parameters?: Record<string, unknown> }
  >();
  /**
   * The builtins kept off the wire, latched at the session's first prepare
   * like the browser mode: the tool block and the names `search_mcp_tools`
   * announces both follow it, so a Settings change or a new notebook reaches
   * the next conversation only. Cleared on session switch.
   */
  private sessionDeferred: ReadonlySet<string> | undefined;
  /** Memory / manifest facts read at the session's first prepare: the project tools never follow a later switch. */
  private sessionChatProjectFacts: ChatProjectFacts | undefined;
  private sessionBrowserChromeEngine: boolean | undefined;
  /**
   * Whether sub-agents would queue one at a time behind this chat on its own
   * one-slot server, latched at the first prepare: it adds a sentence to the
   * `spawn_subagent` card, so it must not follow a later probe (KV). An
   * unanswered probe latches false. Cleared on session switch.
   */
  private sessionSerialSubAgents: boolean | undefined;

  constructor(
    private readonly deps: AgentControllerDeps,
    private readonly store: AgentStore
  ) {}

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

  /**
   * History compaction paid a prefix re-prefill. Release MCP servers nobody
   * used this epoch; builtins never shrink (chat's builtin surface is fixed,
   * code cold-pins its pool).
   */
  pruneAutoSurfaceAtCompaction(): void {
    const log = this.store.getState().toolCallLifecycleLog;
    const usedToolNames: string[] = [];
    for (let index = this.autoSurfaceUseWatermark; index < log.length; index++) {
      const event = log[index];
      if (event?.type === "created") usedToolNames.push(event.toolName);
    }
    this.mcpServerHold.noteUsedToolNames(usedToolNames);
    this.mcpServerHold.pruneUnused();
    this.autoSurfaceUseWatermark = log.length;

    const pinned = new Set([
      ...this.sessionComposerMcpPins,
      ...(this.deps.getChatMcpServers?.() ?? [])
    ]);
    const skillMcpKeep = matchDeclaredMcpServersToPool(
      this.deps.skillService?.getActiveSkillDeclaredMcpServers?.() ?? [],
      mcpActivationPoolFromTools(this.deps.mcpTools, this.deps.mcpDisabledServerNames)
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
    this.sessionExposedToolNames = this.sessionExposedToolNames.filter((name) => {
      const server = parseMcpServerId(name);
      return server ? this.taskEnabledMcpServers.has(server) : true;
    });
    this.mcpDescriptionPins.clear();
  }

  /**
   * Conversation switch / cold restore. Task-enabled and held MCP are
   * session-scoped; a prior session's playwright / codegraph enable must not
   * silently reshape the next session's tool block.
   */
  resetForSession(): void {
    this.mcpServerHold.clear();
    this.mcpDescriptionPins.clear();
    this.sessionExposedToolNames = [];
    this.inspectorTaskEnabledMcpServers = null;
    this.sessionComposerMcpPins.clear();
    this.autoSurfaceUseWatermark = 0;
    this.taskEnabledMcpServers.clear();
    this.deferredBuiltinTools = [];
    this.deferredWireCards.clear();
    this.sessionDeferred = undefined;
    this.sessionChatProjectFacts = undefined;
    this.sessionToolProfile = undefined;
    this.sessionBrowserDeveloperMode = undefined;
    this.sessionBrowserChromeEngine = undefined;
    this.sessionSerialSubAgents = undefined;
  }

  /**
   * The cards the deferred tools would carry on this surface's wire (compaction,
   * shapes, overlays; no intent field). They render beside the wire tools, so an
   * overlay sees every tool the model can reach: the wire set plus the deferred
   * pool behind `call_mcp_tool`.
   */
  private cacheDeferredWireCards(
    wireTools: readonly ToolDescriptor[],
    deferred: readonly ToolDescriptor[],
    chatSurface: boolean
  ): void {
    if (deferred.every((tool) => this.deferredWireCards.has(tool.name))) return;
    const spec = (tool: ToolDescriptor): ProviderToolDefinition => ({
      type: "function",
      function: {
        name: tool.name,
        ...(tool.description !== undefined ? { description: tool.description } : {}),
        ...(tool.parameters ? { parameters: tool.parameters } : {})
      }
    });
    const rendered = buildFrozenWireToolSpecs([...deferred, ...wireTools].map(spec), {
      intentTracing: false,
      chatSurface
    });
    for (const tool of deferred) {
      if (this.deferredWireCards.has(tool.name)) continue;
      const wire = rendered.find((entry) => entry.function.name === tool.name)?.function;
      this.deferredWireCards.set(tool.name, {
        ...(wire?.description !== undefined ? { description: wire.description } : {}),
        ...(wire?.parameters ? { parameters: wire.parameters } : {})
      });
    }
  }

  /**
   * Chat: the default pool and the user's switches (none without the
   * Settings hook). Code: its long tail, minus what the workspace's own files
   * call for when the session starts.
   */
  private async resolveSessionDeferred(chatSurface: boolean): Promise<ReadonlySet<string>> {
    if (!chatSurface) {
      return resolveCodeDeferredToolNames(await readCodeSessionFacts(this.deps.workspaceRoot));
    }
    const overrides = this.deps.getChatToolOverrides?.();
    return overrides
      ? resolveChatDeferredToolNames(overrides, this.sessionToolProfile)
      : new Set<string>();
  }

  private withPinnedMcpDescriptions(
    tools: AgentControllerDeps["mcpTools"]
  ): AgentControllerDeps["mcpTools"] {
    if (!tools || this.mcpDescriptionPins.size === 0) return tools;
    return tools.map((tool) => {
      const pinned = this.mcpDescriptionPins.get(tool.name);
      return pinned === undefined || pinned === (tool.description ?? "")
        ? tool
        : { ...tool, description: pinned };
    });
  }

  async prepare(input: {
    query: string;
    rerankReason: string;
    executeBuiltinTool: (toolCall: ProviderToolCall) => Promise<string>;
  }): Promise<{ routerTools: ToolDescriptor[]; subAgentTools: ToolDescriptor[] }> {
    this.lastPrepareQuery = input.query;
    const workspaceSummary = this.deps.getWorkspaceSummary();
    this.sessionToolProfile ??= resolveChatClientProfile(workspaceSummary);
    this.sessionChatProjectFacts ??= readChatProjectFacts(workspaceSummary);
    if (this.sessionBrowserDeveloperMode === undefined && this.deps.getBrowserDeveloperMode) {
      this.sessionBrowserDeveloperMode = this.deps.getBrowserDeveloperMode();
    }
    if (this.sessionBrowserChromeEngine === undefined && this.deps.getBrowserChromeEngine) {
      this.sessionBrowserChromeEngine = await this.deps.getBrowserChromeEngine();
    }
    if (this.sessionSerialSubAgents === undefined) {
      this.sessionSerialSubAgents = this.deps.subAgentTools
        ? await sharesSerialLane(
            this.deps.gateway,
            this.deps.gatewayForRole?.("subagent") ?? this.deps.gateway
          )
        : false;
    }
    const chatSurface = workspaceSummary.includes(CHAT_SURFACE_SENTINEL);
    this.sessionDeferred ??= await this.resolveSessionDeferred(chatSurface);
    const deferredToolNames = this.sessionDeferred;
    const result = prepareControllerTools({
      query: input.query,
      rerankReason: input.rerankReason,
      workspaceSummary,
      executeBuiltinTool: input.executeBuiltinTool,
      mcpTools: this.withPinnedMcpDescriptions(this.deps.mcpTools),
      pinnedMcpToolNames: this.deps.pinnedMcpToolNames,
      clientToolProfile: this.sessionToolProfile,
      taskEnabledMcpServers: this.taskEnabledMcpServers,
      subAgentTools:
        this.deps.subAgentTools && this.sessionSerialSubAgents
          ? withSerialLaneNote(this.deps.subAgentTools)
          : this.deps.subAgentTools,
      browserDeveloperMode: this.sessionBrowserDeveloperMode,
      browserChromeEngine: this.sessionBrowserChromeEngine,
      mcpConfiguredServerNames: this.deps.mcpConfiguredServerNames,
      mcpConnectedServerNames: this.deps.mcpConnectedServerNames,
      mcpDisabledServerNames: this.deps.mcpDisabledServerNames,
      mcpDisabledToolsByServer: this.deps.mcpDisabledToolsByServer,
      resolveMcpUnavailableServers: () => this.resolveMcpUnavailableServers(),
      sessionExposedToolNames: this.sessionExposedToolNames,
      deferredToolNames,
      deferredToolNotice: [...deferredToolNames].sort(),
      chatProjectFacts: this.sessionChatProjectFacts
    });
    this.toolDiagnostics = result.toolDiagnostics;
    const deferred = result.subAgentTools.filter((tool) => deferredToolNames.has(tool.name));
    this.cacheDeferredWireCards(result.routerTools, deferred, chatSurface);
    this.deferredBuiltinTools = deferred.map((tool) => ({
      ...tool,
      ...this.deferredWireCards.get(tool.name)
    }));
    this.sessionExposedToolNames = result.exposedToolNames;
    for (const tool of result.routerTools) {
      if (parseMcpServerId(tool.name) && !this.mcpDescriptionPins.has(tool.name)) {
        this.mcpDescriptionPins.set(tool.name, tool.description ?? "");
      }
    }
    return { routerTools: result.routerTools, subAgentTools: result.subAgentTools };
  }
}
