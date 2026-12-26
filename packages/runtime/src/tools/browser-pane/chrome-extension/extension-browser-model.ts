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
 * The browser as seen through the extension connection. Owns the mapping
 * between chrome tab ids and the CDP session ids exposed to Playwright, and is
 * the single place that translates between the chrome.* dialect spoken by the
 * extension and the CDP dialect spoken by Playwright, in both directions.
 *
 * Tabs reported via `chrome.tabs.onCreated` are recorded as "known" without
 * attaching. `Target.setAutoAttach` from Playwright attaches to every known
 * tab and emits `Target.attachedToTarget` for each; later tab creates,
 * debugger detaches and removes are translated into CDP events on the fly.
 *
 * A tab has one debugger session in Chrome, and the extension refuses
 * `Target.attachToTarget`. A second CDP session of a tab (what
 * `context.newCDPSession(page)` asks for, through a browser-level session that
 * only carries that request) is therefore an alias of the tab's session: its
 * commands run on the tab, and the tab's page-level events are delivered to it
 * as well.
 */

import type { WebSocket } from "ws";
import { noteSuppressedError } from "../../../utils/unknown-error.js";
import { asRecord } from "../../../utils/unknown-record.js";
import { ExtensionConnection } from "./extension-connection.js";
import type { DebuggerSession, ExtensionEvent } from "./extension-protocol.js";

export type CDPMessage = {
  id?: number;
  sessionId?: string;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: { code?: number; message: string };
};

export interface BrowserModelDelegate {
  sendToCDPClient(message: CDPMessage): void;
  onInitialized(): void;
  onPaired(token: string): void;
  onClose(reason: string): void;
}

type TargetInfo = { targetId?: string } & Record<string, unknown>;

type TabSession = {
  tabId: number;
  sessionId: string;
  targetInfo: TargetInfo | undefined;
  // Child CDP sessions (workers, oopifs, ...) of this tab, tracked via
  // Target.attachedToTarget / Target.detachedFromTarget events.
  childSessions: Set<string>;
  // Extra CDP sessions of the same tab, see the file header.
  aliases: Set<string>;
};

export class BrowserModel {
  private readonly extension: ExtensionConnection;
  // Tabs reported by the extension, whether or not the debugger is attached yet.
  private readonly knownTabIds = new Set<number>();
  // Subset of knownTabIds we've attached the debugger to and assigned a sessionId.
  private readonly tabSessions = new Map<number, TabSession>();
  private autoAttach = false;
  private nextSessionId = 1;
  private nextAliasId = 1;
  private nextBrowserSessionId = 1;

  constructor(
    socket: WebSocket,
    private readonly background: boolean,
    private readonly delegate: BrowserModelDelegate
  ) {
    this.extension = new ExtensionConnection(socket, {
      onEvent: (event) => this.onExtensionEvent(event),
      onPaired: (token) => delegate.onPaired(token),
      onClose: (reason) => delegate.onClose(reason)
    });
  }

  close(reason: string): void {
    this.extension.close(reason);
  }

  async handleCDPCommand(
    method: string,
    params: unknown,
    sessionId: string | undefined
  ): Promise<unknown> {
    const args = asRecord(params);
    switch (method) {
      case "Browser.getVersion":
        return {
          protocolVersion: "1.3",
          product: "Chrome/Extension-Bridge",
          userAgent: "CDP-Bridge-Server/1.0.0"
        };
      case "Browser.setDownloadBehavior":
        return {};
      case "Target.setAutoAttach":
        if (sessionId) break;
        await this.enableAutoAttach();
        return {};
      case "Target.createTarget":
        return await this.createTarget(stringField(args, "url"));
      case "Target.closeTarget":
        return await this.closeTarget(stringField(args, "targetId"));
      case "Target.attachToBrowserTarget":
        return { sessionId: `pw-browser-${this.nextBrowserSessionId++}` };
      case "Target.attachToTarget":
        return this.attachAlias(stringField(args, "targetId"));
      case "Target.detachFromTarget": {
        const alias = stringField(args, "sessionId");
        if (alias && this.dropAlias(alias)) return {};
        break;
      }
      case "Target.getTargetInfo": {
        const tab = sessionId ? this.tabOfSession(sessionId) : undefined;
        return tab ? { targetInfo: tab.targetInfo } : undefined;
      }
      case "Page.bringToFront":
      case "Target.activateTarget":
        if (this.background) return {};
        break;
    }
    return await this.extension.send("chrome.debugger.sendCommand", [
      this.debuggerTarget(method, sessionId),
      method,
      args
    ]);
  }

  // Turn auto-attach on and attach to every tab we already know about.
  private async enableAutoAttach(): Promise<void> {
    this.autoAttach = true;
    const tabIds = [...this.knownTabIds];
    await Promise.all(
      tabIds.map((tabId) =>
        this.attachTab(tabId).catch((error: unknown) =>
          noteSuppressedError("extension-browser-model.auto-attach", error, "best-effort")
        )
      )
    );
  }

  private async createTarget(url: string | undefined): Promise<{ targetId: string | undefined }> {
    const tab = await this.extension.send("chrome.tabs.create", [
      { ...(url ? { url } : {}), active: !this.background }
    ]);
    if (tab?.id === undefined) throw new Error("Failed to create tab");
    this.knownTabIds.add(tab.id);
    const tabSession = await this.attachTab(tab.id);
    return { targetId: tabSession.targetInfo?.targetId };
  }

  private async closeTarget(targetId: string | undefined): Promise<{ success: boolean }> {
    const tabSession = targetId
      ? this.findTabSession((s) => s.targetInfo?.targetId === targetId)
      : undefined;
    if (!tabSession) return { success: false };
    await this.extension.send("chrome.tabs.remove", [tabSession.tabId]);
    return { success: true };
  }

  private attachAlias(targetId: string | undefined): { sessionId: string } {
    const tab = targetId
      ? this.findTabSession((s) => s.targetInfo?.targetId === targetId)
      : undefined;
    if (!tab) {
      throw new Error("A second DevTools session works for a tab itself, not for its frames.");
    }
    const sessionId = `pw-alias-${this.nextAliasId++}`;
    tab.aliases.add(sessionId);
    return { sessionId };
  }

  private dropAlias(sessionId: string): boolean {
    for (const tab of this.tabSessions.values()) {
      if (tab.aliases.delete(sessionId)) return true;
    }
    return false;
  }

  // Resolves the chrome.debugger target for a CDP command from Playwright:
  // 1. No sessionId: browser-level command (Storage.*, Browser.*, ...). chrome.debugger.sendCommand
  //    requires a target, so route through any attached tab; the result does not depend on the tab.
  // 2. sessionId is a relay-level tab session (pw-tab-N) or an alias of it: strip it and route by tabId.
  // 3. sessionId is a child CDP session (worker, oopif) → route to its owning tab,
  //    keep the sessionId so the extension forwards it to chrome.debugger.
  private debuggerTarget(method: string, sessionId: string | undefined): DebuggerSession {
    if (!sessionId) {
      const tabSession = this.tabSessions.values().next().value;
      if (!tabSession) {
        throw new Error(`No attached tab to forward browser-level command: ${method}`);
      }
      return { tabId: tabSession.tabId };
    }
    const tabSession = this.tabOfSession(sessionId);
    if (tabSession) return { tabId: tabSession.tabId };
    const parentSession = this.findTabSession((s) => s.childSessions.has(sessionId));
    if (parentSession) return { tabId: parentSession.tabId, sessionId };
    throw new Error(`No tab found for sessionId: ${sessionId}`);
  }

  private onExtensionEvent(event: ExtensionEvent): void {
    switch (event.method) {
      case "chrome.tabs.onCreated": {
        const [tab] = event.params;
        if (tab.id === undefined) break;
        this.knownTabIds.add(tab.id);
        if (this.autoAttach) {
          void this.attachTab(tab.id).catch((error: unknown) =>
            noteSuppressedError("extension-browser-model.attach-created", error, "best-effort")
          );
        }
        break;
      }
      case "chrome.tabs.onRemoved": {
        const [tabId] = event.params;
        this.knownTabIds.delete(tabId);
        this.detachTab(tabId);
        break;
      }
      case "chrome.debugger.onEvent": {
        const [source, method, params] = event.params;
        this.onDebuggerEvent(source, method, params);
        break;
      }
      case "chrome.debugger.onDetach": {
        const [source] = event.params;
        if (source.tabId !== undefined) {
          this.knownTabIds.delete(source.tabId);
          this.detachTab(source.tabId);
        }
        break;
      }
      case "extension.initialized":
        this.delegate.onInitialized();
        break;
    }
  }

  private onDebuggerEvent(
    source: DebuggerSession,
    method: string,
    params: Record<string, unknown> | undefined
  ): void {
    if (source.tabId === undefined) return;
    const tabSession = this.tabSessions.get(source.tabId);
    if (!tabSession) return;
    // Track child CDP sessions so we can route subsequent commands for
    // them to the correct tab. Target.attachedToTarget introduces a new
    // sessionId belonging to the same tab; Target.detachedFromTarget
    // releases it.
    const childSessionId = typeof params?.sessionId === "string" ? params.sessionId : undefined;
    if (method === "Target.attachedToTarget" && childSessionId) {
      tabSession.childSessions.add(childSessionId);
    } else if (method === "Target.detachedFromTarget" && childSessionId) {
      tabSession.childSessions.delete(childSessionId);
    }
    // Top-level CDP events for the tab use the tab's relay sessionId.
    // Child CDP sessions (workers, oopifs) keep their own sessionId.
    const sessionId = source.sessionId || tabSession.sessionId;
    this.delegate.sendToCDPClient({ sessionId, method, params });
    if (source.sessionId) return;
    for (const alias of tabSession.aliases) {
      this.delegate.sendToCDPClient({ sessionId: alias, method, params });
    }
  }

  private async attachTab(tabId: number): Promise<TabSession> {
    const existing = this.tabSessions.get(tabId);
    if (existing) return existing;
    await this.extension.send("chrome.debugger.attach", [{ tabId }, "1.3"]);
    const result = asRecord(
      await this.extension.send("chrome.debugger.sendCommand", [{ tabId }, "Target.getTargetInfo"])
    );
    const targetInfo = asRecord(result?.targetInfo) as TargetInfo | undefined;
    const sessionId = `pw-tab-${this.nextSessionId++}`;
    const tabSession: TabSession = {
      tabId,
      sessionId,
      targetInfo,
      childSessions: new Set(),
      aliases: new Set()
    };
    this.tabSessions.set(tabId, tabSession);
    this.delegate.sendToCDPClient({
      method: "Target.attachedToTarget",
      params: {
        sessionId,
        targetInfo: { ...targetInfo, attached: true },
        waitingForDebugger: false
      }
    });
    return tabSession;
  }

  private detachTab(tabId: number): void {
    const tabSession = this.tabSessions.get(tabId);
    if (!tabSession) return;
    this.tabSessions.delete(tabId);
    for (const sessionId of [tabSession.sessionId, ...tabSession.aliases]) {
      this.delegate.sendToCDPClient({
        method: "Target.detachedFromTarget",
        params: { sessionId, targetId: tabSession.targetInfo?.targetId }
      });
    }
  }

  private tabOfSession(sessionId: string): TabSession | undefined {
    return this.findTabSession((s) => s.sessionId === sessionId || s.aliases.has(sessionId));
  }

  private findTabSession(predicate: (session: TabSession) => boolean): TabSession | undefined {
    for (const session of this.tabSessions.values()) {
      if (predicate(session)) return session;
    }
    return undefined;
  }
}

function stringField(record: Record<string, unknown> | undefined, key: string): string | undefined {
  const value = record?.[key];
  return typeof value === "string" ? value : undefined;
}
