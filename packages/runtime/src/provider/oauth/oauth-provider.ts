import { spawn } from "node:child_process";
import path from "node:path";
import type {
  OAuthClientMetadata,
  OAuthClientProvider,
  OAuthDiscoveryState,
  StoredOAuthClientInformation,
  StoredOAuthTokens
} from "@modelcontextprotocol/client";
import { validateClientMetadataUrl } from "@modelcontextprotocol/client";
import { OAuthAuthorizationIncompleteError, OAuthCallbackServer } from "./oauth-callback-server.js";
import {
  hasSecrets,
  mcpOAuthStoragePath,
  readMcpOAuthState,
  writeMcpOAuthState,
  type PersistedOAuthState
} from "./mcp-oauth-store.js";
import { sealingStore, type OsSecretStore } from "../../utils/os-secret-store.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

export { OAuthAuthorizationIncompleteError };
export {
  canonicalMcpEndpoint,
  clearPersistedMcpOAuth,
  mcpOAuthStoragePath
} from "./mcp-oauth-store.js";

/**
 * OAuth grant/registration options for a remote MCP server.
 *
 * Client registration priority (the SDK walks it when no client is cached):
 *  1. `clientId`/`clientSecret` — a **pre-registered static client**;
 *  2. `clientMetadataUrl` — a **Client ID Metadata Document** (CIMD) the user or
 *     their org hosts on https, used when the authorization server advertises
 *     `client_id_metadata_document_supported` (Mokun hosts no CIMD of its own);
 *  3. Dynamic Client Registration;
 *  4. none → `HttpMcpClient` reports that a client must be configured.
 * `grantType: "client_credentials"` selects headless service-account auth.
 */
export interface McpOAuthOptions {
  grantType?: "authorization_code" | "client_credentials";
  clientId?: string;
  clientSecret?: string;
  clientMetadataUrl?: string;
  /**
   * Pin the loopback callback port (`mcp.json` `oauth.callbackPort`) so the
   * cached registration keeps matching across launches on authorization
   * servers that accept exactly one exact redirect URI. A busy pin falls back
   * to an ephemeral port.
   */
  callbackPort?: number;
}

/** What the user should hear about a sign-in that did not go the way the server config asked. */
export type McpOAuthNotice =
  | { kind: "callback_port_busy"; port: number }
  | { kind: "sign_in_required"; reason: McpSignInReason };

/**
 * The portless loopback redirect registered alongside the bound port
 * (RFC 8252 section 7.3): an authorization server that matches loopback
 * redirects while ignoring the port keeps accepting a later, differently-ported
 * callback without a new registration.
 */
const PORTLESS_LOOPBACK_REDIRECT = "http://127.0.0.1/callback";

/**
 * OAuth 2.0 client provider for remote MCP servers (streamable-http / SSE).
 *
 * Mokun is a desktop app with no fixed redirect URI, so we use the loopback
 * flow (RFC 8252): bind an ephemeral `127.0.0.1` port, register it as the
 * redirect URI via dynamic client registration, open the system browser for the
 * user to consent, and capture the authorization code on the loopback server.
 * Tokens and the registered client persist through `mcp-oauth-store.ts` (sealed
 * under an OS secure-store key when one is available) so subsequent launches
 * reconnect silently (refreshing when the access token expires).
 *
 * The provider is inert unless the server actually demands auth: the SDK only
 * invokes it after a 401, so attaching it to an open server costs nothing.
 */
/**
 * The server needs a sign-in, and nobody asked for one: a background start,
 * reload or reconnect never opens a browser. `reason` says why the stored
 * grant cannot be used so clients can word "Sign in again".
 */
export type McpSignInReason = "not_signed_in" | "token_rejected" | "key_store_locked";

export class OAuthSignInRequiredError extends OAuthAuthorizationIncompleteError {
  override readonly name = "OAuthSignInRequiredError";
  constructor(readonly reason: McpSignInReason) {
    super(`Sign-in required (${reason}); waiting for the user to connect`);
  }
}

export class MokunOAuthProvider implements OAuthClientProvider {
  private readonly storagePath: string;
  private readonly storageDir: string;
  private cache: PersistedOAuthState | null = null;
  private readonly callbackServer: OAuthCallbackServer;
  private redirected = false;
  /** The server refused the stored refresh token (`invalid_grant`): that grant is dead, not unreadable. */
  private tokensRejected = false;
  private readonly serverHost: string | null;

  private readonly options: McpOAuthOptions;

  constructor(
    private readonly serverId: string,
    storageDir: string,
    private readonly scope?: string,
    options?: McpOAuthOptions,
    /** OS secure store sealing the secrets; absent → local sealing once consented, else memory. */
    private readonly secretStore?: OsSecretStore | null,
    /** Opens the authorization page; the system browser unless a test injects one. */
    private readonly openUrl: (url: string) => void = openInBrowser,
    /** Tells the user (a chat notice in the GUI hosts); the log line stays for diagnosis. */
    private readonly notify?: (notice: McpOAuthNotice) => void,
    /** The server's endpoint: state is keyed by name plus this URL, so another URL never reads it. */
    serverUrl?: string,
    /** True only while a user action (Connect / Reconnect) asked for a sign-in; background starts never open a browser. */
    private readonly mayOpenBrowser: () => boolean = () => true
  ) {
    this.serverHost = hostOf(serverUrl);
    this.options = options ?? {};
    this.callbackServer = new OAuthCallbackServer(serverId, this.pinnedPort, (port) =>
      this.notify?.({ kind: "callback_port_busy", port })
    );
    this.storageDir = storageDir;
    this.storagePath = mcpOAuthStoragePath(serverId, storageDir, serverUrl);
    const metadataUrl = this.options.clientMetadataUrl?.trim();
    if (metadataUrl && this.isInteractive && !this.hasStaticClient) {
      // Throws on a non-https / root-path URL: a misconfigured CIMD must not
      // silently fall through to DCR.
      validateClientMetadataUrl(metadataUrl);
      this.clientMetadataUrl = metadataUrl;
    }

    // Only override the SDK's token-endpoint auth for a static confidential
    // client. Leaving this undefined for public/dynamic clients preserves the
    // standard PKCE flow (client_id in the body, no secret).
    if (this.options.clientId && this.options.clientSecret) {
      const { clientId, clientSecret } = this.options;
      this.addClientAuthentication = (_headers, params) => {
        params.set("client_id", clientId);
        params.set("client_secret", clientSecret);
      };
    }
  }

  /**
   * True for browser-based flows (authorization_code). client_credentials is
   * a non-interactive 2-legged flow: no loopback server, no redirect.
   */
  get isInteractive(): boolean {
    return this.options.grantType !== "client_credentials";
  }

  private get hasStaticClient(): boolean {
    return typeof this.options.clientId === "string" && this.options.clientId.length > 0;
  }

  /**
   * Bind the loopback callback server so `redirectUrl` is valid before the SDK
   * begins the authorization flow. `HttpMcpClient` awaits it when the MCP
   * endpoint answers 401/403 — before the SDK reads `redirectUrl` — so a server
   * that never challenges never binds a port. Idempotent. A rebind prefers the
   * port used before (`callbackPort`, else the last one) so a cached
   * registration stays valid within a launch; only a busy port goes ephemeral,
   * which the stale-registration check re-registers before the next consent.
   */
  async ensureCallbackServer(): Promise<void> {
    await this.callbackServer.ensure();
  }

  /** Configured `oauth.callbackPort`; out-of-range values are ignored. */
  private get pinnedPort(): number | undefined {
    const port = this.options.callbackPort;
    return typeof port === "number" && Number.isInteger(port) && port >= 1024 && port <= 65535
      ? port
      : undefined;
  }

  /** Tear down the loopback server; safe to call multiple times. */
  closeCallbackServer(): void {
    this.callbackServer.close();
  }

  /** Wait for the browser to redirect back; resolves with the callback query for `finishAuth`. */
  waitForAuthorizationCallback(): Promise<URLSearchParams> {
    return this.callbackServer.waitForCallback();
  }

  // ── OAuthClientProvider interface ──────────────────────────────────────────

  /** CIMD client id (`McpOAuthOptions.clientMetadataUrl`); the SDK uses it only when the AS supports CIMD. */
  readonly clientMetadataUrl?: string;

  get redirectUrl(): string | undefined {
    // Non-interactive grants have no user agent to redirect. The SDK treats an
    // undefined redirectUrl as the signal for a headless flow.
    return this.isInteractive ? `http://127.0.0.1:${this.callbackServer.port}/callback` : undefined;
  }

  get clientMetadata(): OAuthClientMetadata {
    const grantTypes = this.isInteractive
      ? ["authorization_code", "refresh_token"]
      : ["client_credentials"];
    // A confidential client (static secret) authenticates the token endpoint
    // with its secret; a public desktop client uses PKCE with no secret.
    const authMethod = this.options.clientSecret ? "client_secret_post" : "none";
    const redirect = this.redirectUrl;
    return {
      client_name: "Mokun",
      redirect_uris: redirect ? [redirect, PORTLESS_LOOPBACK_REDIRECT] : [],
      grant_types: grantTypes,
      response_types: ["code"],
      token_endpoint_auth_method: authMethod,
      // Loopback desktop client (RFC 8252). Explicit so DCR defaults cannot
      // classify us as a confidential web client if redirect_uris is empty
      // during the first metadata read.
      ...(this.isInteractive ? { application_type: "native" as const } : {}),
      ...(this.scope ? { scope: this.scope } : {})
    };
  }

  /**
   * client_credentials token request parameters. Returning these tells the SDK
   * to run the 2-legged flow instead of expecting an authorization code.
   */
  prepareTokenRequest(scope?: string): URLSearchParams | undefined {
    if (this.isInteractive) return undefined;
    const params = new URLSearchParams({ grant_type: "client_credentials" });
    const effectiveScope = scope ?? this.scope;
    if (effectiveScope) params.set("scope", effectiveScope);
    return params;
  }

  /**
   * Inject a static confidential client's secret into token requests
   * (client_secret_post). Assigned only when such a client is configured — the
   * SDK calls this *instead of* its default auth logic, so a public/dynamic
   * client must leave it undefined to keep the standard PKCE flow intact.
   */
  addClientAuthentication?: (headers: Headers, params: URLSearchParams) => void;

  /** A fresh value per authorization request: only the newest browser hand-off can complete. */
  state(): string {
    return this.callbackServer.mintState();
  }

  async clientInformation(ctx?: {
    issuer?: string;
  }): Promise<StoredOAuthClientInformation | undefined> {
    // A pre-registered static client short-circuits dynamic registration: the
    // SDK skips DCR entirely when clientInformation() already has credentials.
    if (this.hasStaticClient) {
      return {
        client_id: this.options.clientId!,
        ...(this.options.clientSecret ? { client_secret: this.options.clientSecret } : {})
      };
    }
    const info = (await this.load()).clientInformation;
    if (!info) return undefined;
    if (ctx?.issuer && info.issuer && info.issuer !== ctx.issuer) return undefined;
    if (await this.registrationStale()) {
      // Consent runs anyway (no refreshable token), so the registration bound
      // to an earlier loopback port is replaced now — the SDK re-registers
      // with the port bound here instead of sending the stale one to the
      // browser, where an authorization server that matches redirect URIs
      // exactly would reject it.
      await this.invalidateCredentials("client");
      return undefined;
    }
    return info;
  }

  /**
   * True when the cached client was registered against a different loopback
   * port than the one bound now (or before the stamp existed). Refreshable
   * tokens are excluded: they stay bound to their client, and the SDK re-enters
   * `auth()` with the tokens dropped once a refresh fails.
   */
  private async registrationStale(): Promise<boolean> {
    if (!this.isInteractive || this.clientMetadataUrl) return false;
    const state = await this.load();
    if (!state.clientInformation || state.tokens?.refresh_token) return false;
    return state.registeredRedirectUri !== this.redirectUrl;
  }

  async saveClientInformation(info: StoredOAuthClientInformation): Promise<void> {
    const redirectUrl = this.redirectUrl;
    await this.update((state) => ({
      ...state,
      clientInformation: info,
      ...(redirectUrl ? { registeredRedirectUri: redirectUrl } : {})
    }));
  }

  async tokens(ctx?: { issuer?: string }): Promise<StoredOAuthTokens | undefined> {
    const tokens = (await this.load()).tokens;
    if (!tokens) return undefined;
    // Unstamped files still reconnect; reject only when both sides named an
    // issuer and they disagree (SEP-2352).
    if (ctx?.issuer && tokens.issuer && tokens.issuer !== ctx.issuer) return undefined;
    return tokens;
  }

  async saveTokens(tokens: StoredOAuthTokens): Promise<void> {
    await this.update((state) => ({ ...state, tokens }));
  }

  async saveDiscoveryState(state: OAuthDiscoveryState): Promise<void> {
    await this.update((next) => ({ ...next, discoveryState: state }));
  }

  async discoveryState(): Promise<OAuthDiscoveryState | undefined> {
    return (await this.load()).discoveryState;
  }

  async invalidateCredentials(
    scope: "all" | "client" | "tokens" | "verifier" | "discovery"
  ): Promise<void> {
    await this.update((state) => {
      if (scope === "all") return {};
      const next = { ...state };
      if (scope === "client") delete next.clientInformation;
      if (scope === "tokens") {
        delete next.tokens;
        this.tokensRejected = true;
      }
      if (scope === "verifier") delete next.codeVerifier;
      if (scope === "discovery") delete next.discoveryState;
      return next;
    });
  }

  async saveCodeVerifier(codeVerifier: string): Promise<void> {
    await this.update((state) => ({ ...state, codeVerifier }));
  }

  async codeVerifier(): Promise<string> {
    const verifier = (await this.load()).codeVerifier;
    if (!verifier) throw new Error("OAuth code verifier missing — restart the authorization flow");
    return verifier;
  }

  async redirectToAuthorization(authorizationUrl: URL): Promise<void> {
    assertOpenableAuthorizationUrl(authorizationUrl, this.serverHost);
    if (!this.mayOpenBrowser()) {
      const reason = await this.signInReason();
      this.notify?.({ kind: "sign_in_required", reason });
      throw new OAuthSignInRequiredError(reason);
    }
    console.warn(
      `[mcp:${this.serverId}] Authorization required — opening browser:\n  ${authorizationUrl.toString()}`
    );
    this.redirected = true;
    this.openUrl(authorizationUrl.toString());
  }

  private async signInReason(): Promise<McpSignInReason> {
    if ((await this.load()).secretsLocked) return "key_store_locked";
    return this.tokensRejected ? "token_rejected" : "not_signed_in";
  }

  /**
   * True once per browser hand-off: the SDK opened the authorization page, so
   * a loopback callback is due. A failed request without one (refresh failed
   * before a redirect, no client registration) has nothing to wait for.
   */
  takeRedirect(): boolean {
    const redirected = this.redirected;
    this.redirected = false;
    return redirected;
  }

  // ── Persistence ────────────────────────────────────────────────────────────

  /** The OS store, else local sealing once the user agreed; the state dir sits in the config dir. */
  private sealing(): OsSecretStore | null {
    return sealingStore(this.secretStore, path.dirname(this.storageDir));
  }

  private async load(): Promise<PersistedOAuthState> {
    this.cache ??= await readMcpOAuthState(this.storagePath, this.sealing());
    return this.cache;
  }

  private async update(mutate: (state: PersistedOAuthState) => PersistedOAuthState): Promise<void> {
    const next = mutate(await this.load());
    // A fresh sign-in replaces what could not be opened; until then the sealed file is left alone.
    if (hasSecrets(next)) delete next.secretsLocked;
    this.cache = next;
    await writeMcpOAuthState(this.storagePath, next, this.sealing());
  }
}

function hostOf(serverUrl: string | undefined): string | null {
  if (!serverUrl) return null;
  try {
    return new URL(serverUrl).hostname;
  } catch (error) {
    noteSuppressedError("mcp-oauth.server-host", error, "probe");
    return null;
  }
}

/**
 * The authorization endpoint comes from the MCP server's discovery metadata,
 * so it is untrusted: the SDK only rejects script-ish schemes, and the OS
 * opener would launch `file:` or custom app schemes. Plain `http:` is limited
 * to the MCP server's own loopback host: a remote server must not point the
 * browser at another local service.
 */
function assertOpenableAuthorizationUrl(url: URL, serverHost: string | null): void {
  const loopback = (host: string): boolean => ["127.0.0.1", "[::1]", "localhost"].includes(host);
  const loopbackHost = loopback(url.hostname);
  // The loopback spellings name one machine: a local server may advertise any of them.
  const ownHost =
    serverHost !== null && (url.hostname === serverHost || (loopbackHost && loopback(serverHost)));
  if (url.protocol === "https:" || (url.protocol === "http:" && loopbackHost && ownHost)) return;
  throw new Error(
    `Refusing to open authorization URL with scheme "${url.protocol}" on host "${url.hostname}": it must be https (http only for the MCP server's own loopback host)`
  );
}

/** Argv-only openers: the URL never passes through a shell, so `&` and quotes stay data. */
function browserOpeners(url: string): Array<{ command: string; args: string[] }> {
  if (process.platform === "darwin") {
    return [
      { command: "open", args: [url] },
      { command: "open", args: ["-u", url] }
    ];
  }
  if (process.platform === "win32") {
    return [{ command: "rundll32", args: ["url.dll,FileProtocolHandler", url] }];
  }
  return [
    { command: "xdg-open", args: [url] },
    { command: "gio", args: ["open", url] }
  ];
}

export function openInBrowser(url: string): void {
  for (const attempt of browserOpeners(url)) {
    try {
      const child = spawn(attempt.command, attempt.args, { detached: true, stdio: "ignore" });
      child.on("error", (error) =>
        noteSuppressedError("oauth-provider.open#spawn", error, "probe")
      );
      child.unref();
      return;
    } catch (error) {
      noteSuppressedError("oauth-provider.open#try", error, "probe");
    }
  }
}
