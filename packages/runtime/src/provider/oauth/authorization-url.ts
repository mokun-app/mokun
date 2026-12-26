/** What of an MCP server's sign-in metadata may be opened in the user's browser. */

import { noteSuppressedError } from "../../utils/unknown-error.js";

export function hostOf(serverUrl: string | undefined): string | null {
  if (!serverUrl) return null;
  try {
    return new URL(serverUrl).hostname;
  } catch (error) {
    noteSuppressedError("authorization-url.server-host", error, "probe");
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
export function assertOpenableAuthorizationUrl(url: URL, serverHost: string | null): void {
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
