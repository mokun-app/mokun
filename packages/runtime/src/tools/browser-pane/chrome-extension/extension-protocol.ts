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

// Wire protocol between the relay (extension-relay.ts) and the Mokun extension
// (apps/browser-extension). It is Playwright's extension protocol, version 2, unchanged:
// the browser model sends the commands and handles the events, and the extension runs
// a command only for a tab that the client owns. The one Mokun addition is the pairing
// message, which the connection consumes before the browser model sees any event.

/** Sent to the extension, which rejects a client that asks for a version it does not support. */
export const VERSION = 2;

/** The close reason of the extension when the user pressed Disconnect on its Connections page. */
export const USER_DISCONNECTED = "User disconnected";

/** The query parameters of the connect page URL, which the extension reads (`contracts/browser-extension.json`). */
export const CONNECT_PARAMS = {
  relayUrl: "mcpRelayUrl",
  client: "client",
  protocolVersion: "protocolVersion",
  tabGroup: "tabGroup",
  tabGroupTitle: "tabGroupTitle",
  tabGroupColor: "tabGroupColor",
  background: "background",
  tokenProof: "tokenProof"
} as const;

import { isRecord } from "../../../utils/unknown-record.js";

// Structural mirrors of the chrome.* shapes used over the wire.
export type Debuggee = { tabId?: number; extensionId?: string; targetId?: string };
export type DebuggerSession = Debuggee & { sessionId?: string };
export type TabCreateProperties = {
  active?: boolean;
  index?: number;
  openerTabId?: number;
  pinned?: boolean;
  url?: string | undefined;
  windowId?: number;
};
export type Tab = {
  id?: number;
  index: number;
  windowId: number;
  openerTabId?: number;
  url?: string;
  title?: string;
  active: boolean;
  pinned: boolean;
};
export type TabRemoveInfo = { windowId: number; isWindowClosing: boolean };

// Command params mirror chrome.* positional arguments, so the extension can spread them
// straight into chrome.<api>.<method>(...).
export type ExtensionCommands = {
  "chrome.debugger.attach": {
    params: [target: Debuggee, requiredVersion: string];
    result: void;
  };
  "chrome.debugger.detach": {
    params: [target: Debuggee];
    result: void;
  };
  "chrome.debugger.sendCommand": {
    params: [target: DebuggerSession, method: string, commandParams?: object | undefined];
    result: unknown;
  };
  "chrome.tabs.create": {
    params: [createProperties: TabCreateProperties];
    result: Tab;
  };
  "chrome.tabs.remove": {
    params: [tabIds: number | number[]];
    result: void;
  };
};

// Events mirror chrome.<api>.<event>.addListener callback signatures.
export type ExtensionEvents = {
  "chrome.debugger.onEvent": {
    params: [source: DebuggerSession, method: string, eventParams?: Record<string, unknown>];
  };
  "chrome.debugger.onDetach": {
    params: [source: Debuggee, reason: string];
  };
  "chrome.tabs.onCreated": {
    params: [tab: Tab];
  };
  "chrome.tabs.onRemoved": {
    params: [tabId: number, removeInfo: TabRemoveInfo];
  };
  // Ends the initial tab handshake, see extension-relay.ts.
  "extension.initialized": {
    params: [];
  };
};

export type ExtensionEvent = {
  [M in keyof ExtensionEvents]: { method: M; params: ExtensionEvents[M]["params"] };
}[keyof ExtensionEvents];

const optionalNumber = (value: unknown): number | undefined =>
  typeof value === "number" ? value : undefined;
const optionalString = (value: unknown): string | undefined =>
  typeof value === "string" ? value : undefined;

function debuggerSession(value: unknown): DebuggerSession | null {
  if (!isRecord(value)) return null;
  const [tabId, sessionId] = [optionalNumber(value.tabId), optionalString(value.sessionId)];
  const [extensionId, targetId] = [
    optionalString(value.extensionId),
    optionalString(value.targetId)
  ];
  return {
    ...(tabId === undefined ? {} : { tabId }),
    ...(sessionId === undefined ? {} : { sessionId }),
    ...(extensionId === undefined ? {} : { extensionId }),
    ...(targetId === undefined ? {} : { targetId })
  };
}

function tabOf(value: unknown): Tab | null {
  if (!isRecord(value)) return null;
  const { index, windowId, active, pinned } = value;
  if (typeof index !== "number" || typeof windowId !== "number") return null;
  if (typeof active !== "boolean" || typeof pinned !== "boolean") return null;
  const [id, openerTabId] = [optionalNumber(value.id), optionalNumber(value.openerTabId)];
  const [url, title] = [optionalString(value.url), optionalString(value.title)];
  return {
    index,
    windowId,
    active,
    pinned,
    ...(id === undefined ? {} : { id }),
    ...(openerTabId === undefined ? {} : { openerTabId }),
    ...(url === undefined ? {} : { url }),
    ...(title === undefined ? {} : { title })
  };
}

function removeInfoOf(value: unknown): TabRemoveInfo | null {
  if (!isRecord(value)) return null;
  const { windowId, isWindowClosing } = value;
  return typeof windowId === "number" && typeof isWindowClosing === "boolean"
    ? { windowId, isWindowClosing }
    : null;
}

/** An event frame from the extension as the typed event it claims to be; null for an unknown method or params of the wrong shape (the extension is a separate program, so its frames are data). */
export function parseExtensionEvent(message: Record<string, unknown>): ExtensionEvent | null {
  const params: unknown[] = Array.isArray(message.params) ? message.params : [];
  switch (message.method) {
    case "chrome.debugger.onEvent": {
      const source = debuggerSession(params[0]);
      const method = params[1];
      if (!source || typeof method !== "string") return null;
      const eventParams = params[2];
      return {
        method: "chrome.debugger.onEvent",
        params: isRecord(eventParams) ? [source, method, eventParams] : [source, method]
      };
    }
    case "chrome.debugger.onDetach": {
      const source = debuggerSession(params[0]);
      const reason = params[1];
      return source && typeof reason === "string"
        ? { method: "chrome.debugger.onDetach", params: [source, reason] }
        : null;
    }
    case "chrome.tabs.onCreated": {
      const tab = tabOf(params[0]);
      return tab ? { method: "chrome.tabs.onCreated", params: [tab] } : null;
    }
    case "chrome.tabs.onRemoved": {
      const [tabId, info] = [params[0], removeInfoOf(params[1])];
      return typeof tabId === "number" && info
        ? { method: "chrome.tabs.onRemoved", params: [tabId, info] }
        : null;
    }
    case "extension.initialized":
      return { method: "extension.initialized", params: [] };
    default:
      return null;
  }
}

/** Mokun's addition: the user ticked "connect without asking", and the extension hands over its token. */
export const PAIRED_METHOD = "mokun.paired";
