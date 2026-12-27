/**
 * Copyright (c) Microsoft Corporation.
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 * http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 *
 * Modified by Mokun: ported from Playwright (packages/playwright-core/src/server/chromium).
 */

/**
 * WebSocket server that bridges Playwright and the Mokun extension.
 *
 *   Playwright (connectOverCDP)
 *        |  CDP with pw-tab-N session ids
 *        v  ws /cdp/<secret>
 *   ExtensionRelay (this file): CDP framing only. Accepts both sockets and
 *   waits for the handshake. It knows nothing about tabs or chrome.* APIs.
 *     BrowserModel (extension-browser-model.ts): the only translator between
 *     CDP and the extension protocol, in both directions.
 *        |  extension protocol (extension-protocol.ts)
 *        v  ws /extension/<secret>
 *   Mokun extension: runs a command only for a tab that its client owns.
 *
 * Handshake: the extension connects first, reports its initial tabs with
 * `chrome.tabs.onCreated`, then sends `extension.initialized`. Only then is
 * Playwright connected to the CDP endpoint, so `Target.setAutoAttach` is
 * answered from a populated BrowserModel.
 *
 * The server listens on 127.0.0.1 on a random port; both endpoints sit under
 * an unguessable path. The extension endpoint takes only a connection that
 * comes from a trusted extension page, the CDP endpoint only one without a
 * browser origin, and one of each at a time.
 */

import { createHmac, randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { Duplex } from "node:stream";
import { WebSocketServer, type WebSocket } from "ws";
import { noteSuppressedError, unknownErrorMessage } from "../../../utils/unknown-error.js";
import { asRecord } from "../../../utils/unknown-record.js";
import { BrowserModel, type CDPMessage } from "./extension-browser-model.js";
import { CONNECT_PARAMS, USER_DISCONNECTED, VERSION } from "./extension-protocol.js";

export interface ExtensionRelayOptions {
  clientName: string;
  /** Undefined for a client without a tab group. */
  tabGroup?: { title?: string; color?: string };
  /** Tabs of the client stay in the background. */
  background: boolean;
  /** Extension ids whose pages may open the extension endpoint. */
  trustedExtensionIds: readonly string[];
  /** The user paired the browser profile: the token lets later connects skip the question. */
  onPaired(token: string): void;
  /** The relay ended, for whatever reason; called once. */
  onStopped?(): void;
}

/** base64url (no padding) HMAC-SHA256, key = the token, message = the `mcpRelayUrl` value. */
export function tokenProof(token: string, relayUrl: string): string {
  return createHmac("sha256", token).update(relayUrl).digest("base64url");
}

/** Error text without the relay's secret paths, which must reach neither a tool result nor a log. */
export function redactRelaySecrets(text: string): string {
  return text.replace(/\/(cdp|extension)\/[0-9a-f-]{36}/gi, "/$1/<redacted>");
}

export class ExtensionRelay {
  private readonly http: Server;
  // One message per tick: an answer is forwarded a few promise steps after it
  // arrives, an event at once. Delivered in one tick, a later event overtakes an
  // earlier answer, and Playwright drops the page's execution context.
  private readonly sockets = new WebSocketServer({
    noServer: true,
    allowSynchronousEvents: false
  });
  private readonly cdpPath: string;
  private readonly extensionPath: string;
  private port = 0;
  private cdpConnection: WebSocket | null = null;
  private browser: BrowserModel | null = null;
  private stopped = false;
  private settleReady!: { resolve(): void; reject(error: Error): void };
  private isReady = false;
  private endedByUser = false;
  /** Settles once the extension connected and reported its initial tabs. */
  readonly ready: Promise<void>;

  constructor(private readonly options: ExtensionRelayOptions) {
    // Two secrets: the extension's one is in the connect URL (argv of the browser); Playwright's never is.
    this.cdpPath = `/cdp/${randomUUID()}`;
    this.extensionPath = `/extension/${randomUUID()}`;
    this.ready = new Promise<void>((resolve, reject) => {
      this.settleReady = { resolve, reject };
    });
    this.ready.catch((error: unknown) =>
      noteSuppressedError("extension-relay.relay-ready", error, "best-effort")
    );
    this.http = createServer((_request, response) => {
      response.statusCode = 404;
      response.end();
    });
    this.http.on("upgrade", (request, socket, head) => this.onUpgrade(request, socket, head));
  }

  async start(): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      this.http.once("error", reject);
      this.http.listen(0, "127.0.0.1", () => {
        this.http.off("error", reject);
        resolve();
      });
    });
    this.port = (this.http.address() as AddressInfo).port;
  }

  cdpEndpoint(): string {
    return `ws://127.0.0.1:${this.port}${this.cdpPath}`;
  }

  extensionEndpoint(): string {
    return `ws://127.0.0.1:${this.port}${this.extensionPath}`;
  }

  get isConnected(): boolean {
    return this.isReady && !this.stopped;
  }

  /** The user ended the connection in the extension. */
  get isEndedByUser(): boolean {
    return this.endedByUser;
  }

  get isStopped(): boolean {
    return this.stopped;
  }

  /**
   * The connect page of the extension `extensionId`, with the parameters the extension reads. The
   * pairing token never travels in the URL (it is in the browser's argv): `tokenProof` is its HMAC over
   * this relay's endpoint, useless for any other relay.
   */
  connectPageUrl(extensionId: string, token?: string): string {
    const { clientName, tabGroup, background } = this.options;
    const url = new URL(`chrome-extension://${extensionId}/connect.html`);
    url.searchParams.set(CONNECT_PARAMS.relayUrl, this.extensionEndpoint());
    url.searchParams.set(CONNECT_PARAMS.client, JSON.stringify({ name: clientName }));
    url.searchParams.set(CONNECT_PARAMS.protocolVersion, String(VERSION));
    if (!tabGroup) url.searchParams.set(CONNECT_PARAMS.tabGroup, "false");
    if (tabGroup?.title) url.searchParams.set(CONNECT_PARAMS.tabGroupTitle, tabGroup.title);
    if (tabGroup?.color) url.searchParams.set(CONNECT_PARAMS.tabGroupColor, tabGroup.color);
    if (background) url.searchParams.set(CONNECT_PARAMS.background, "true");
    if (token)
      url.searchParams.set(CONNECT_PARAMS.tokenProof, tokenProof(token, this.extensionEndpoint()));
    return url.toString();
  }

  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    this.closeCdpConnection("Server stopped");
    this.browser?.close("Server stopped");
    if (!this.isReady) this.settleReady.reject(new Error("Server stopped"));
    for (const client of this.sockets.clients) client.terminate();
    this.http.close();
    this.http.closeAllConnections();
    this.options.onStopped?.();
  }

  private onUpgrade(request: IncomingMessage, socket: Duplex, head: Buffer): void {
    const { pathname } = new URL(request.url ?? "/", "http://127.0.0.1");
    const isExtension = pathname === this.extensionPath;
    if (!this.admits(request, pathname, isExtension)) {
      socket.destroy();
      return;
    }
    this.sockets.handleUpgrade(request, socket, head, (ws) => {
      if (isExtension) this.handleExtensionConnection(ws);
      else this.handlePlaywrightConnection(ws);
    });
  }

  /** The right secret path, a loopback host (no DNS rebinding) and the right kind of caller. */
  private admits(request: IncomingMessage, pathname: string, isExtension: boolean): boolean {
    if (!isExtension && pathname !== this.cdpPath) return false;
    if (request.headers.host !== `127.0.0.1:${this.port}`) return false;
    const { origin } = request.headers;
    if (!isExtension) return origin === undefined;
    return (
      typeof origin === "string" &&
      this.options.trustedExtensionIds.some((id) => origin === `chrome-extension://${id}`)
    );
  }

  private handleExtensionConnection(ws: WebSocket): void {
    if (this.browser) {
      ws.close(1000, "Another extension connection already established");
      return;
    }
    this.browser = new BrowserModel(ws, this.options.background, {
      sendToCDPClient: (message) => this.sendToCDPClient(message),
      onInitialized: () => {
        this.isReady = true;
        this.settleReady.resolve();
      },
      onPaired: (token) => this.options.onPaired(token),
      onClose: (reason) => {
        this.endedByUser = !this.stopped && reason === USER_DISCONNECTED;
        if (!this.isReady) {
          this.settleReady.reject(
            new Error(`Extension disconnected before initialization: ${reason}`)
          );
        }
        this.closeCdpConnection(`Extension disconnected: ${reason}`);
        this.stop();
      }
    });
  }

  private handlePlaywrightConnection(ws: WebSocket): void {
    if (!this.browser || this.cdpConnection) {
      ws.close(
        1000,
        this.browser ? "Another CDP client already connected" : "Extension not connected"
      );
      return;
    }
    this.cdpConnection = ws;
    ws.on("message", (data) => void this.handlePlaywrightMessage(data.toString()));
    ws.on("close", () => {
      // Playwright left: the extension lets its tabs go and the relay is spent.
      this.stop();
    });
    ws.on("error", (error) =>
      noteSuppressedError("extension-relay.cdp-socket", error, "best-effort")
    );
  }

  private closeCdpConnection(reason: string): void {
    if (this.cdpConnection && this.cdpConnection.readyState === this.cdpConnection.OPEN) {
      this.cdpConnection.close(1000, reason);
    }
  }

  private async handlePlaywrightMessage(text: string): Promise<void> {
    let message: Record<string, unknown> | undefined;
    try {
      message = asRecord(JSON.parse(text));
    } catch (error) {
      noteSuppressedError("extension-relay.cdp-json", error, "probe");
    }
    if (!message || typeof message.id !== "number" || typeof message.method !== "string") return;
    const id = message.id;
    const sessionId = typeof message.sessionId === "string" ? message.sessionId : undefined;
    try {
      if (!this.browser) throw new Error("Extension not connected");
      const result = await this.browser.handleCDPCommand(message.method, message.params, sessionId);
      this.sendToCDPClient({ id, ...(sessionId ? { sessionId } : {}), result });
    } catch (error) {
      this.sendToCDPClient({
        id,
        ...(sessionId ? { sessionId } : {}),
        error: { message: redactRelaySecrets(unknownErrorMessage(error)) }
      });
    }
  }

  private sendToCDPClient(message: CDPMessage): void {
    if (this.cdpConnection && this.cdpConnection.readyState === this.cdpConnection.OPEN) {
      this.cdpConnection.send(JSON.stringify(message));
    }
  }
}
