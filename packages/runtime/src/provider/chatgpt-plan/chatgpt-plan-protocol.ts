/**
 * "Sign in with ChatGPT" plan usage for an open-source / locally hosted app:
 * OAuth 2.0 + OIDC with PKCE against auth.openai.com, a public client (no
 * secret) registered dynamically on first sign-in. Pure protocol steps here —
 * URL building, callback parsing, the three token-endpoint calls, ID-token
 * verification; state and storage live beside it.
 *
 * Model calls go to the public Responses API (`api.openai.com/v1`), never to
 * ChatGPT's `backend-api`.
 */

import {
  createHash,
  createPublicKey,
  randomBytes,
  timingSafeEqual,
  verify,
  type JsonWebKey
} from "node:crypto";

import { signInFailure } from "./chatgpt-plan-copy.js";
import { truncate } from "../../utils/text-utils.js";
import { noteSuppressedError, toError } from "../../utils/unknown-error.js";
import { isRecord } from "../../utils/unknown-record.js";

export const CHATGPT_PLAN_PROVIDER_ID = "chatgpt";
export const CHATGPT_PLAN_ISSUER = "https://auth.openai.com";
export const CHATGPT_PLAN_AUTHORIZE_URL = `${CHATGPT_PLAN_ISSUER}/api/accounts/authorize`;
export const CHATGPT_PLAN_TOKEN_URL = `${CHATGPT_PLAN_ISSUER}/api/accounts/oauth/token`;
export const CHATGPT_PLAN_DISCOVERY_URL = `${CHATGPT_PLAN_ISSUER}/.well-known/openid-configuration`;
export const CHATGPT_PLAN_JWKS_URL = `${CHATGPT_PLAN_ISSUER}/.well-known/jwks.json`;
export const CHATGPT_PLAN_RESOURCE = "https://api.openai.com/v1";
export const CHATGPT_PLAN_USAGE_URL = "https://chatgpt.com/settings/usage";
/** The user-visible name the registration shows in ChatGPT settings. */
export const CHATGPT_PLAN_AGENT_NAME = "Mokun";
/** Needed to use the plan; the identity scopes alone only prove who signed in. */
export const CHATGPT_PLAN_DIRECT_SCOPE = "chatgpt.tokens.use.direct";
export const CHATGPT_PLAN_SCOPES = [
  "openid",
  "profile",
  "email",
  "offline_access",
  "resource.invoke",
  CHATGPT_PLAN_DIRECT_SCOPE
].join(" ");

const DYNAMIC_CLIENT_ID = "dynamic_agent_client";
const HOST_ID_PREFIX = "urn:uuid:";

/**
 * Clock drift an ID token's expiry tolerates.
 * @provenance contract
 */
const ID_TOKEN_CLOCK_SKEW_MS = 60_000;

export type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; body?: string; signal?: AbortSignal }
) => Promise<{ status: number; text(): Promise<string> }>;

/** A failed call to the authorization server. Carries the OAuth code, never a token. */
export class ChatgptPlanHttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | undefined,
    message: string
  ) {
    super(message);
    this.name = "ChatgptPlanHttpError";
  }
}

const base64url = (bytes: Buffer): string => bytes.toString("base64url");

export function randomUrlToken(byteLength = 32): string {
  return base64url(randomBytes(byteLength));
}

/** An opaque, stable id for this installation; chosen once, before the first sign-in. */
export function mintAgentHostId(): string {
  const bytes = randomBytes(16);
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${HOST_ID_PREFIX}${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function createPkcePair(): { verifier: string; challenge: string } {
  const verifier = randomUrlToken(32);
  return { verifier, challenge: base64url(createHash("sha256").update(verifier).digest()) };
}

export interface AuthorizeRequest {
  /** The issued client id of a registered account; absent registers a new one. */
  clientId?: string;
  agentHostId: string;
  redirectUri: string;
  state: string;
  nonce: string;
  codeChallenge: string;
  /** Re-sign-in of a known account: skips the account selector. */
  idTokenHint?: string;
  loginHint?: string;
  /** Asks again for a permission the user declined earlier (plan usage). */
  forceConsent?: boolean;
}

export function buildAuthorizeUrl(request: AuthorizeRequest): string {
  const url = new URL(CHATGPT_PLAN_AUTHORIZE_URL);
  const params = url.searchParams;
  params.set("client_id", request.clientId ?? DYNAMIC_CLIENT_ID);
  if (!request.clientId) params.set("agent_name_hint", CHATGPT_PLAN_AGENT_NAME);
  params.set("ext_agent_host_id", request.agentHostId);
  if (request.idTokenHint) params.set("id_token_hint", request.idTokenHint);
  if (request.loginHint) params.set("login_hint", request.loginHint);
  if (request.forceConsent) params.set("prompt", "consent");
  params.set("response_type", "code");
  params.set("redirect_uri", request.redirectUri);
  params.set("scope", CHATGPT_PLAN_SCOPES);
  params.set("resource", CHATGPT_PLAN_RESOURCE);
  params.set("state", request.state);
  params.set("nonce", request.nonce);
  params.set("code_challenge_method", "S256");
  params.set("code_challenge", request.codeChallenge);
  return url.toString();
}

export type CallbackResult =
  | { kind: "code"; code: string; clientId?: string; scope?: string }
  | { kind: "error"; error: string; description?: string };

function sameSecret(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

/** The loopback request's query, checked against the pending attempt's `state`. */
export function parseAuthorizeCallback(
  query: URLSearchParams,
  expectedState: string
): CallbackResult {
  const state = query.get("state");
  if (!state || !sameSecret(state, expectedState)) {
    return { kind: "error", error: "state_mismatch" };
  }
  const error = query.get("error");
  if (error) {
    const description = query.get("error_description");
    return { kind: "error", error, ...(description ? { description } : {}) };
  }
  const code = query.get("code");
  if (!code) return { kind: "error", error: "missing_code" };
  const clientId = query.get("client_id");
  const scope = query.get("scope");
  return {
    kind: "code",
    code,
    ...(clientId ? { clientId } : {}),
    ...(scope ? { scope } : {})
  };
}

export interface ChatgptPlanTokens {
  accessToken: string;
  refreshToken: string;
  idToken?: string;
  expiresAt: number;
  scopes: string[];
}

/** The token endpoint's reply; `previous` fills what a refresh omits. */
export function parseTokenResponse(
  body: unknown,
  now: number,
  previous?: Pick<ChatgptPlanTokens, "refreshToken" | "idToken" | "scopes">
): ChatgptPlanTokens {
  if (!isRecord(body)) throw new Error("Token response is not an object");
  const accessToken = body.access_token;
  const refreshToken = body.refresh_token ?? previous?.refreshToken;
  const expiresIn = body.expires_in;
  if (typeof accessToken !== "string" || !accessToken)
    throw new Error("Token response lacks access_token");
  if (typeof refreshToken !== "string" || !refreshToken)
    throw new Error("Token response lacks refresh_token");
  if (typeof expiresIn !== "number" || !(expiresIn > 0))
    throw new Error("Token response lacks expires_in");
  const idToken = typeof body.id_token === "string" ? body.id_token : previous?.idToken;
  const scopes =
    typeof body.scope === "string" && body.scope.trim()
      ? body.scope.split(/\s+/).filter(Boolean)
      : (previous?.scopes ?? []);
  return {
    accessToken,
    refreshToken,
    ...(idToken ? { idToken } : {}),
    expiresAt: now + expiresIn * 1000,
    scopes
  };
}

/** The server's own explanation of a refusal (it never echoes a token or a code). */
function oauthErrorDescription(body: unknown): string | undefined {
  if (!isRecord(body)) return undefined;
  const text =
    typeof body.error_description === "string"
      ? body.error_description
      : isRecord(body.error) && typeof body.error.message === "string"
        ? body.error.message
        : undefined;
  const trimmed = text?.trim();
  return trimmed ? truncate(trimmed, 240) : undefined;
}

function oauthErrorCode(body: unknown): string | undefined {
  if (!isRecord(body)) return undefined;
  if (typeof body.error === "string") return body.error;
  if (isRecord(body.error) && typeof body.error.code === "string") return body.error.code;
  return typeof body.code === "string" ? body.code : undefined;
}

/** A body that is not JSON (an HTML error page) is `undefined`, so the status decides the error. */
function parseJsonBody(text: string): unknown {
  try {
    return text ? JSON.parse(text) : undefined;
  } catch (error) {
    noteSuppressedError("chatgpt-plan-protocol.body", error, "probe");
    return undefined;
  }
}

async function postForm(
  fetchFn: FetchLike,
  url: string,
  form: Record<string, string>,
  signal?: AbortSignal
): Promise<{ status: number; body: unknown }> {
  const reply = await fetchFn(url, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      accept: "application/json",
      "user-agent": CHATGPT_PLAN_AGENT_NAME
    },
    body: new URLSearchParams(form).toString(),
    ...(signal ? { signal } : {})
  });
  return { status: reply.status, body: parseJsonBody(await reply.text()) };
}

async function tokenCall(
  fetchFn: FetchLike,
  form: Record<string, string>,
  signal?: AbortSignal
): Promise<unknown> {
  const { status, body } = await postForm(fetchFn, CHATGPT_PLAN_TOKEN_URL, form, signal);
  if (status !== 200) {
    const code = oauthErrorCode(body);
    const description = oauthErrorDescription(body);
    throw new ChatgptPlanHttpError(
      status,
      code,
      `Token endpoint answered ${status}${code ? ` (${code})` : ""}${description ? `: ${description}` : ""}`
    );
  }
  return body;
}

export async function exchangeAuthorizationCode(
  fetchFn: FetchLike,
  args: { clientId: string; code: string; verifier: string; redirectUri: string; now: number },
  signal?: AbortSignal
): Promise<ChatgptPlanTokens> {
  const body = await tokenCall(
    fetchFn,
    {
      grant_type: "authorization_code",
      client_id: args.clientId,
      code: args.code,
      code_verifier: args.verifier,
      redirect_uri: args.redirectUri,
      resource: CHATGPT_PLAN_RESOURCE
    },
    signal
  );
  return parseTokenResponse(body, args.now);
}

export async function refreshAccessToken(
  fetchFn: FetchLike,
  args: { clientId: string; current: ChatgptPlanTokens; now: number },
  signal?: AbortSignal
): Promise<ChatgptPlanTokens> {
  const body = await tokenCall(
    fetchFn,
    {
      grant_type: "refresh_token",
      client_id: args.clientId,
      refresh_token: args.current.refreshToken,
      resource: CHATGPT_PLAN_RESOURCE
    },
    signal
  );
  return parseTokenResponse(body, args.now, args.current);
}

/** Codes after which the refresh token is gone for good: sign in again. */
const TERMINAL_REFRESH_CODES: ReadonlySet<string> = new Set([
  "invalid_grant",
  "invalid_refresh_token",
  "token_expired",
  "refresh_token_expired",
  "refresh_token_invalidated",
  "refresh_token_reused"
]);

export type RefreshFailure = "reauthorize" | "client" | "transient";

export function classifyRefreshFailure(error: unknown): RefreshFailure {
  if (!(error instanceof ChatgptPlanHttpError)) return "transient";
  if (error.code && TERMINAL_REFRESH_CODES.has(error.code)) return "reauthorize";
  if (error.code === "invalid_client") return "client";
  return "transient";
}

/** A refused code exchange, as the user reads it. */
export function describeExchangeFailure(error: unknown): Error {
  if (error instanceof ChatgptPlanHttpError && error.code === "invalid_grant") {
    return signInFailure("chatgpt.signin.exchange_refused", { detail: error.message });
  }
  return toError(error);
}

/** Ends the renewable session at the server; a 200 is success, also for an already-dead token. */
export async function revokeRefreshToken(
  fetchFn: FetchLike,
  args: { endpoint: string; clientId: string; refreshToken: string },
  signal?: AbortSignal
): Promise<void> {
  const { status } = await postForm(
    fetchFn,
    args.endpoint,
    { token: args.refreshToken, token_type_hint: "refresh_token", client_id: args.clientId },
    signal
  );
  if (status !== 200)
    throw new ChatgptPlanHttpError(status, undefined, `Revocation answered ${status}`);
}

export interface OidcDocument {
  jwksUri: string;
  revocationEndpoint?: string;
}

export async function fetchOidcDocument(
  fetchFn: FetchLike,
  signal?: AbortSignal
): Promise<OidcDocument> {
  const reply = await fetchFn(CHATGPT_PLAN_DISCOVERY_URL, {
    method: "GET",
    headers: { accept: "application/json", "user-agent": CHATGPT_PLAN_AGENT_NAME },
    ...(signal ? { signal } : {})
  });
  const parsed = reply.status === 200 ? parseJsonBody(await reply.text()) : undefined;
  if (!isRecord(parsed)) {
    throw new ChatgptPlanHttpError(reply.status, undefined, "OIDC discovery failed");
  }
  return {
    jwksUri: typeof parsed.jwks_uri === "string" ? parsed.jwks_uri : CHATGPT_PLAN_JWKS_URL,
    ...(typeof parsed.revocation_endpoint === "string"
      ? { revocationEndpoint: parsed.revocation_endpoint }
      : {})
  };
}

export async function fetchJwks(
  fetchFn: FetchLike,
  jwksUri: string,
  signal?: AbortSignal
): Promise<JsonWebKey[]> {
  const reply = await fetchFn(jwksUri, {
    method: "GET",
    headers: { accept: "application/json", "user-agent": CHATGPT_PLAN_AGENT_NAME },
    ...(signal ? { signal } : {})
  });
  const parsed = reply.status === 200 ? parseJsonBody(await reply.text()) : undefined;
  if (!isRecord(parsed) || !Array.isArray(parsed.keys)) {
    throw new ChatgptPlanHttpError(reply.status, undefined, "JWKS fetch failed");
  }
  return parsed.keys.filter(isRecord) as JsonWebKey[];
}

export interface VerifiedIdentity {
  subject: string;
  email?: string;
}

function decodePart(part: string | undefined): Record<string, unknown> {
  const parsed: unknown = JSON.parse(Buffer.from(part ?? "", "base64url").toString("utf8"));
  if (!isRecord(parsed)) throw new Error("ID token part is not an object");
  return parsed;
}

/**
 * Signature (RS256 / ES256 against the published keys), issuer, audience =
 * the issued client id, expiry and the attempt's nonce. A valid ID token only
 * proves who signed in; the plan permission is a scope on the token response.
 */
export function verifyIdToken(
  idToken: string,
  args: { keys: JsonWebKey[]; clientId: string; nonce?: string; now: number }
): VerifiedIdentity {
  const [headerPart, payloadPart, signaturePart] = idToken.split(".");
  if (!headerPart || !payloadPart || !signaturePart) throw new Error("ID token is malformed");
  const header = decodePart(headerPart);
  const alg = header.alg;
  if (alg !== "RS256" && alg !== "ES256") throw new Error("ID token uses an unsupported algorithm");
  const candidates = args.keys.filter(
    (key) => (!header.kid || key.kid === header.kid) && key.kty === (alg === "RS256" ? "RSA" : "EC")
  );
  const signature = Buffer.from(signaturePart, "base64url");
  const signed = Buffer.from(`${headerPart}.${payloadPart}`);
  const valid = candidates.some((jwk) =>
    verify(
      "sha256",
      signed,
      alg === "ES256"
        ? { key: createPublicKey({ key: jwk, format: "jwk" }), dsaEncoding: "ieee-p1363" }
        : createPublicKey({ key: jwk, format: "jwk" }),
      signature
    )
  );
  if (!valid) throw new Error("ID token signature does not verify");

  const claims = decodePart(payloadPart);
  const audience = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (claims.iss !== CHATGPT_PLAN_ISSUER) throw new Error("ID token issuer is not OpenAI");
  if (!audience.includes(args.clientId)) throw new Error("ID token is for another client");
  if (typeof claims.exp !== "number" || claims.exp * 1000 < args.now - ID_TOKEN_CLOCK_SKEW_MS) {
    throw new Error("ID token has expired");
  }
  if (args.nonce !== undefined && claims.nonce !== args.nonce) {
    throw new Error("ID token nonce does not match");
  }
  if (typeof claims.sub !== "string" || !claims.sub) throw new Error("ID token has no subject");
  return {
    subject: claims.sub,
    ...(typeof claims.email === "string" && claims.email ? { email: claims.email } : {})
  };
}
