import {
  Client,
  StreamableHTTPClientTransport,
  UnauthorizedError,
  type Tool
} from "@modelcontextprotocol/client";

import type { ToolImageDeps } from "../tools/tool-result-vision.js";
import { noteSuppressedError, unknownErrorMessage } from "../utils/unknown-error.js";
import type { OsSecretStore } from "../utils/os-secret-store.js";
import {
  createMcpClient,
  resolveMcpVersionNegotiation,
  type McpClientHandlers
} from "./mcp-capabilities.js";
import { callMcpTool, callMcpToolResult, McpDialGate } from "./mcp-client-call.js";
import { requestOptions } from "./mcp-client-request.js";
import { mcpOuterDeadlineMs, withMcpDeadline, type McpOperation } from "./mcp-deadline.js";
import type { McpCallOptions } from "./mcp-transport-failure.js";
import { createGuardedMcpFetch, type FetchLike, type ResolveHost } from "../utils/url-guard.js";
import { withTokenResponseCompat } from "./oauth-token-compat.js";
import { expandMcpLaunchSecrets, type McpSecretLookup } from "./mcp-secret-vault.js";
import { MokunOAuthProvider, type McpOAuthOptions } from "../provider/oauth/oauth-provider.js";
import { assertSupportedMcpTransport } from "./validator.js";

/**
 * Configuration for a remote MCP server. `sse` is a legacy config value: its connect fails with `MCP_SSE_UNSUPPORTED`.
 */
export interface HttpMcpServerConfig {
  id: string;
  url: string;
  transport: "streamable-http" | "sse";
  headers?: Record<string, string>;
  /** Per-request timeout for connect / listTools / callTool (ms); unset or the default → learned (`mcp-deadline.ts`). */
  timeoutMs?: number;
  /**
   * Directory for persisted OAuth tokens/clients. When set, an OAuth 2.0
   * loopback flow is attached: the provider stays dormant unless the server
   * answers a request — connect or any later one — with 401, at which point it
   * opens the browser for the user to authorize and caches the resulting
   * tokens for silent reconnects.
   */
  oauthStorageDir?: string;
  /** Optional OAuth scope to request during authorization. */
  scope?: string;
  /**
   * OAuth grant/registration options. Absent → dynamic registration with the
   * interactive authorization_code flow (the default). Supply `clientId`/
   * `clientSecret` for a pre-registered static client, or
   * `grantType: "client_credentials"` for headless service-account auth.
   */
  oauth?: McpOAuthOptions;
  /**
   * OS secure store that seals persisted OAuth secrets (`mcp-oauth-store.ts`).
   * Absent/null → the owner-only plaintext file.
   */
  oauthSecretStore?: OsSecretStore | null;
  /** Client-side capability handlers (roots, elicitation, list-change). */
  handlers?: McpClientHandlers;
  /** Where `${secret:…}` references are read from; default: the shared vault. */
  secretLookup?: McpSecretLookup;
  /** Test seams: the fetch under the URL guard, its DNS, and the browser opener. */
  baseFetch?: FetchLike;
  resolveHost?: ResolveHost;
  /** Test seam — production opens the system browser. */
  openAuthorizationUrl?: (url: string) => void;
}

function isMissingDynamicRegistration(error: unknown): boolean {
  const msg = unknownErrorMessage(error);
  return msg.includes("does not support dynamic client registration");
}

/** A request the server turned away for missing/expired credentials (401 through the SDK's auth seam). */
function isUnauthorized(error: unknown): boolean {
  return (
    error instanceof UnauthorizedError ||
    (typeof error === "object" &&
      error !== null &&
      (error as Record<symbol, unknown>)[Symbol.for("mcp.authSeamEscape")] === true)
  );
}

/**
 * The caller's signal for the retry after an authorization. The user may take
 * minutes in the browser, so a per-request deadline that expired meanwhile is
 * replaced by a fresh one (`requestOptions` applies the timeout); a real
 * cancellation still cancels.
 */
function retrySignal(signal: AbortSignal | undefined): AbortSignal | undefined {
  if (!signal?.aborted) return signal;
  const reason: unknown = signal.reason;
  if (reason instanceof Error && reason.name === "TimeoutError") return undefined;
  throw reason instanceof Error ? reason : new Error("MCP request aborted");
}

/**
 * Client for a single MCP server running via HTTP (streamable-http or SSE).
 *
 * OAuth is one step for every request, not a connect-time special case: a
 * server may answer `initialize` / `server/discover` anonymously (2026
 * stateless protocol) and challenge only the first `tools/list` or
 * `tools/call`. Whichever request meets the 401 — the SDK has opened the
 * browser by then — waits for the loopback callback in `authorize`, exchanges
 * the code, and is retried once.
 */
export class HttpMcpClient {
  private client: Client | null = null;
  private transport: StreamableHTTPClientTransport | null = null;
  private oauth: MokunOAuthProvider | null = null;
  private readonly dialGate = new McpDialGate();
  /** The one interactive authorization in flight; concurrent 401s join it. */
  private authorization: Promise<void> | null = null;
  /** Set only for the duration of a user action; every other start fails with `OAuthSignInRequiredError` instead of opening a browser. */
  private signInPermitted = false;
  /** Requests (connect included) in flight; the loopback server lives no longer than they do. */
  private inFlight = 0;
  /** URL and headers with placeholders expanded, set by each dial. */
  private launch: { url: string; headers: Record<string, string> } | null = null;

  constructor(readonly config: HttpMcpServerConfig) {}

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

  private buildTransport(
    authProvider: MokunOAuthProvider | undefined
  ): StreamableHTTPClientTransport {
    assertSupportedMcpTransport(this.config.transport);
    const url = new URL(this.launch?.url ?? this.config.url);
    const headers = this.launch?.headers ?? this.config.headers ?? {};
    // Every request — MCP, OAuth discovery, registration, token — passes the
    // URL guard (`utils/url-guard.ts`); token responses get vendor compat.
    const guardedFetch = withTokenResponseCompat(
      createGuardedMcpFetch({
        serverUrl: url,
        configHeaders: headers,
        ...(this.config.baseFetch ? { baseFetch: this.config.baseFetch } : {}),
        ...(this.config.resolveHost ? { resolveHost: this.config.resolveHost } : {})
      })
    );
    const options = {
      requestInit: { headers },
      fetch: authProvider ? this.bindCallbackOnChallenge(url, guardedFetch) : guardedFetch,
      ...(authProvider ? { authProvider } : {})
    };
    return new StreamableHTTPClientTransport(url, options);
  }

  /**
   * The SDK reads `redirectUrl` as soon as the MCP endpoint answers 401 (or a
   * 403 scope step-up), so the loopback callback server must be bound by then
   * — and needs to be bound only then.
   */
  private bindCallbackOnChallenge(serverUrl: URL, fetchFn: FetchLike): FetchLike {
    const endpoint = `${serverUrl.origin}${serverUrl.pathname}`;
    return async (input, init) => {
      const response = await fetchFn(input, init);
      const oauth = this.oauth;
      if ((response.status === 401 || response.status === 403) && oauth?.isInteractive) {
        const target = new URL(String(input));
        if (`${target.origin}${target.pathname}` === endpoint) await oauth.ensureCallbackServer();
      }
      return response;
    };
  }

  private open(): void {
    this.transport = this.buildTransport(this.oauth ?? undefined);
    this.client = createMcpClient(this.config.id, this.config.handlers, {
      versionNegotiation: resolveMcpVersionNegotiation("streamable-http")
    });
  }

  /** Run `action` as the user's own request: only inside it may the SDK open the browser for a sign-in. */
  withSignInPermitted<T>(action: () => Promise<T>): Promise<T> {
    this.signInPermitted = true;
    return action().finally(() => {
      this.signInPermitted = false;
    });
  }

  /**
   * Concurrent callers share one attempt. A failed connect leaves the client
   * closed (`sdkClient` null), so the next connect dials again.
   */
  connect(signal?: AbortSignal): Promise<void> {
    if (this.sdkClient) return Promise.resolve();
    return this.dialGate.run(
      (assertWanted) => this.dial(assertWanted, signal),
      () => this.close()
    );
  }

  private async dial(assertWanted: () => void, signal?: AbortSignal): Promise<void> {
    const expanded = await expandMcpLaunchSecrets(
      {
        name: this.config.id,
        url: this.config.url,
        ...(this.config.headers ? { headers: this.config.headers } : {})
      },
      this.config.secretLookup
    );
    this.launch = { url: expanded.url, headers: expanded.headers ?? {} };
    // The provider is inert until the server answers 401, so open servers
    // connect exactly as without it.
    if (this.config.oauthStorageDir) {
      this.oauth = new MokunOAuthProvider(
        this.config.id,
        this.config.oauthStorageDir,
        this.config.scope,
        this.config.oauth,
        this.config.oauthSecretStore,
        this.config.openAuthorizationUrl,
        (notice) => this.config.handlers?.onOAuthNotice?.(this.config.id, notice),
        this.config.url,
        () => this.signInPermitted
      );
    }
    assertWanted();
    this.open();

    this.inFlight += 1;
    try {
      await this.withDeadline("connect", (ms) =>
        this.client!.connect(this.transport!, requestOptions(ms, signal))
      );
    } catch (error) {
      if (!(await this.authorize(error))) throw explainAuthFailure(error, this.config.id);
      // A transport can only be started once, so reconnect on a fresh one — it
      // now finds the saved access token and connects without prompting again.
      await this.transport?.close().catch((error: unknown) => {
        noteSuppressedError("http-client.connect", error, "best-effort");
      });
      assertWanted();
      this.open();
      await this.withDeadline("connect", (ms) =>
        this.client!.connect(this.transport!, requestOptions(ms, retrySignal(signal)))
      );
    } finally {
      this.settle();
    }
  }

  /**
   * Run one request against the connected SDK client; a 401 that sent the
   * user to the browser is authorized and the request retried once. Every
   * post-connect request — tools, resources, prompts, app views — goes
   * through here, so it does not matter which one the server challenges.
   */
  async withAuthorization<T>(
    run: (sdk: Client, signal: AbortSignal | undefined) => Promise<T>,
    signal?: AbortSignal
  ): Promise<T> {
    const sdk = this.sdkClient;
    if (!sdk) throw new Error(`MCP client ${this.config.id} not connected`);
    this.inFlight += 1;
    try {
      try {
        return await run(sdk, signal);
      } catch (error) {
        if (!(await this.authorize(error))) throw explainAuthFailure(error, this.config.id);
        // Same transport: its per-request bearer read now finds the token.
        return await run(this.client ?? sdk, retrySignal(signal));
      }
    } finally {
      this.settle();
    }
  }

  /**
   * After a failed request: when the SDK sent the user to the browser, wait
   * for the loopback callback and exchange the code (`finishAuth` persists
   * the tokens). True → retry the request.
   */
  private async authorize(error: unknown): Promise<boolean> {
    const oauth = this.oauth;
    const transport = this.transport;
    // Non-interactive grants (client_credentials) never redirect; an
    // UnauthorizedError there is a real failure, not a handshake step.
    if (!oauth?.isInteractive || !transport || !isUnauthorized(error)) return false;
    if (!this.authorization) {
      if (!oauth.takeRedirect()) return false;
      this.authorization = (async () => {
        try {
          await transport.finishAuth(await oauth.waitForAuthorizationCallback());
        } finally {
          // Concurrent 401s may have redirected again; this flow answered them.
          oauth.takeRedirect();
          this.authorization = null;
        }
      })();
    }
    await this.authorization;
    return true;
  }

  /** The loopback server is only needed while a challenged request is in flight. */
  private settle(): void {
    this.inFlight -= 1;
    if (this.inFlight === 0 && !this.authorization) this.oauth?.closeCallbackServer();
  }

  /** The underlying SDK client, once connected (for resource/prompt reads). */
  get sdkClient(): Client | null {
    return this.dialGate.dialing ? null : this.client;
  }

  /** Whether it declared the roots capability (`buildClientCapabilities`): only then may it be told roots changed. */
  get declaresRoots(): boolean {
    return Boolean(this.config.handlers?.roots);
  }

  async listTools(signal?: AbortSignal): Promise<Tool[]> {
    const result = await this.withAuthorization(
      (sdk, requestSignal) =>
        this.withDeadline("list", (ms) =>
          sdk.request({ method: "tools/list" }, requestOptions(ms, requestSignal))
        ),
      signal
    );
    return result.tools;
  }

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
      // Ignore errors during disconnect — the server may already be unavailable.
      noteSuppressedError("http-client.disconnect#1", error, "probe");
    } finally {
      if (!this.authorization) this.oauth?.closeCallbackServer();
    }
  }

  get id(): string {
    return this.config.id;
  }

  get readOnly(): boolean {
    return false;
  }
}

function explainAuthFailure(error: unknown, serverId: string): unknown {
  if (!isMissingDynamicRegistration(error)) return error;
  return new Error(
    `OAuth for ${serverId} needs a client: the authorization server offers no dynamic client registration. ` +
      `Set "oauth": { "clientId": … } (pre-registered) or "oauth": { "clientMetadataUrl": … } (if it supports client metadata documents) for this server.`
  );
}
