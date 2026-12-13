/**
 * Optional user-supplied auth for web_fetch. Only a tight header allowlist
 * is forwarded — SSRF still owns the URL. Never log these values.
 */

const ALLOWED = new Set(["authorization", "cookie", "x-api-key"]);

export function sanitizeFetchAuthHeaders(raw: unknown, cookie?: unknown): Record<string, string> {
  const headers: Record<string, string> = {};
  const record =
    raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  for (const [key, value] of Object.entries(record)) {
    const name = key.trim().toLowerCase();
    if (!ALLOWED.has(name) || typeof value !== "string" || !value.trim()) continue;
    headers[name] = value.trim().slice(0, 8_192);
  }
  if (typeof cookie === "string" && cookie.trim() && !headers.cookie) {
    headers.cookie = cookie.trim().slice(0, 8_192);
  }
  return headers;
}
