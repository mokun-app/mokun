/**
 * The ChatGPT plan sign-in as one object: status for the clients, the access
 * token the gateway sends (refreshed once at a time, rotated token persisted
 * before use), the browser sign-in and the sign-out.
 */

import type {
  ChatgptPlanCredentials,
  ChatgptPlanRegistration
} from "./chatgpt-plan-credentials.js";
import {
  CHATGPT_PLAN_CALLBACK_PATH,
  CHATGPT_PLAN_DIRECT_SCOPE,
  CHATGPT_PLAN_USAGE_URL,
  buildAuthorizeUrl,
  classifyRefreshFailure,
  describeExchangeFailure,
  exchangeAuthorizationCode,
  fetchJwks,
  fetchOidcDocument,
  mintAgentHostId,
  refreshAccessToken,
  revokeRefreshToken,
  verifyIdToken,
  type ChatgptPlanTokens,
  type FetchLike,
  type OidcDocument
} from "./chatgpt-plan-protocol.js";
import {
  authErrorPhrase,
  signInErrorPhrase,
  signInFailure,
  type ChatgptPlanAuthErrorKind
} from "./chatgpt-plan-copy.js";
import { renderBasePhrase } from "../../agent/presentation/display-catalog/render-phrase.js";
import type { DisplayPhrase } from "../../contracts/presentation-types.js";
import { failOpenBounds, withLearnedRequest } from "../../utils/deadline.js";
import { opClass } from "../../utils/learned-deadline.js";
import {
  createPkcePair,
  randomUrlToken,
  startCallbackServer,
  type CallbackServer
} from "../../utils/oauth-loopback.js";
import { logRuntimeEvent } from "../../utils/runtime-log.js";
import { noteSuppressedError, unknownErrorMessage } from "../../utils/unknown-error.js";

export type ChatgptPlanState = "signed_out" | "signing_in" | "signed_in" | "needs_reauth";

export interface ChatgptPlanStatus {
  state: ChatgptPlanState;
  email?: string;
  /** False when the user signed in but did not grant the plan permission. */
  planUsageEnabled: boolean;
  error?: string;
  /** Runtime-only: the catalog phrase behind `error`; the IPC layer shows it in the caller's language and removes it from the wire. */
  displayPhrases?: { error: DisplayPhrase };
  usageUrl: string;
  /**
   * While `signing_in`: the authorization link. A client offers it for copying
   * so the user can finish the sign-in in the browser profile or container
   * they choose (OpenAI keeps the request in a cookie of the window that opened it).
   */
  signInUrl?: string;
}

/** The token source failed; `kind` says whether signing in again helps. */
export class ChatgptPlanAuthError extends Error {
  constructor(
    readonly kind: ChatgptPlanAuthErrorKind,
    options?: { cause?: unknown }
  ) {
    super(renderBasePhrase(authErrorPhrase(kind)), options);
    this.name = "ChatgptPlanAuthError";
  }
}

export interface ChatgptPlanSessionDeps {
  store: {
    read(): Promise<ChatgptPlanCredentials | undefined>;
    write(credentials: ChatgptPlanCredentials): Promise<void>;
  };
  fetch: FetchLike;
  openUrl: (url: string) => void;
  /** Loopback port tried first; 0 asks the system for a free one. */
  preferredPort: number;
}

/**
 * Renew this long before the access token ends so a request never starts on a dying one.
 * @provenance design
 */
const REFRESH_SKEW_MS = 5 * 60_000;
/**
 * The user may take their time in the browser (password manager, 2FA).
 * @provenance design
 */
const SIGN_IN_TIMEOUT_MS = 10 * 60_000;

/**
 * Deadline until the machine's own auth round trips are learned.
 * @provenance prior
 */
const AUTH_REQUEST_PRIOR_MS = 15_000;

const hasPlanScope = (tokens: ChatgptPlanTokens | undefined): boolean =>
  !!tokens?.scopes.includes(CHATGPT_PLAN_DIRECT_SCOPE);

/** One line per sign-in step in the runtime log (stderr): where an attempt stopped, never a token or a code. */
const log = (message: string): void => logRuntimeEvent("chatgpt-plan", message);

export class ChatgptPlanSession {
  private creds: ChatgptPlanCredentials | undefined;
  private loaded: Promise<void> | undefined;
  private credsRead = false;
  private readonly listeners = new Set<() => void>();
  private refreshing: Promise<ChatgptPlanTokens> | undefined;
  private oidc: Promise<OidcDocument> | undefined;
  private pending: { server: CallbackServer; done: Promise<void> } | undefined;
  private lastError: DisplayPhrase | undefined;
  private signInUrl: string | undefined;

  /** Every call to the authorization server runs under a learned deadline: a hung server must not block token renewal. */
  private readonly request: FetchLike;

  constructor(private readonly deps: ChatgptPlanSessionDeps) {
    this.request = (url, init) =>
      withLearnedRequest(
        opClass("auth", "chatgpt-plan"),
        failOpenBounds(AUTH_REQUEST_PRIOR_MS),
        async (deadlineMs) => {
          const timeout = AbortSignal.timeout(deadlineMs);
          const signal = init.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
          const reply = await deps.fetch(url, { ...init, signal });
          const text = await reply.text();
          return { status: reply.status, text: () => Promise.resolve(text) };
        }
      );
  }

  private load(): Promise<void> {
    this.loaded ??= this.deps.store.read().then((creds) => {
      this.creds = creds;
      this.credsRead = true;
    });
    return this.loaded;
  }

  /**
   * The sign-in as a credential for the snapshot, without waiting: `undefined`
   * until the stored session was read (the read starts here and announces
   * itself through `onChange`).
   */
  credentialState(): "ok" | "missing" | "expired" | undefined {
    if (!this.credsRead) {
      void this.load().then(
        () => this.notifyChange(),
        (error: unknown) => noteSuppressedError("chatgpt-plan-session.load", error, "probe")
      );
      return undefined;
    }
    const registration = this.creds?.registration;
    return !registration ? "missing" : registration.tokens ? "ok" : "expired";
  }

  /** Called after the stored sign-in was read, changed or ended. Returns unsubscribe. */
  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notifyChange(): void {
    for (const listener of this.listeners) {
      try {
        listener();
      } catch (error) {
        noteSuppressedError("chatgpt-plan-session.listener", error, "best-effort");
      }
    }
  }

  async status(): Promise<ChatgptPlanStatus> {
    await this.load();
    const registration = this.creds?.registration;
    const state: ChatgptPlanState = this.pending
      ? "signing_in"
      : !registration
        ? "signed_out"
        : registration.tokens
          ? "signed_in"
          : "needs_reauth";
    return {
      state,
      ...(registration?.email ? { email: registration.email } : {}),
      planUsageEnabled: hasPlanScope(registration?.tokens),
      ...(this.lastError
        ? { error: renderBasePhrase(this.lastError), displayPhrases: { error: this.lastError } }
        : {}),
      usageUrl: CHATGPT_PLAN_USAGE_URL,
      ...(this.pending && this.signInUrl ? { signInUrl: this.signInUrl } : {})
    };
  }

  /** The current access token when it is still good; the probes that cannot wait use this. */
  peekAccessToken(): string | undefined {
    const tokens = this.creds?.registration?.tokens;
    return tokens && tokens.expiresAt - REFRESH_SKEW_MS > Date.now()
      ? tokens.accessToken
      : undefined;
  }

  async accessToken(): Promise<string> {
    await this.load();
    const registration = this.creds?.registration;
    if (!registration) throw new ChatgptPlanAuthError("signed_out");
    const tokens = registration.tokens;
    if (!tokens) throw new ChatgptPlanAuthError("needs_reauth");
    if (!hasPlanScope(tokens)) throw new ChatgptPlanAuthError("plan_usage_disabled");
    if (tokens.expiresAt - REFRESH_SKEW_MS > Date.now()) return tokens.accessToken;
    return (await this.refresh(registration)).accessToken;
  }

  /** A request answered 401: the token may have been revoked or rotated elsewhere. */
  async renewAfterRejection(rejected: string): Promise<string> {
    await this.load();
    const registration = this.creds?.registration;
    if (!registration?.tokens)
      throw new ChatgptPlanAuthError(registration ? "needs_reauth" : "signed_out");
    if (registration.tokens.accessToken !== rejected) return registration.tokens.accessToken;
    return (await this.refresh(registration)).accessToken;
  }

  private refresh(registration: ChatgptPlanRegistration): Promise<ChatgptPlanTokens> {
    this.refreshing ??= this.runRefresh(registration).finally(() => {
      this.refreshing = undefined;
    });
    return this.refreshing;
  }

  /** Another runtime on this machine may have rotated the token already; its file wins. */
  private async adoptNewerTokens(
    attempted: ChatgptPlanTokens
  ): Promise<ChatgptPlanTokens | undefined> {
    const onDisk = (await this.deps.store.read())?.registration;
    const tokens = onDisk?.tokens;
    if (!onDisk || !tokens || tokens.refreshToken === attempted.refreshToken) return undefined;
    this.creds = { ...(this.creds as ChatgptPlanCredentials), registration: onDisk };
    return tokens;
  }

  private async runRefresh(registration: ChatgptPlanRegistration): Promise<ChatgptPlanTokens> {
    const current = registration.tokens as ChatgptPlanTokens;
    const adopted = await this.adoptNewerTokens(current);
    if (adopted && adopted.expiresAt - REFRESH_SKEW_MS > Date.now()) return adopted;
    try {
      const next = await refreshAccessToken(this.request, {
        clientId: registration.clientId,
        current: adopted ?? current,
        now: Date.now()
      });
      // The old refresh token is spent: keep the new one in memory even if the disk write fails.
      await this.commit({ ...registration, tokens: next, savedAt: Date.now() });
      this.lastError = undefined;
      return next;
    } catch (error) {
      const failure = classifyRefreshFailure(error);
      if (failure === "reauthorize") {
        const raced = await this.adoptNewerTokens(current);
        if (raced) return raced;
        const { tokens: _spent, ...kept } = registration;
        await this.commit(kept);
        this.lastError = authErrorPhrase("needs_reauth");
        throw new ChatgptPlanAuthError("needs_reauth", { cause: error });
      }
      throw new ChatgptPlanAuthError(failure === "client" ? "client" : "unavailable", {
        cause: error
      });
    }
  }

  private async commit(registration: ChatgptPlanRegistration | undefined): Promise<void> {
    const agentHostId = this.creds?.agentHostId ?? mintAgentHostId();
    this.creds = { agentHostId, ...(registration ? { registration } : {}) };
    try {
      await this.deps.store.write(this.creds);
    } catch (error) {
      noteSuppressedError("chatgpt-plan-session.commit", error, "best-effort");
    }
    this.notifyChange();
  }

  private oidcDocument(): Promise<OidcDocument> {
    this.oidc ??= fetchOidcDocument(this.request).catch((error: unknown) => {
      this.oidc = undefined;
      throw error;
    });
    return this.oidc;
  }

  /** `openBrowser: false` only waits for the callback; the user opens the link from the status themselves. */
  async startSignIn(options: { openBrowser?: boolean } = {}): Promise<ChatgptPlanStatus> {
    await this.load();
    if (!this.pending) {
      this.lastError = undefined;
      try {
        const server = await startCallbackServer({
          port: this.deps.preferredPort,
          path: CHATGPT_PLAN_CALLBACK_PATH,
          connected: "ChatGPT is connected. You can return to Mokun."
        });
        log(`sign-in started, waiting on ${server.redirectUri}`);
        const done = this.runSignIn(server, options.openBrowser !== false)
          .catch((error: unknown) => {
            this.lastError = signInErrorPhrase(error);
            log(`sign-in ended: ${unknownErrorMessage(error)}`);
          })
          .finally(() => {
            server.close();
            this.pending = undefined;
            this.signInUrl = undefined;
          });
        this.pending = { server, done };
      } catch (error) {
        this.lastError = signInErrorPhrase(error);
      }
    }
    return this.status();
  }

  async cancelSignIn(): Promise<ChatgptPlanStatus> {
    const pending = this.pending;
    pending?.server.close();
    await pending?.done;
    this.lastError = undefined;
    return this.status();
  }

  private async runSignIn(server: CallbackServer, openBrowser: boolean): Promise<void> {
    const agentHostId = this.creds?.agentHostId ?? mintAgentHostId();
    const known = this.creds?.registration;
    const { verifier, challenge } = createPkcePair();
    const state = randomUrlToken();
    const nonce = randomUrlToken();
    const url = buildAuthorizeUrl({
      ...(known ? { clientId: known.clientId } : {}),
      agentHostId,
      redirectUri: server.redirectUri,
      state,
      nonce,
      codeChallenge: challenge,
      ...(known?.idToken ? { idTokenHint: known.idToken } : {}),
      ...(known?.email ? { loginHint: known.email } : {}),
      ...(known && !hasPlanScope(known.tokens) ? { forceConsent: true } : {})
    });
    const waiting = server.waitForCallback(state, SIGN_IN_TIMEOUT_MS);
    waiting.catch((error: unknown) =>
      noteSuppressedError("chatgpt-plan-session.wait", error, "probe")
    );
    this.signInUrl = url;
    if (openBrowser) this.deps.openUrl(url);
    const callback = await waiting;
    log(
      callback.kind === "code"
        ? "browser returned with an authorization code"
        : `browser returned with an error: ${callback.error}`
    );
    if (callback.kind === "error") {
      throw callback.error === "access_denied"
        ? signInFailure("chatgpt.signin.declined")
        : signInFailure("chatgpt.signin.not_finished", { reason: callback.error });
    }
    const clientId = known?.clientId ?? callback.clientId;
    if (!clientId) throw signInFailure("chatgpt.signin.no_client");
    if (known && callback.clientId && callback.clientId !== known.clientId) {
      throw signInFailure("chatgpt.signin.other_registration");
    }
    const tokens = await exchangeAuthorizationCode(this.request, {
      clientId,
      code: callback.code,
      verifier,
      redirectUri: server.redirectUri,
      now: Date.now()
    }).catch((error: unknown) => {
      throw describeExchangeFailure(error);
    });
    if (!tokens.idToken) throw signInFailure("chatgpt.signin.no_id_token");
    const { jwksUri } = await this.oidcDocument();
    const identity = verifyIdToken(tokens.idToken, {
      keys: await fetchJwks(this.request, jwksUri),
      clientId,
      nonce,
      now: Date.now()
    });
    if (known && known.subject !== identity.subject) {
      throw signInFailure("chatgpt.signin.other_account");
    }
    log(
      `signed in; plan usage ${hasPlanScope(tokens) ? "granted" : "not granted"} (scopes: ${tokens.scopes.join(" ")})`
    );
    await this.commit({
      clientId,
      subject: identity.subject,
      ...(identity.email ? { email: identity.email } : {}),
      idToken: tokens.idToken,
      tokens,
      savedAt: Date.now()
    });
  }

  /**
   * Ends the renewable session at the server when it can, then forgets the
   * registration (the host id stays): a later sign-in may be another account,
   * and a client stays bound to the workspace it was registered with.
   */
  async signOut(): Promise<{ status: ChatgptPlanStatus; revoked: boolean }> {
    await this.cancelSignIn();
    const registration = this.creds?.registration;
    let revoked = false;
    if (registration?.tokens) {
      try {
        const { revocationEndpoint } = await this.oidcDocument();
        if (revocationEndpoint) {
          await revokeRefreshToken(this.request, {
            endpoint: revocationEndpoint,
            clientId: registration.clientId,
            refreshToken: registration.tokens.refreshToken
          });
          revoked = true;
        }
      } catch (error) {
        noteSuppressedError("chatgpt-plan-session.revoke", error, "best-effort");
      }
    }
    await this.commit(undefined);
    this.lastError = undefined;
    return { status: await this.status(), revoked };
  }
}
