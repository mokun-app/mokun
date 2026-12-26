/**
 * Who signed in: OpenAI's published OIDC document and keys, and the ID token
 * verified against them.
 */

import { createPublicKey, verify, type JsonWebKey } from "node:crypto";

import {
  CHATGPT_PLAN_AGENT_NAME,
  CHATGPT_PLAN_DISCOVERY_URL,
  CHATGPT_PLAN_ISSUER,
  CHATGPT_PLAN_JWKS_URL,
  ChatgptPlanHttpError,
  parseJsonBody,
  type FetchLike
} from "./chatgpt-plan-protocol.js";
import { isRecord } from "../../utils/unknown-record.js";

/**
 * Clock drift an ID token's expiry tolerates.
 * @provenance contract
 */
const ID_TOKEN_CLOCK_SKEW_MS = 60_000;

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
  return parsed.keys.filter(isRecord);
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
