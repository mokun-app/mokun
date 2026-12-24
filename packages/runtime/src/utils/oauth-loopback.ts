/**
 * What every sign-in in the system browser needs (RFC 8252, PKCE): the
 * one-time secrets and the loopback listener one attempt waits on. The
 * redirect is a cross-site navigation by design, so the shared
 * `loopbackRequestRefusal` (which turns cross-site requests away) cannot front
 * it: the Host header is checked here and only the attempt's own `state` is
 * accepted.
 */

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { oauthCallbackPage } from "../mcp/oauth-callback-page.js";

export function randomUrlToken(byteLength = 32): string {
  return randomBytes(byteLength).toString("base64url");
}

export function createPkcePair(): { verifier: string; challenge: string } {
  const verifier = randomUrlToken(32);
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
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

/** The browser never came back: the time ran out, or the attempt was ended here. */
export class SignInWaitEnded extends Error {
  constructor(readonly reason: "timed_out" | "cancelled") {
    super(reason === "timed_out" ? "Sign-in timed out" : "Sign-in was cancelled");
    this.name = "SignInWaitEnded";
  }
}

export interface CallbackServerOptions {
  /** Tried first; any free port when it is taken, or when it is 0. */
  port: number;
  path: string;
  /** What the browser page says when the sign-in worked. */
  connected: string;
}

export interface CallbackServer {
  redirectUri: string;
  /** Resolves on the first callback carrying `state`; rejects with `SignInWaitEnded`. */
  waitForCallback(state: string, timeoutMs: number): Promise<CallbackResult>;
  close(): void;
}

function listenOn(server: Server, port: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const onError = (error: Error) => reject(error);
    server.once("error", onError);
    server.listen(port, "127.0.0.1", () => {
      server.off("error", onError);
      resolve();
    });
  });
}

async function bind(server: Server, preferredPort: number): Promise<number> {
  try {
    await listenOn(server, preferredPort);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EADDRINUSE" || preferredPort === 0) throw error;
    await listenOn(server, 0);
  }
  return (server.address() as AddressInfo).port;
}

export async function startCallbackServer(options: CallbackServerOptions): Promise<CallbackServer> {
  let settle: ((result: CallbackResult) => void) | undefined;
  let expectedState = "";
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const wrongHost = req.headers.host !== `127.0.0.1:${(server.address() as AddressInfo).port}`;
    if (wrongHost || req.method !== "GET" || url.pathname !== options.path) {
      res.writeHead(404).end();
      return;
    }
    const result = parseAuthorizeCallback(url.searchParams, expectedState);
    const accepted = result.kind === "code" || result.error !== "state_mismatch";
    const page =
      result.kind === "code"
        ? oauthCallbackPage("success", options.connected)
        : oauthCallbackPage("error", "The sign-in did not finish. Return to Mokun and try again.");
    res.writeHead(accepted && result.kind === "code" ? 200 : 400, {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store"
    });
    res.end(page);
    // A stray request with a foreign state must not end the attempt.
    if (accepted) settle?.(result);
  });
  const port = await bind(server, options.port);
  let rejectWait: ((error: Error) => void) | undefined;
  return {
    redirectUri: `http://127.0.0.1:${port}${options.path}`,
    waitForCallback: (state, timeoutMs) =>
      new Promise<CallbackResult>((resolve, reject) => {
        expectedState = state;
        const timer = setTimeout(() => reject(new SignInWaitEnded("timed_out")), timeoutMs);
        settle = (result) => {
          clearTimeout(timer);
          resolve(result);
        };
        rejectWait = (error) => {
          clearTimeout(timer);
          reject(error);
        };
      }),
    close: () => {
      rejectWait?.(new SignInWaitEnded("cancelled"));
      server.close();
      server.closeAllConnections();
    }
  };
}
