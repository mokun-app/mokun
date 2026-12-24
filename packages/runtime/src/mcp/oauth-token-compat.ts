/**
 * Token-endpoint response compatibility for OAuth providers that bend RFC 6749:
 *  - HTTP 200 carrying an error (`{"error":…}` without `access_token`, or the
 *    Slack-style `{"ok":false,"error":…}`) becomes the 400 it should have been;
 *  - vendor error codes (GitHub `bad_refresh_token`, Slack `token_revoked`, …)
 *    are mapped onto the standard code with the same meaning.
 *
 * The mapping is what makes recovery work: the SDK's `auth()` drops stale
 * tokens and re-authorizes only on `invalid_grant` / `invalid_client`; a
 * vendor spelling of "your refresh token is dead" would otherwise wedge the
 * server until the user deletes and re-adds it. Only token requests
 * (`POST` with a `grant_type` form field) are touched.
 */

import type { FetchLike } from "../utils/url-guard.js";
import { isRecord } from "../utils/unknown-record.js";

const STANDARD_ERRORS = new Set([
  "invalid_request",
  "invalid_client",
  "invalid_grant",
  "unauthorized_client",
  "unsupported_grant_type",
  "invalid_scope",
  "access_denied",
  "server_error",
  "temporarily_unavailable"
]);

/** Vendor token-endpoint error codes → RFC 6749 error codes. */
export const VENDOR_TOKEN_ERROR_MAP: Readonly<Record<string, string>> = Object.freeze({
  invalid_code: "invalid_grant",
  code_already_used: "invalid_grant",
  bad_verification_code: "invalid_grant",
  expired_token: "invalid_grant",
  token_expired: "invalid_grant",
  token_revoked: "invalid_grant",
  invalid_refresh_token: "invalid_grant",
  bad_refresh_token: "invalid_grant",
  redirect_uri_mismatch: "invalid_grant",
  bad_redirect_uri: "invalid_grant",
  invalid_client_id: "invalid_client",
  bad_client_secret: "invalid_client",
  incorrect_client_credentials: "invalid_client",
  no_scopes: "invalid_scope",
  invalid_auth: "access_denied"
});

function isTokenRequest(init: RequestInit | undefined): boolean {
  if ((init?.method ?? "GET").toUpperCase() !== "POST") return false;
  const body = init?.body;
  if (body instanceof URLSearchParams) return body.has("grant_type");
  return typeof body === "string" && /(?:^|&)grant_type=/.test(body);
}

function jsonResponse(body: Record<string, unknown>, source: Response, status: number): Response {
  const headers = new Headers(source.headers);
  headers.set("content-type", "application/json");
  headers.delete("content-length");
  headers.delete("content-encoding");
  return new Response(JSON.stringify(body), {
    status,
    statusText: status === source.status ? source.statusText : "Bad Request",
    headers
  });
}

/** Normalized error body, or null when the response needs no rewrite. */
export function normalizeTokenErrorBody(
  status: number,
  body: Record<string, unknown>
): { status: number; body: Record<string, unknown> } | null {
  const error = typeof body.error === "string" ? body.error : undefined;
  if (!error) return null;
  const errorWithSuccessStatus =
    status >= 200 && status < 300 && (body.ok === false || typeof body.access_token !== "string");
  if (status >= 200 && status < 300 && !errorWithSuccessStatus) return null;
  const mapped = STANDARD_ERRORS.has(error) ? error : (VENDOR_TOKEN_ERROR_MAP[error] ?? error);
  if (mapped === error && !errorWithSuccessStatus) return null;
  const description =
    typeof body.error_description === "string"
      ? body.error_description
      : mapped !== error
        ? `Provider error: ${error}`
        : undefined;
  return {
    status: errorWithSuccessStatus ? 400 : status,
    body: {
      error: mapped,
      ...(description ? { error_description: description } : {}),
      ...(typeof body.error_uri === "string" ? { error_uri: body.error_uri } : {})
    }
  };
}

export function withTokenResponseCompat(fetchFn: FetchLike): FetchLike {
  return async (url, init) => {
    const response = await fetchFn(url, init);
    if (!isTokenRequest(init)) return response;
    const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
    if (!contentType.includes("json")) return response;
    let parsed: unknown;
    try {
      parsed = JSON.parse(await response.clone().text());
    } catch (error) {
      // Not JSON after all — the SDK reports the raw body itself.
      console.debug?.("[mcp-oauth] token response is not JSON:", error);
      return response;
    }
    if (!isRecord(parsed)) return response;
    const normalized = normalizeTokenErrorBody(response.status, parsed);
    return normalized ? jsonResponse(normalized.body, response, normalized.status) : response;
  };
}
