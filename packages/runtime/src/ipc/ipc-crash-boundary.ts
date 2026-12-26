import type { IncomingMessage, ServerResponse } from "node:http";
import { isIP } from "node:net";
import type { WebSocket } from "ws";
import { noteSuppressedError, unknownErrorMessage } from "../utils/unknown-error.js";

/**
 * The IPC server's crash boundary. A request, an upgrade or a socket is
 * handled on behalf of an untrusted peer (any local process, and any LAN peer
 * in companion mode) *before* it has proven the token, so nothing it can make
 * throw may reach `uncaughtException` — the host shuts the runtime down there.
 */

/**
 * Inbound WebSocket frames are `{"type":"ping"}`; nothing legitimate is large.
 * @provenance cap
 */
export const WS_MAX_PAYLOAD_BYTES = 64 * 1024;

/** The request target as a WHATWG URL, or null for one that is malformed. */
export function parseRequestUrl(rawUrl: string | undefined): URL | null {
  const target = rawUrl ?? "";
  if (!target.startsWith("/")) return null;
  try {
    return new URL(`http://localhost${target}`);
  } catch (error) {
    noteSuppressedError("ipc-crash-boundary.parseRequestUrl", error, "probe");
    return null;
  }
}

/** The query as `{key: first value}` — every consumer reads the first of a repeated key. */
export function firstQueryValues(url: URL): Record<string, string> {
  const values = Object.create(null) as Record<string, string>;
  for (const [key, value] of url.searchParams) if (!(key in values)) values[key] = value;
  return values;
}

/**
 * A hostname a DNS rebind cannot impersonate: a loopback spelling, an IP
 * literal (it resolves to itself), or a name the operator configured as the
 * bind host.
 */
function isUnspoofableHostname(hostname: string, configuredHosts: readonly string[]): boolean {
  const bare = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  return (
    bare === "localhost" ||
    isIP(bare) !== 0 ||
    configuredHosts.some((configured) => configured.toLowerCase() === bare)
  );
}

/**
 * `Origin` absent (every native client) or same-origin with the `Host` it
 * dialled, where that host is one a rebound DNS name cannot be: a page on a
 * rebound name is same-origin with its own `Host`, so equality alone proves
 * nothing.
 */
export function isAllowedWsOrigin(
  req: IncomingMessage,
  configuredHosts: readonly string[] = []
): boolean {
  const origin = req.headers?.origin;
  if (origin === undefined) return true;
  if (typeof origin !== "string") return false;
  try {
    const parsed = new URL(origin);
    return (
      parsed.host === req.headers.host && isUnspoofableHostname(parsed.hostname, configuredHosts)
    );
  } catch (error) {
    noteSuppressedError("ipc-crash-boundary.isAllowedWsOrigin", error, "probe");
    return false;
  }
}

export function answerJson(res: ServerResponse, status: number, body: unknown): void {
  if (res.headersSent) {
    res.destroy();
    return;
  }
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

function failRequest(res: ServerResponse, error: unknown): void {
  console.error(`[ipc-server] request failed: ${unknownErrorMessage(error)}`);
  try {
    answerJson(res, 500, { error: "Internal error" });
  } catch (answerError) {
    noteSuppressedError("ipc-crash-boundary.failRequest", answerError, "best-effort");
  }
}

/** A request listener whose sync throws and async rejections answer 500 instead of crashing. */
export function guardRequestListener(
  handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>
): (req: IncomingMessage, res: ServerResponse) => void {
  return (req, res) => {
    try {
      const pending = handler(req, res);
      if (pending) pending.catch((error: unknown) => failRequest(res, error));
    } catch (error) {
      failRequest(res, error);
    }
  };
}

/**
 * Attach FIRST on every accepted socket, including the ones about to be
 * closed: a frame the parser rejects (invalid UTF-8, oversize) is emitted as
 * `error`, and an emitter without a listener throws.
 */
export function guardWebSocket(ws: WebSocket): void {
  ws.on("error", (error: Error) => {
    noteSuppressedError("ipc-crash-boundary.ws", error, "best-effort");
  });
}
