import { randomBytes } from "node:crypto";
import { createServer, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { oauthCallbackPage } from "../../utils/oauth-callback-page.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { isRecord } from "../../utils/unknown-record.js";

/**
 * How long we wait for the user to finish authorizing in their browser.
 * @provenance design
 */
const AUTH_TIMEOUT_MS = 5 * 60 * 1000;

/**
 * The browser hand-off ended without an authorization: the user let it time
 * out, denied it, or the callback carried no code. Nothing transient failed —
 * only the user can finish it, so automatic reconnects must not open the
 * browser again.
 */
export class OAuthAuthorizationIncompleteError extends Error {
  override readonly name: string = "OAuthAuthorizationIncompleteError";
}

function isAddrInUse(error: unknown): boolean {
  return isRecord(error) && error.code === "EADDRINUSE";
}

/**
 * The loopback HTTP server (RFC 8252) that captures one authorization
 * redirect on `127.0.0.1`.
 */
export class OAuthCallbackServer {
  private server: Server | null = null;
  private expectedState: string | null = null;
  private codePromise: Promise<URLSearchParams> | null = null;
  private resolveCode: ((params: URLSearchParams) => void) | null = null;
  private rejectCode: ((err: Error) => void) | null = null;
  /** The bound port; kept after a close so a rebind prefers it. */
  port = 0;

  constructor(
    private readonly label: string,
    private readonly pinnedPort: number | undefined,
    private readonly onPinnedPortBusy: (port: number) => void
  ) {}

  /** A fresh value per authorization request: only the newest browser hand-off can complete. */
  mintState(): string {
    this.expectedState = randomBytes(16).toString("hex");
    return this.expectedState;
  }

  /**
   * Bind the server. Idempotent. A rebind prefers the port used before (the
   * pinned one, else the last); only a busy port goes ephemeral.
   */
  async ensure(): Promise<void> {
    if (this.server) return;
    this.codePromise = new Promise<URLSearchParams>((resolve, reject) => {
      this.resolveCode = resolve;
      this.rejectCode = reject;
    });
    // Swallow the rejection if nobody is awaiting (e.g. server needed no auth):
    // an unhandled rejection would otherwise crash the runtime.
    this.codePromise.catch((error: unknown) => {
      noteSuppressedError("oauth-callback-server.ensureCallbackServer", error, "probe");
    });

    this.server = createServer((req, res) => {
      const requestUrl = new URL(req.url ?? "/", `http://127.0.0.1:${this.port}`);
      if (requestUrl.pathname !== "/callback") {
        res.writeHead(404).end("Not found");
        return;
      }
      this.handleCallback(requestUrl, res);
    });

    const preferred = this.pinnedPort ?? this.port;
    try {
      this.port = await this.listenOn(preferred);
    } catch (error) {
      if (!isAddrInUse(error) || preferred === 0) {
        this.close();
        throw error;
      }
      console.warn(
        `[mcp:${this.label}] callback port ${preferred} is busy — falling back to an ephemeral port`
      );
      if (this.pinnedPort === preferred) this.onPinnedPortBusy(preferred);
      try {
        this.port = await this.listenOn(0);
      } catch (fallbackError) {
        this.close();
        throw fallbackError;
      }
    }
  }

  /**
   * Any local process or web page can reach this port, so a hit counts (code
   * or error) only when it carries the `state` minted for the pending attempt.
   * Everything else gets the error page and leaves the attempt untouched. The
   * state is single-use. `error` / `iss` / `error_description` are
   * attacker-controlled until finishAuth validates `iss` (RFC 9207): never
   * rendered.
   */
  private handleCallback(requestUrl: URL, res: ServerResponse): void {
    const state = requestUrl.searchParams.get("state");
    const failPage = () =>
      res
        .writeHead(400, { "content-type": "text/html" })
        .end(
          oauthCallbackPage("error", "Authorization did not complete. You can close this window.")
        );
    if (!this.expectedState || state !== this.expectedState) {
      failPage();
      return;
    }
    this.expectedState = null;
    const code = requestUrl.searchParams.get("code");
    const failure = requestUrl.searchParams.get("error")
      ? "OAuth authorization was denied or failed"
      : code
        ? null
        : "OAuth callback missing authorization code";
    if (failure) {
      failPage();
      this.rejectCode?.(new OAuthAuthorizationIncompleteError(failure));
      return;
    }
    res
      .writeHead(200, { "content-type": "text/html" })
      .end(oauthCallbackPage("success", "You can close this window and return to Mokun."));
    this.resolveCode?.(new URLSearchParams(requestUrl.searchParams));
  }

  private listenOn(port: number): Promise<number> {
    return new Promise<number>((resolve, reject) => {
      const server = this.server!;
      const onError = (error: Error) => {
        server.off("listening", onListening);
        reject(error);
      };
      const onListening = () => {
        server.off("error", onError);
        resolve((server.address() as AddressInfo).port);
      };
      server.once("error", onError);
      server.once("listening", onListening);
      server.listen(port, "127.0.0.1");
    });
  }

  /** Tear down the server; safe to call multiple times. */
  close(): void {
    if (this.server) {
      this.server.close();
      this.server = null;
    }
    this.expectedState = null;
    this.rejectCode?.(new Error("OAuth callback server closed"));
    this.resolveCode = null;
    this.rejectCode = null;
  }

  /**
   * Wait for the browser to redirect back. Resolves with the callback query
   * (`code` + `iss`) so `transport.finishAuth` can run RFC 9207 validation.
   */
  async waitForCallback(): Promise<URLSearchParams> {
    if (!this.codePromise) {
      throw new Error("OAuth callback server not started");
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () =>
          reject(
            new OAuthAuthorizationIncompleteError(
              `OAuth authorization timed out after ${AUTH_TIMEOUT_MS / 1000}s`
            )
          ),
        AUTH_TIMEOUT_MS
      );
      timer.unref?.();
    });
    try {
      return await Promise.race([this.codePromise, timeout]);
    } finally {
      if (timer) clearTimeout(timer);
      this.expectedState = null;
    }
  }
}
