/**
 * The loopback listener one sign-in attempt waits on. OpenAI accepts only an
 * HTTP callback on `127.0.0.1` (never `localhost`) whose path stays
 * `/auth/callback`; only the port may differ between attempts. The redirect is
 * a cross-site navigation by design, so the shared `loopbackRequestRefusal`
 * (which turns cross-site requests away) cannot front it: the Host header is
 * checked here and only the attempt's own `state` is accepted.
 */

import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { oauthCallbackPage } from "../../mcp/oauth-callback-page.js";
import { signInFailure } from "./chatgpt-plan-copy.js";
import { parseAuthorizeCallback, type CallbackResult } from "./chatgpt-plan-protocol.js";

const CALLBACK_PATH = "/auth/callback";

/**
 * Tried first so a re-sign-in keeps the registration's usual redirect (the
 * port OpenAI's docs use); any free port otherwise.
 * @provenance external
 */
export const CHATGPT_PLAN_PREFERRED_PORT = 1455;

export interface CallbackServer {
  redirectUri: string;
  /** Resolves on the first callback carrying `state`; rejects on timeout or `close()`. */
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

export async function startCallbackServer(preferredPort: number): Promise<CallbackServer> {
  let settle: ((result: CallbackResult) => void) | undefined;
  let expectedState = "";
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const wrongHost = req.headers.host !== `127.0.0.1:${(server.address() as AddressInfo).port}`;
    if (wrongHost || req.method !== "GET" || url.pathname !== CALLBACK_PATH) {
      res.writeHead(404).end();
      return;
    }
    const result = parseAuthorizeCallback(url.searchParams, expectedState);
    const accepted = result.kind === "code" || result.error !== "state_mismatch";
    const page =
      result.kind === "code"
        ? oauthCallbackPage("success", "ChatGPT is connected. You can return to Mokun.")
        : oauthCallbackPage("error", "The sign-in did not finish. Return to Mokun and try again.");
    res.writeHead(accepted && result.kind === "code" ? 200 : 400, {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store"
    });
    res.end(page);
    // A stray request with a foreign state must not end the attempt.
    if (accepted) settle?.(result);
  });
  const port = await bind(server, preferredPort);
  let rejectWait: ((error: Error) => void) | undefined;
  return {
    redirectUri: `http://127.0.0.1:${port}${CALLBACK_PATH}`,
    waitForCallback: (state, timeoutMs) =>
      new Promise<CallbackResult>((resolve, reject) => {
        expectedState = state;
        const timer = setTimeout(
          () => reject(signInFailure("chatgpt.signin.timed_out")),
          timeoutMs
        );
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
      rejectWait?.(signInFailure("chatgpt.signin.cancelled"));
      server.close();
      server.closeAllConnections();
    }
  };
}
