import { vi } from "vitest";
import type { CDPSession } from "playwright";

import { BrowserPaneDiagnostics } from "./browser-pane-diagnostics.js";
import type { BrowserPanePageSession } from "./browser-pane-page-session.js";

/** A CDP session the tests feed events by hand. */
export function fakeCdp(): { session: CDPSession; emit(method: string, payload: unknown): void } {
  const listeners = new Map<string, Set<(payload: unknown) => void>>();
  // The fake implements the three members the diagnostics use; the Playwright type is overloaded and event-keyed.
  const session = {
    on: (method: string, handler: (payload: unknown) => void): void => {
      listeners.set(method, (listeners.get(method) ?? new Set()).add(handler));
    },
    off: (method: string, handler: (payload: unknown) => void): void => {
      listeners.get(method)?.delete(handler);
    },
    send: vi.fn(() => Promise.resolve({}))
  } as unknown as CDPSession;
  return {
    session,
    emit: (method, payload) => {
      for (const handler of [...(listeners.get(method) ?? [])]) handler(payload);
    }
  };
}

export async function collector(onChange?: () => void): Promise<{
  logs: BrowserPaneDiagnostics;
  consoleCall(type: string, text: string): void;
  request(id: string, url: string, status?: number): void;
}> {
  const cdp = fakeCdp();
  const logs = new BrowserPaneDiagnostics(onChange);
  await logs.attach(cdp.session);
  return {
    logs,
    consoleCall: (type, text) =>
      cdp.emit("Runtime.consoleAPICalled", { type, args: [{ type: "string", value: text }] }),
    request: (id, url, status) => {
      cdp.emit("Network.requestWillBeSent", {
        requestId: id,
        request: { url, method: "GET" },
        type: "XHR",
        timestamp: 1
      });
      if (status !== undefined) {
        cdp.emit("Network.responseReceived", { requestId: id, response: { status } });
      }
    }
  };
}

/** A page session with one active tab, `tab-1`, holding `logs`. */
export function sessionWith(
  logs: BrowserPaneDiagnostics,
  page: { url: string; title: string }
): BrowserPanePageSession {
  return {
    logsOf: (id?: string) =>
      id === undefined || id === "tab-1" ? { tabId: "tab-1", logs } : undefined,
    tabs: () => [{ id: "tab-1", title: page.title, url: page.url, active: true }]
  } as BrowserPanePageSession;
}
