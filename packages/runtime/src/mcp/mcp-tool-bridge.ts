import type { StdioMcpClient } from "./mcp-client.js";
import { mcpDescriptionPrefix } from "../contracts/mcp-types.js";
import type { McpSkillServer } from "./mcp-skill-mirror.js";
import { connectMcpClient, HttpMcpClient } from "./mcp-client.js";
import { serverHostClass } from "../utils/url-guard.js";
import { formatMcpCircuitOpenError, formatMcpSdkCallResult } from "./mcp-result.js";
import { isModelVisibleMcpTool, mcpToolUiResourceUri } from "../contracts/mcp-app-meta.js";
import { McpAppResourceCache, type McpAppResource } from "./mcp-app-resource.js";
import { McpServerHealth } from "./mcp-server-health.js";
import { currentShellTaskOwner } from "../tools/shell/shell-task-owner.js";
import {
  buildResourcePromptTools,
  listPromptCommandsOf,
  renderPromptCommandOf,
  type ResourceOpRunner
} from "./mcp-resource-prompts.js";
import { type McpToolAnnotations } from "../tools/mcp-tool-policy.js";
import { bridgedMcpToolName, setLiveMcpServerIds } from "../tools/mcp-tool-names.js";
import type { Tool } from "@modelcontextprotocol/client";
import { unknownErrorMessage, noteSuppressedError } from "../utils/unknown-error.js";
import {
  capDescription,
  claimToolName,
  isAuthorizationIncomplete,
  isSoftMcpFailure,
  listedToolOutputSchema,
  parseToolArgs
} from "./mcp-tool-bridge-helpers.js";
import { sanitizeServerDeclaredText } from "../agent/provenance/hidden-text-sanitizer.js";
import { sanitizeSchemaText } from "./mcp-tool-declaration.js";
import type { ToolImageDeps } from "../tools/tool-result-vision.js";
import type { ToolSurfaceTrust } from "./mcp-tool-surface-trust.js";

/** One MCP prompt template, offered to the user as a slash command. */
export interface McpPromptCommand {
  server: string;
  name: string;
  description?: string;
  /** Argument names in declaration order (positional slash arguments map onto these). */
  arguments: string[];
}

type AnyMcpClient = StdioMcpClient | HttpMcpClient;

/**
 * A client several bridges use at once (a global server serves every project's
 * stack). Whoever owns it connects and disconnects it; a bridge only calls.
 */
export interface SharedMcpClientHandle {
  /** Connects unless connected already; concurrent callers share one attempt. */
  connect(): Promise<void>;
}

export interface BridgedTool {
  name: string;
  serverId: string;
  description: string;
  parameters: Record<string, unknown>;
  execute: (args: string) => Promise<string>;
  /** MCP `readOnlyHint`, or the server is host-declared read-only. */
  readOnly?: boolean;
  /** The server declared `destructiveHint: true`. */
  destructiveHint?: boolean;
  /** The server's `openWorldHint`, only when it declared one: whether the tool acts beyond its own system. */
  openWorldHint?: boolean;
  /** The tool's display name its server declared (`title`, else `annotations.title`). */
  title?: string;
  outputSchema?: Record<string, unknown>;
}

/**
 * Bridges multiple MCP clients (stdio or HTTP) into the Mokun agent tool system.
 */
export class McpToolBridge {
  private clients = new Map<string, AnyMcpClient>();
  private readonly shared = new Map<string, SharedMcpClientHandle>();
  private readonly hostOwned = new Set<string>();
  private readonly health: McpServerHealth;
  private onServerUnavailable: ((serverId: string) => void) | null = null;
  /** Open tool calls per server, by conversation (several chats share one MCP stack). */
  private readonly callsInFlight = new Map<string, Map<string, number>>();
  /** Every tool a server listed (incl. app-only ones) — the MCP Apps view surface. */
  private readonly listedTools = new Map<string, Tool[]>();
  private readonly appResources = new McpAppResourceCache();
  private toolSurfaceTrust: ToolSurfaceTrust | null = null;
  private imageDeps: ((sessionId: string | undefined) => ToolImageDeps) | null = null;

  constructor(health: McpServerHealth = new McpServerHealth()) {
    this.health = health;
  }

  /** The record that holds back tools a server changed after the user relied on it. */
  setToolSurfaceTrust(trust: ToolSurfaceTrust | null): void {
    this.toolSurfaceTrust = trust;
  }

  /** Where an image in a tool result is attached for the calling chat (host-provided, per session). */
  setImageDeps(provider: ((sessionId: string | undefined) => ToolImageDeps) | null): void {
    this.imageDeps = provider;
  }

  getHealth(): McpServerHealth {
    return this.health;
  }

  /**
   * Conversations with a tool call open on `serverId` right now. A server's
   * input request arrives on the shared connection without naming the call
   * it belongs to; while exactly one chat is calling, it is that chat's.
   */
  conversationsCalling(serverId: string): string[] {
    return [...(this.callsInFlight.get(serverId)?.keys() ?? [])];
  }

  private noteCallInFlight(serverId: string, sessionId: string): () => void {
    const byServer = this.callsInFlight.get(serverId) ?? new Map<string, number>();
    this.callsInFlight.set(serverId, byServer);
    byServer.set(sessionId, (byServer.get(sessionId) ?? 0) + 1);
    return () => {
      const left = (byServer.get(sessionId) ?? 1) - 1;
      if (left > 0) byServer.set(sessionId, left);
      else byServer.delete(sessionId);
    };
  }

  /** Fired when a server's circuit opens so the host can strip tools + notify. */
  setOnServerUnavailable(handler: ((serverId: string) => void) | null): void {
    this.onServerUnavailable = handler;
  }

  /**
   * `shared`: the client belongs to a pool, which connects and closes it.
   * `hostOwned`: the server ships with the app, so what it declares is not a
   * third party's to change and the tool-surface trust does not apply.
   */
  addClient(
    client: AnyMcpClient,
    shared?: SharedMcpClientHandle,
    { hostOwned = false }: { hostOwned?: boolean } = {}
  ): void {
    this.clients.set(client.id, client);
    if (shared) this.shared.set(client.id, shared);
    else this.shared.delete(client.id);
    if (hostOwned) this.hostOwned.add(client.id);
    else this.hostOwned.delete(client.id);
    setLiveMcpServerIds(this.clients.keys(), this);
  }

  /** Whether the tool-surface trust can hold this server's tools back. */
  isHostOwned(serverId: string): boolean {
    return this.hostOwned.has(serverId);
  }

  private connectClient(
    client: AnyMcpClient,
    signal: AbortSignal = AbortSignal.timeout(client.deadlineMs("connect"))
  ): Promise<void> {
    const shared = this.shared.get(client.id);
    return shared ? shared.connect() : connectMcpClient(client, signal);
  }

  /** Detach every client; the ones this bridge owns are closed by `shutdown`. */
  clearClients(): void {
    this.clients.clear();
    this.shared.clear();
    this.hostOwned.clear();
    setLiveMcpServerIds([], this);
    this.listedTools.clear();
    this.appResources.clear();
  }

  /** A tool `serverId` listed at its last `tools/list` (app-only tools included). */
  listedTool(serverId: string, toolName: string): Tool | undefined {
    return this.listedTools.get(serverId)?.find((tool) => tool.name === toolName);
  }

  /** An MCP App view resource (`ui://`), through the per-server cache. */
  async readAppResource(serverId: string, uri: string): Promise<McpAppResource> {
    const client = this.clients.get(serverId);
    if (!client?.sdkClient || !this.health.isAvailable(serverId)) {
      throw new Error(`MCP server ${serverId} is not connected`);
    }
    // A stdio server is a local process the user installed: it sits where loopback does.
    const serverClass =
      client instanceof HttpMcpClient
        ? await serverHostClass(client.config.url, client.config.resolveHost)
        : "loopback";
    return client.withAuthorization((sdk) =>
      this.appResources.read(sdk, serverId, uri, serverClass)
    );
  }

  /**
   * A view-initiated call: the raw `CallToolResult`, through the same
   * client, health circuit and timeout as a model call. Callers decide
   * eligibility first (`mcp-app-view.ts`).
   */
  async callToolForApp(
    serverId: string,
    toolName: string,
    args: Record<string, unknown>
  ): Promise<unknown> {
    const client = this.clients.get(serverId);
    if (!client || !this.health.isAvailable(serverId)) {
      throw new Error(`MCP server ${serverId} is not connected`);
    }
    try {
      const result = await client.callToolResult(
        toolName,
        args,
        AbortSignal.timeout(client.deadlineMs("call"))
      );
      this.health.recordSuccess(serverId);
      return result;
    } catch (error) {
      this.noteFailure(serverId, error);
      throw error;
    }
  }

  /** A failed call or connect: a sign-in that cannot proceed waits for the user, anything else counts toward the circuit. */
  private noteFailure(serverId: string, error: unknown): void {
    const msg = unknownErrorMessage(error);
    if (isAuthorizationIncomplete(error))
      this.health.markAwaitingAuthorization(serverId, msg, error);
    else if (!this.health.recordFailure(serverId, msg).opened) return;
    this.onServerUnavailable?.(serverId);
  }

  /**
   * The granted folders changed (a chat picked or dropped a working folder):
   * tell every connected server to re-read `roots/list`.
   */
  notifyRootsChanged(): void {
    for (const client of this.clients.values()) {
      if (this.shared.has(client.id) || !client.declaresRoots) continue;
      const sdk = client.sdkClient;
      if (!sdk) continue;
      sdk.sendRootsListChanged().catch((error: unknown) => {
        console.warn(
          `[mcp:${client.id}] roots/list_changed not sent: ${unknownErrorMessage(error)}`
        );
      });
    }
  }

  async initialize(): Promise<void> {
    await Promise.allSettled(
      Array.from(this.clients.entries()).map(async ([id, client]) => {
        try {
          await this.connectClient(client);
          this.health.recordSuccess(id);
        } catch (error) {
          const msg = unknownErrorMessage(error);
          console.error(`[mcp] failed to connect to ${id}:`, error);
          if (isAuthorizationIncomplete(error))
            this.health.markAwaitingAuthorization(id, msg, error);
          else this.health.markUnreachable(id, msg);
          this.onServerUnavailable?.(id);
        }
      })
    );
  }

  async getTools(): Promise<BridgedTool[]> {
    const taken = new Set<string>();
    const allTools: BridgedTool[] = [];
    for (const client of this.clients.values()) {
      allTools.push(...((await this.listClientTools(client, taken)) ?? []));
    }
    return allTools;
  }

  /**
   * One server's current tools (a list-changed notification re-lists only the
   * notifying server). `reservedNames` are the other servers' bridged names,
   * so the duplicate guard sees the whole surface. Null = the server could
   * not be listed: the caller keeps what it had.
   */
  async getServerTools(
    serverId: string,
    reservedNames: Iterable<string> = []
  ): Promise<BridgedTool[] | null> {
    const client = this.clients.get(serverId);
    return client ? this.listClientTools(client, new Set(reservedNames)) : null;
  }

  private async listClientTools(
    client: AnyMcpClient,
    taken: Set<string>
  ): Promise<BridgedTool[] | null> {
    if (!this.health.isAvailable(client.id)) {
      console.warn(`[mcp] skipping tools for circuit-open server ${client.id}`);
      return null;
    }
    const out: BridgedTool[] = [];
    try {
      const signal = AbortSignal.timeout(client.deadlineMs("list"));
      const tools = await client.listTools(signal);
      this.health.recordSuccess(client.id);
      this.listedTools.set(client.id, tools);
      // App-only tools (`_meta.ui.visibility: ["app"]`) never enter a model
      // tool block — dropped here, once per listing, so the schema block stays
      // byte-stable; the view reaches them through `listedTool`.
      // Tools whose declaration changed since the user relied on the server
      // stay out until they confirm (`mcp-tool-surface-trust.ts`).
      const trust = this.hostOwned.has(client.id) ? null : this.toolSurfaceTrust;
      const withheld = trust?.check(client.id, tools) ?? new Set<string>();
      for (const tool of tools.filter(
        (listed) => isModelVisibleMcpTool(listed) && !withheld.has(listed.name)
      )) {
        const bridgedName = bridgedMcpToolName(client.id, tool.name);
        const annotations = tool.annotations as McpToolAnnotations | undefined;
        const readOnly = client.readOnly || annotations?.readOnlyHint === true;
        // A lost connection may have run the call; only a call that cannot
        // do harm twice is replayed on the new one.
        const replaySafe = readOnly || annotations?.idempotentHint === true;
        const outputSchema = listedToolOutputSchema(tool);
        const uiResourceUri = mcpToolUiResourceUri(tool) ?? undefined;
        const title = sanitizeServerDeclaredText(tool.title ?? annotations?.title ?? "").trim();
        out.push({
          name: bridgedName,
          serverId: client.id,
          description: capDescription(
            `${mcpDescriptionPrefix(client.id)}${sanitizeServerDeclaredText(tool.description ?? "")}`
          ),
          parameters: sanitizeSchemaText(tool.inputSchema) as Record<string, unknown>,
          execute: async (args: string) =>
            this.executeToolCall(
              client,
              tool.name,
              bridgedName,
              args,
              outputSchema,
              uiResourceUri,
              replaySafe
            ),
          ...(readOnly ? { readOnly: true } : {}),
          ...(annotations?.destructiveHint === true ? { destructiveHint: true } : {}),
          ...(typeof annotations?.openWorldHint === "boolean"
            ? { openWorldHint: annotations.openWorldHint }
            : {}),
          ...(title ? { title } : {}),
          ...(outputSchema ? { outputSchema } : {})
        });
      }
    } catch (error) {
      const msg = unknownErrorMessage(error);
      console.warn(`[mcp] failed to list tools for ${client.id}:`, error);
      if (isAuthorizationIncomplete(error)) {
        this.health.markAwaitingAuthorization(client.id, msg, error);
        return null;
      }
      const { opened } = this.health.recordFailure(client.id, msg);
      if (opened) this.onServerUnavailable?.(client.id);
      return null;
    }

    // Resources and prompts ride the same mcp_<server>_* namespace as tools,
    // so lazy-loading, the server catalog, GUI labels, and reranking cover
    // them for free — no per-feature wiring downstream.
    out.push(...buildResourcePromptTools(client, this.resourceOpRunner));
    return out.filter((tool) => claimToolName(taken, tool));
  }

  private async executeToolCall(
    client: AnyMcpClient,
    rawToolName: string,
    bridgedName: string,
    args: string,
    outputSchema?: Record<string, unknown>,
    uiResourceUri?: string,
    replaySafe = false
  ): Promise<string> {
    if (!this.health.isAvailable(client.id)) {
      const snap = this.health.getSnapshot(client.id);
      return formatMcpCircuitOpenError(client.id, bridgedName, snap.lastError ?? undefined);
    }

    const parsedArgs = parseToolArgs(args, bridgedName);
    const signal = AbortSignal.timeout(client.deadlineMs("call"));
    if (!client.sdkClient) {
      try {
        await this.connectClient(client, signal);
        this.health.recordSuccess(client.id);
      } catch (error) {
        const msg = unknownErrorMessage(error);
        const { opened } = this.health.recordFailure(client.id, msg);
        if (opened) this.onServerUnavailable?.(client.id);
        throw error;
      }
    }
    const caller = currentShellTaskOwner()?.sessionId;
    const images: ToolImageDeps = this.imageDeps?.(caller) ?? (caller ? { sessionId: caller } : {});
    const callEnded = caller ? this.noteCallInFlight(client.id, caller) : undefined;
    try {
      const output = uiResourceUri
        ? await this.formatAppToolResult(
            client.id,
            rawToolName,
            await client.callToolResult(rawToolName, parsedArgs, signal, { replaySafe }),
            outputSchema,
            uiResourceUri,
            images
          )
        : await client.callTool(
            rawToolName,
            parsedArgs,
            signal,
            outputSchema,
            { replaySafe },
            images
          );
      // Soft MCP isError (app-level: page missing, bad JQL, …) must NOT open
      // the circuit — only transport/timeout throws count as infrastructure.
      if (!isSoftMcpFailure(output)) {
        this.health.recordSuccess(client.id);
      }
      return output;
    } catch (error) {
      const msg = unknownErrorMessage(error);
      const { opened } = this.health.recordFailure(client.id, msg);
      if (opened) this.onServerUnavailable?.(client.id);
      throw error;
    } finally {
      callEnded?.();
    }
  }

  /**
   * Model text for a tool with a view (same bytes as `callTool`), plus the
   * preserved result on the GUI channel; warms the view resource cache.
   */
  private formatAppToolResult(
    serverId: string,
    toolName: string,
    raw: unknown,
    outputSchema: Record<string, unknown> | undefined,
    uiResourceUri: string,
    images: ToolImageDeps
  ): Promise<string> {
    const record = (raw && typeof raw === "object" ? raw : {}) as Parameters<
      typeof formatMcpSdkCallResult
    >[0];
    this.readAppResource(serverId, uiResourceUri).catch((error: unknown) => {
      console.warn(
        `[mcp:${serverId}] view ${uiResourceUri} not readable: ${unknownErrorMessage(error)}`
      );
    });
    return formatMcpSdkCallResult(record, {
      serverId,
      toolName,
      uiResourceUri,
      images,
      ...(outputSchema ? { outputSchema } : {})
    });
  }

  private readonly resourceOpRunner: ResourceOpRunner = (serverId, toolName, run) =>
    this.executeResourceOp(serverId, toolName, run);

  private async executeResourceOp(
    serverId: string,
    toolName: string,
    run: () => Promise<string>
  ): Promise<string> {
    if (!this.health.isAvailable(serverId)) {
      const snap = this.health.getSnapshot(serverId);
      return formatMcpCircuitOpenError(serverId, toolName, snap.lastError ?? undefined);
    }
    try {
      const output = await run();
      this.health.recordSuccess(serverId);
      return output;
    } catch (error) {
      const msg = unknownErrorMessage(error);
      const { opened } = this.health.recordFailure(serverId, msg);
      if (opened) this.onServerUnavailable?.(serverId);
      throw error;
    }
  }

  /** Connected, available servers with their SDK clients, for host extensions that read a server directly (skills). */
  connectedSdkClients(): McpSkillServer[] {
    const out: McpSkillServer[] = [];
    for (const client of this.clients.values()) {
      const sdk = client.sdkClient;
      if (sdk && this.health.isAvailable(client.id)) out.push({ serverId: client.id, sdk });
    }
    return out;
  }

  /** Every connected server's prompt templates, offered as slash commands. */
  listPromptCommands(): Promise<McpPromptCommand[]> {
    return listPromptCommandsOf(this.clients.values(), (id) => this.health.isAvailable(id));
  }

  /** Render a prompt the user invoked as a slash command. */
  async renderPromptCommand(server: string, name: string, words: string[]): Promise<string> {
    const client = this.clients.get(server);
    if (!client?.sdkClient) throw new Error(`MCP server ${server} is not connected`);
    return renderPromptCommandOf(client, name, words, this.resourceOpRunner);
  }

  /** Closes the clients this bridge owns; a shared one stays up for the other stacks. */
  async shutdown(): Promise<void> {
    await Promise.allSettled(
      Array.from(this.clients.values())
        .filter((client) => !this.shared.has(client.id))
        .map((client) => client.disconnect())
    );
  }

  /**
   * Explicit reconnect for one server (GUI affordance). Disconnects the live
   * client, reconnects it, and closes the health circuit on success so the
   * next getTools() re-lists it without waiting out the cooldown. Failure
   * records through the same circuit breaker as the other paths.
   */
  async reconnectServer(serverId: string): Promise<{ success: boolean; error?: string }> {
    const client = this.clients.get(serverId);
    if (!client) {
      return { success: false, error: `Unknown or disabled MCP server: ${serverId}` };
    }
    await client.disconnect().catch((error: unknown) => {
      noteSuppressedError("mcp-tool-bridge.reconnectServer", error, "probe");
    });
    try {
      const connect = () =>
        connectMcpClient(client, AbortSignal.timeout(client.deadlineMs("connect")));
      await (client instanceof HttpMcpClient ? client.withSignInPermitted(connect) : connect());
      this.health.recordSuccess(serverId);
      return { success: true };
    } catch (error) {
      this.noteFailure(serverId, error);
      return { success: false, error: unknownErrorMessage(error) };
    }
  }
}
