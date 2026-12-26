import os from "node:os";
import type { Client, Tool, VersionNegotiationOptions } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

import type { ToolImageDeps } from "../tools/tool-result-vision.js";
import { truncateStart } from "../utils/text-utils.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import {
  createMcpClient,
  forgetStdioEra,
  refusesLegacyHandshake,
  rememberStdioModernEra,
  resolveMcpVersionNegotiation,
  stdioEraKey,
  stdioEraPrior,
  withConfiguredRoots,
  type McpClientHandlers
} from "./mcp-capabilities.js";
import { callMcpTool, callMcpToolResult, McpDialGate } from "./mcp-client-call.js";
import { requestOptions } from "./mcp-client-request.js";
import { launchNamedFolders } from "./launch-path.js";
import { resolveStdioMcpChildSpawn } from "./mcp-child-env.js";
import { expandMcpLaunchSecrets, type McpSecretLookup } from "./mcp-secret-vault.js";
import { mcpOuterDeadlineMs, withMcpDeadline, type McpOperation } from "./mcp-deadline.js";
import type { McpCallOptions } from "./mcp-transport-failure.js";

/**
 * Characters of one stderr chunk that reach the log; a chatty server cannot flood it.
 * @provenance cap
 */
const STDERR_LOG_CHARS = 4_096;

/**
 * Characters of the server's last stderr output a failed connect carries in
 * its error (health keeps 400 of the whole message).
 * @provenance cap
 */
const CONNECT_STDERR_CHARS = 300;

/**
 * A connect failure with what the server printed before it died: the SDK
 * only sees the pipe close ("Connection closed"), while stderr says why
 * (a command the shell cannot find, a missing package, a crash). The same
 * error object keeps its type and code for the callers that classify it.
 */
export function withServerStderr(error: unknown, stderrTail: string): unknown {
  const tail = stderrTail.trim();
  if (!tail) return error;
  if (error instanceof Error) {
    if (!error.message.includes(tail)) error.message = `${error.message}: ${tail}`;
    return error;
  }
  return new Error(`${String(error)}: ${tail}`, { cause: error });
}

/**
 * Configuration for an MCP server via stdio transport.
 */
export interface McpServerConfig {
  id: string;
  command: string;
  args?: string[];
  env?: Record<string, string>;
  /** Working directory for the child process. Defaults to Mokun's host spawn dir. */
  cwd?: string;
  /** Project root used as stdio cwd when `cwd` is omitted; set only for a user-approved repo server. */
  workspaceRoot?: string;
  /** Per-request timeout for connect / listTools / callTool (ms); unset or the default → learned (`mcp-deadline.ts`). */
  timeoutMs?: number;
  /**
   * Host declaration that every tool of this server only reads (Mokun's own
   * code index, or a user's explicit `readOnly` in mcp.json). Same effect as
   * MCP `readOnlyHint` on each tool: low risk, kept for read-only sub-agents.
   */
  readOnly?: boolean;
  /** Client-side capability handlers (roots, elicitation, list-change). */
  handlers?: McpClientHandlers;
  /** Where `${secret:…}` references are read from; default: the shared vault. */
  secretLookup?: McpSecretLookup;
}

/**
 * Client for a single MCP server running via stdio.
 */
export class StdioMcpClient {
  private client: Client | null = null;
  private transport: StdioClientTransport | null = null;
  private readonly dialGate = new McpDialGate();

  constructor(readonly config: McpServerConfig) {}

  /** Deadline the bridge's outer signal gives an operation (`mcpOuterDeadlineMs`). */
  deadlineMs(operation: McpOperation): number {
    return mcpOuterDeadlineMs(this.config.id, operation, this.config.timeoutMs);
  }

  private withDeadline<T>(
    operation: McpOperation,
    run: (deadlineMs: number) => Promise<T>
  ): Promise<T> {
    return withMcpDeadline(this.config.id, operation, this.config.timeoutMs, run);
  }

  /**
   * Connect to the MCP server; concurrent callers share one attempt. A failed
   * connect leaves the client closed (`sdkClient` null), so the next connect
   * dials again.
   */
  connect(signal?: AbortSignal): Promise<void> {
    if (this.sdkClient) return Promise.resolve();
    return this.dialGate.run(
      (assertWanted) => this.dial(assertWanted, signal),
      () => this.close()
    );
  }

  private async dial(assertWanted: () => void, signal?: AbortSignal): Promise<void> {
    if (!this.config.command.trim()) {
      throw new Error(`MCP client ${this.config.id} spawn plan missing executable`);
    }
    const launch = await expandMcpLaunchSecrets(
      {
        name: this.config.id,
        ...(this.config.args ? { args: this.config.args } : {}),
        ...(this.config.env ? { env: this.config.env } : {})
      },
      this.config.secretLookup
    );
    const spawn = resolveStdioMcpChildSpawn({
      command: this.config.command,
      parentEnv: process.env,
      systemTmpDir: os.tmpdir(),
      homeDir: os.homedir(),
      ...(launch.args ? { args: launch.args } : {}),
      ...(launch.env ? { perServerEnv: launch.env } : {}),
      ...(this.config.cwd ? { cwd: this.config.cwd } : {}),
      ...(this.config.workspaceRoot ? { workspaceRoot: this.config.workspaceRoot } : {})
    });
    const eraKey = stdioEraKey(spawn);
    const prior = stdioEraPrior(eraKey);
    assertWanted();
    try {
      // `prior` decides the era: legacy runs `initialize` without a sibling
      // probe process, modern adopts the remembered discover result.
      await this.open(spawn, resolveMcpVersionNegotiation("stdio"), (client, transport, ms) =>
        client.connect(transport, { ...requestOptions(ms, signal), prior })
      );
    } catch (error) {
      if (prior.kind === "modern") forgetStdioEra(eraKey);
      if (prior.kind !== "legacy" || !refusesLegacyHandshake(error)) throw error;
      // A 2026-only server: probe with server/discover on a fresh process.
      assertWanted();
      await this.close();
      assertWanted();
      await this.open(spawn, { mode: "auto" }, (client, transport, ms) =>
        client.connect(transport, requestOptions(ms, signal))
      );
      const discover = this.client?.getDiscoverResult();
      if (discover) rememberStdioModernEra(eraKey, discover);
    }
  }

  private async open(
    spawn: ReturnType<typeof resolveStdioMcpChildSpawn>,
    versionNegotiation: VersionNegotiationOptions,
    connect: (client: Client, transport: StdioClientTransport, deadlineMs: number) => Promise<void>
  ): Promise<void> {
    const transport = new StdioClientTransport({
      command: spawn.command,
      args: spawn.args,
      env: spawn.env,
      cwd: spawn.cwd,
      stderr: "pipe" // capture stderr so connection errors are visible in logs
    });
    const handlers = withConfiguredRoots(this.config.handlers, () =>
      launchNamedFolders(this.config.args ?? [])
    );
    const client = createMcpClient(this.config.id, handlers, { versionNegotiation });
    this.transport = transport;
    this.client = client;

    // Log stderr from the MCP server subprocess so failures are diagnosable.
    let stderrTail = "";
    transport.stderr?.on("data", (chunk: Buffer) => {
      stderrTail = truncateStart(stderrTail + chunk.toString(), CONNECT_STDERR_CHARS, "");
      const text = truncateStart(chunk.toString().trim(), STDERR_LOG_CHARS);
      if (text) console.error(`[mcp:${this.config.id}] ${text}`);
    });

    try {
      await this.withDeadline("connect", (ms) => connect(client, transport, ms));
    } catch (error) {
      throw withServerStderr(error, stderrTail);
    }
  }

  /**
   * Get the list of tools provided by this server.
   */
  async listTools(signal?: AbortSignal): Promise<Tool[]> {
    const client = this.sdkClient;
    if (!client) throw new Error(`MCP client ${this.config.id} not connected`);
    const result = await this.withDeadline("list", (ms) =>
      client.request({ method: "tools/list" }, requestOptions(ms, signal))
    );
    return result.tools;
  }

  /**
   * Call a tool on this server, with automatic reconnect on connection failure.
   */
  callTool(
    name: string,
    args: Record<string, unknown>,
    signal?: AbortSignal,
    outputSchema?: Record<string, unknown>,
    options?: McpCallOptions,
    images?: ToolImageDeps
  ): Promise<string> {
    return callMcpTool(this, name, args, signal, outputSchema, options, images);
  }

  /** The raw `CallToolResult` — MCP Apps preserve it for the tool's view. */
  callToolResult(
    name: string,
    args: Record<string, unknown>,
    signal?: AbortSignal,
    options: McpCallOptions = {}
  ): Promise<unknown> {
    return callMcpToolResult(this, name, args, signal, options);
  }

  async disconnect(): Promise<void> {
    this.dialGate.retire();
    await this.close();
  }

  private async close(): Promise<void> {
    const transport = this.transport;
    // Detached first: whoever looks while the close runs sees a closed client.
    this.transport = null;
    this.client = null;
    try {
      await transport?.close();
    } catch (error) {
      // Ignore errors during disconnect — the process may already be dead.
      noteSuppressedError("stdio-client.disconnect#2", error, "probe");
    }
  }

  get id(): string {
    return this.config.id;
  }

  get readOnly(): boolean {
    return this.config.readOnly === true;
  }

  /** The underlying SDK client, once connected (for resource/prompt reads). */
  get sdkClient(): Client | null {
    return this.dialGate.dialing ? null : this.client;
  }

  /** Whether it declared the roots capability (`buildClientCapabilities`): only then may it be told roots changed. */
  get declaresRoots(): boolean {
    return Boolean(this.config.handlers?.roots);
  }

  /** Same seam as `HttpMcpClient.withAuthorization`; a stdio server has no auth step. */
  async withAuthorization<T>(
    run: (sdk: Client, signal: AbortSignal | undefined) => Promise<T>,
    signal?: AbortSignal
  ): Promise<T> {
    const client = this.sdkClient;
    if (!client) throw new Error(`MCP client ${this.config.id} not connected`);
    return run(client, signal);
  }
}
