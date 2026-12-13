import { describe, expect, it, vi } from "vitest";
import type { CDPSession } from "playwright";

import {
  BROWSER_PANE_CONSOLE_CAP,
  BROWSER_PANE_ENTRY_TEXT_MAX,
  BROWSER_PANE_NETWORK_CAP,
  BROWSER_PANE_URL_MAX,
  BrowserPaneDiagnostics,
  evaluateInPage,
  redactBrowserPaneUrl,
  remoteObjectText
} from "./browser-pane-diagnostics.js";

interface FakeCdp {
  session: CDPSession;
  send: ReturnType<typeof vi.fn>;
  emit(method: string, payload: unknown): void;
}

function fakeCdp(): FakeCdp {
  const listeners = new Map<string, Set<(payload: unknown) => void>>();
  const send = vi.fn(async () => ({}));
  const session = {
    on: (method: string, handler: (payload: unknown) => void): void => {
      const set = listeners.get(method) ?? new Set();
      set.add(handler);
      listeners.set(method, set);
    },
    off: (method: string, handler: (payload: unknown) => void): void => {
      listeners.get(method)?.delete(handler);
    },
    send
  } as unknown as CDPSession;
  return {
    session,
    send,
    emit: (method, payload) => {
      for (const handler of [...(listeners.get(method) ?? [])]) handler(payload);
    }
  };
}

describe("redactBrowserPaneUrl", () => {
  it("redacts token-bearing query values and leaves the rest", () => {
    expect(
      redactBrowserPaneUrl("https://api.example.test/cb?code=abc123&state=x&q=hi&token=zzz")
    ).toBe("https://api.example.test/cb?code=redacted&state=x&q=hi&token=redacted");
  });

  it("redacts an implicit-flow fragment token and returns non-URL text unchanged", () => {
    expect(redactBrowserPaneUrl("https://app.example.test/#access_token=abc&x=1")).toBe(
      "https://app.example.test/#redacted"
    );
    expect(redactBrowserPaneUrl("not a url")).toBe("not a url");
  });
});

describe("remoteObjectText", () => {
  it("renders primitives, objects and CDP fallbacks", () => {
    expect(remoteObjectText({ type: "string", value: "hello" })).toBe("hello");
    expect(remoteObjectText({ type: "number", value: 42 })).toBe("42");
    expect(remoteObjectText({ type: "object", value: { a: 1 } })).toBe('{"a":1}');
    expect(remoteObjectText({ type: "object", subtype: "null", value: null })).toBe("null");
    expect(remoteObjectText({ type: "number", unserializableValue: "-0" })).toBe("-0");
    expect(remoteObjectText({ type: "function", description: "function f() {}" })).toBe(
      "function f() {}"
    );
    expect(remoteObjectText({ type: "object" })).toBe("<object>");
  });
});

describe("BrowserPaneDiagnostics", () => {
  it("collects console, exception and log entries with source location", async () => {
    const cdp = fakeCdp();
    const diagnostics = new BrowserPaneDiagnostics();
    await diagnostics.attach(cdp.session);
    expect(cdp.send).toHaveBeenCalledWith("Runtime.enable");
    expect(cdp.send).toHaveBeenCalledWith("Log.enable");
    expect(cdp.send).toHaveBeenCalledWith("Network.enable");

    cdp.emit("Runtime.consoleAPICalled", {
      type: "error",
      args: [
        { type: "string", value: "boom" },
        { type: "number", value: 7 }
      ],
      stackTrace: { callFrames: [{ url: "https://app.test/main.js", lineNumber: 12 }] }
    });
    cdp.emit("Runtime.exceptionThrown", {
      exceptionDetails: {
        text: "Uncaught",
        url: "https://app.test/main.js",
        lineNumber: 3,
        exception: { description: "TypeError: x is undefined" }
      }
    });
    cdp.emit("Log.entryAdded", {
      entry: { level: "warning", text: "gpu stall", url: "https://app.test/", lineNumber: 1 }
    });
    cdp.emit("Log.entryAdded", { entry: { level: "info", text: "" } });

    const entries = diagnostics.console();
    expect(entries).toHaveLength(3);
    expect(entries[0]).toMatchObject({
      kind: "console",
      level: "error",
      text: "boom 7",
      url: "https://app.test/main.js",
      line: 12
    });
    expect(entries[1]).toMatchObject({ kind: "exception", level: "error", line: 4 });
    expect(entries[1]?.text).toBe("TypeError: x is undefined");
    expect(entries[2]).toMatchObject({ kind: "log", level: "warning", text: "gpu stall" });
    expect(entries[0]?.at).toBeGreaterThan(0);
  });

  it("pairs network requests with responses, durations and failures", async () => {
    const cdp = fakeCdp();
    const diagnostics = new BrowserPaneDiagnostics();
    await diagnostics.attach(cdp.session);

    cdp.emit("Network.requestWillBeSent", {
      requestId: "r1",
      type: "Fetch",
      timestamp: 10,
      request: { method: "POST", url: "https://api.test/login?token=abc" }
    });
    cdp.emit("Network.responseReceived", {
      requestId: "r1",
      response: { status: 200, mimeType: "application/json" }
    });
    cdp.emit("Network.loadingFinished", { requestId: "r1", timestamp: 10.25 });

    cdp.emit("Network.requestWillBeSent", {
      requestId: "r2",
      type: "Document",
      timestamp: 11,
      request: { method: "GET", url: "https://api.test/gone" }
    });
    cdp.emit("Network.responseReceived", { requestId: "r2", response: { status: 404 } });
    cdp.emit("Network.loadingFailed", { requestId: "r2", errorText: "net::ERR_BLOCKED" });

    const entries = diagnostics.networkLog();
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({
      method: "POST",
      url: "https://api.test/login?token=redacted",
      status: 200,
      ok: true,
      mimeType: "application/json",
      durationMs: 250
    });
    expect(entries[1]).toMatchObject({
      method: "GET",
      status: 404,
      ok: false,
      failed: "net::ERR_BLOCKED"
    });
  });

  it("lets a redirect hop replace the earlier request under the same id", async () => {
    const cdp = fakeCdp();
    const diagnostics = new BrowserPaneDiagnostics();
    await diagnostics.attach(cdp.session);
    cdp.emit("Network.requestWillBeSent", {
      requestId: "r1",
      request: { method: "GET", url: "http://a.test/" }
    });
    cdp.emit("Network.requestWillBeSent", {
      requestId: "r1",
      request: { method: "GET", url: "https://b.test/" }
    });
    expect(diagnostics.networkLog()).toHaveLength(1);
    expect(diagnostics.networkLog()[0]?.url).toBe("https://b.test/");
  });

  it("keeps the console buffer bounded", async () => {
    const cdp = fakeCdp();
    const diagnostics = new BrowserPaneDiagnostics();
    await diagnostics.attach(cdp.session);
    for (let i = 0; i < BROWSER_PANE_CONSOLE_CAP + 20; i += 1) {
      cdp.emit("Runtime.consoleAPICalled", {
        type: "log",
        args: [{ type: "number", value: i }]
      });
    }
    const entries = diagnostics.console();
    expect(entries).toHaveLength(BROWSER_PANE_CONSOLE_CAP);
    expect(entries[0]?.text).toBe("20");
  });

  it("caps a pathological URL and a long console text at a character boundary", async () => {
    const cdp = fakeCdp();
    const diagnostics = new BrowserPaneDiagnostics();
    await diagnostics.attach(cdp.session);
    cdp.emit("Network.requestWillBeSent", {
      requestId: "d1",
      request: { url: `data:image/png;base64,${"A".repeat(50_000)}`, method: "GET" }
    });
    const [entry] = diagnostics.networkLog();
    expect(entry?.url.length).toBeLessThan(BROWSER_PANE_URL_MAX + 20);
    expect(entry?.url).toMatch(/\[truncated\]$/);

    cdp.emit("Runtime.consoleAPICalled", {
      type: "log",
      args: [{ type: "string", value: `a${"😀".repeat(BROWSER_PANE_ENTRY_TEXT_MAX)}` }]
    });
    const text = diagnostics.console()[0]?.text ?? "";
    expect(text).toMatch(/\[truncated\]$/);
    expect(text).not.toMatch(/[\ud800-\udbff](?![\udc00-\udfff])/);
  });

  it("drops listeners and buffers on detach, and rebinding starts clean", async () => {
    const cdp = fakeCdp();
    const diagnostics = new BrowserPaneDiagnostics();
    await diagnostics.attach(cdp.session);
    cdp.emit("Runtime.consoleAPICalled", { type: "log", args: [{ type: "string", value: "a" }] });
    expect(diagnostics.console()).toHaveLength(1);

    diagnostics.detach();
    cdp.emit("Runtime.consoleAPICalled", { type: "log", args: [{ type: "string", value: "b" }] });
    expect(diagnostics.console()).toHaveLength(0);

    await diagnostics.attach(cdp.session);
    expect(diagnostics.console()).toHaveLength(0);
    expect(diagnostics.networkLog()).toHaveLength(0);
  });

  it("bounds the network buffer", async () => {
    const cdp = fakeCdp();
    const diagnostics = new BrowserPaneDiagnostics();
    await diagnostics.attach(cdp.session);
    for (let i = 0; i < BROWSER_PANE_NETWORK_CAP + 10; i += 1) {
      cdp.emit("Network.requestWillBeSent", {
        requestId: `r${i}`,
        request: { method: "GET", url: `https://h.test/${i}` }
      });
    }
    expect(diagnostics.networkLog()).toHaveLength(BROWSER_PANE_NETWORK_CAP);
    expect(diagnostics.networkLog()[0]?.url).toBe("https://h.test/10");
  });
});

describe("evaluateInPage", () => {
  it("returns the value by value", async () => {
    const cdp = fakeCdp();
    cdp.send.mockResolvedValueOnce({ result: { type: "number", value: 3 } });
    expect(await evaluateInPage(cdp.session, "1+2")).toEqual({ ok: true, value: 3 });
    expect(cdp.send).toHaveBeenCalledWith(
      "Runtime.evaluate",
      expect.objectContaining({
        expression: "1+2",
        awaitPromise: true,
        replMode: true
      })
    );
  });

  it("reports a thrown expression as an error", async () => {
    const cdp = fakeCdp();
    cdp.send.mockResolvedValueOnce({
      exceptionDetails: { exception: { description: "ReferenceError: nope is not defined" } }
    });
    expect(await evaluateInPage(cdp.session, "nope")).toEqual({
      ok: false,
      error: "ReferenceError: nope is not defined"
    });
  });

  it("reports a rejected CDP call as an error", async () => {
    const cdp = fakeCdp();
    cdp.send.mockRejectedValueOnce(new Error("Target closed"));
    expect(await evaluateInPage(cdp.session, "1")).toEqual({ ok: false, error: "Target closed" });
  });
});
