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
 * Typed request/response channel over the extension WebSocket: message ids and
 * responses, nothing about tabs. The pairing message is consumed here, so the
 * browser model never sees it.
 */

import type { WebSocket } from "ws";
import { noteSuppressedError } from "../../../utils/unknown-error.js";
import { isRecord } from "../../../utils/unknown-record.js";
import {
  PAIRED_METHOD,
  parseExtensionEvent,
  type ExtensionCommands,
  type ExtensionEvent
} from "./extension-protocol.js";

export interface ExtensionConnectionHandlers {
  onEvent(event: ExtensionEvent): void;
  /** The user paired this browser profile with Mokun; `token` lets later connects skip the question. */
  onPaired(token: string): void;
  onClose(reason: string): void;
}

export class ExtensionConnection {
  private readonly callbacks = new Map<
    number,
    { resolve: (value: unknown) => void; reject: (error: Error) => void; method: string }
  >();
  private lastId = 0;

  constructor(
    private readonly socket: WebSocket,
    private readonly handlers: ExtensionConnectionHandlers
  ) {
    socket.on("message", (data) => this.onMessage(data.toString()));
    socket.on("close", (code, reason) => {
      this.dispose();
      handlers.onClose(reason.toString() || `closed (${code})`);
    });
    socket.on("error", (error) => {
      noteSuppressedError("chrome-extension.socket", error, "best-effort");
      this.dispose();
    });
  }

  async send<M extends keyof ExtensionCommands>(
    method: M,
    params: ExtensionCommands[M]["params"]
  ): Promise<ExtensionCommands[M]["result"]> {
    if (this.socket.readyState !== this.socket.OPEN) {
      throw new Error(`The extension connection is not open (state ${this.socket.readyState}).`);
    }
    const id = ++this.lastId;
    const answer = new Promise<unknown>((resolve, reject) => {
      this.callbacks.set(id, { resolve, reject, method });
    });
    this.socket.send(JSON.stringify({ id, method, params }));
    return (await answer) as ExtensionCommands[M]["result"];
  }

  close(reason: string): void {
    if (this.socket.readyState === this.socket.OPEN) this.socket.close(1000, reason);
  }

  private onMessage(text: string): void {
    let message: unknown;
    try {
      message = JSON.parse(text);
    } catch (error) {
      noteSuppressedError("chrome-extension.malformed-json", error, "probe");
      this.socket.close();
      return;
    }
    if (!isRecord(message)) {
      this.socket.close();
      return;
    }
    try {
      this.handle(message);
    } catch (error) {
      noteSuppressedError("chrome-extension.handler", error, "best-effort");
      this.socket.close();
    }
  }

  private handle(message: Record<string, unknown>): void {
    if (typeof message.id !== "number" || message.id === 0) {
      this.handleEvent(message);
      return;
    }
    const callback = this.callbacks.get(message.id);
    if (!callback) return;
    this.callbacks.delete(message.id);
    if (typeof message.error === "string" && message.error) {
      callback.reject(new Error(`${callback.method}: ${message.error}`));
    } else callback.resolve(message.result);
  }

  private handleEvent(message: Record<string, unknown>): void {
    if (message.method === PAIRED_METHOD) {
      const token = isRecord(message.params) ? message.params.token : undefined;
      if (typeof token === "string" && token) this.handlers.onPaired(token);
      return;
    }
    const event = parseExtensionEvent(message);
    if (event) this.handlers.onEvent(event);
  }

  private dispose(): void {
    for (const callback of this.callbacks.values()) callback.reject(new Error("WebSocket closed"));
    this.callbacks.clear();
  }
}
