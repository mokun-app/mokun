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
import { ControllerMcpSurface } from "./controller-mcp-surface.js";
import type { McpServerHold } from "../../tools/mcp-server-hold.js";
import { parseMcpServerId } from "../../tools/mcp-tool-names.js";
import {
  prepareControllerTools,
  readChatProjectFacts,
  type ChatProjectFacts,
  type ToolDiagnostics
} from "../prepare-tools.js";
import { buildFrozenWireToolSpecs } from "../../tools/wire-tool-specs.js";
import { sharesSerialLane } from "../../provider/serving-slots.js";
import { withSerialLaneNote } from "../spawn-sub-agent-tool.js";
import { readCodeSessionFacts, resolveCodeDeferredToolNames } from "../code-surface-policy.js";
import { CHAT_SURFACE_SENTINEL } from "../prepare-tools-shared.js";

export class ControllerToolSurface {
  /**
   * Router tool names already exposed in this session, in first-exposure order.
   * Keeps the tool surface monotonic so a follow-up never drops or reorders the
   * schema — the tool block sits at the front of the prefix, so any change
   * re-prefills the whole conversation. Cleared on session switch.
   */
  sessionExposedToolNames: string[] = [];
  /** Lifecycle-log index already consumed by auto-surface usage tracking. */
  autoSurfaceUseWatermark = 0;
  lastPrepareQuery = "";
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

  /** Task-enabled, pinned and held MCP servers, and the diagnostics snapshot. */
  private readonly mcp: ControllerMcpSurface;

  constructor(
    private readonly deps: AgentControllerDeps,
    private readonly store: AgentStore
  ) {
    this.mcp = new ControllerMcpSurface(deps);
  }

  get toolDiagnostics(): ToolDiagnostics {
    return this.mcp.toolDiagnostics;
  }

  get taskEnabledMcpServers(): Set<string> {
    return this.mcp.taskEnabledMcpServers;
  }

  set taskEnabledMcpServers(servers: Set<string>) {
    this.mcp.taskEnabledMcpServers = servers;
  }

  get sessionComposerMcpPins(): Set<string> {
    return this.mcp.sessionComposerMcpPins;
  }

  set sessionComposerMcpPins(pins: Set<string>) {
    this.mcp.sessionComposerMcpPins = pins;
  }

  get mcpServerHold(): McpServerHold {
    return this.mcp.mcpServerHold;
  }

  applyMcpToolsUpdate(...update: Parameters<ControllerMcpSurface["applyMcpToolsUpdate"]>): void {
    this.mcp.applyMcpToolsUpdate(...update);
  }

  applyMcpDisabledTools(disabledToolsByServer: Record<string, string[]>): void {
    this.mcp.applyMcpDisabledTools(disabledToolsByServer);
  }

  stripMcpServer(serverId: string): boolean {
    return this.mcp.stripMcpServer(serverId);
  }

  isMcpServerAvailable(serverId: string): boolean {
    return this.mcp.isMcpServerAvailable(serverId);
  }

  refreshMcpCatalogSnapshot(): void {
    this.mcp.refreshMcpCatalogSnapshot();
  }

  resolveMcpUnavailableServers(): string[] {
    return this.mcp.resolveMcpUnavailableServers();
  }

  seedAutoAttachedMcpServers(serverIds: Iterable<string>): void {
    this.mcp.seedAutoAttachedMcpServers(serverIds);
  }

  setInspectorTaskEnabledMcpServers(servers: string[]): void {
    this.mcp.setInspectorTaskEnabledMcpServers(servers);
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
    this.mcp.releaseUnusedServers(usedToolNames);
    this.autoSurfaceUseWatermark = log.length;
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
    this.mcp.resetForSession();
    this.mcpDescriptionPins.clear();
    this.sessionExposedToolNames = [];
    this.autoSurfaceUseWatermark = 0;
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
    this.mcp.toolDiagnostics = result.toolDiagnostics;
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
