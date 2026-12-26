/**
 * The pane diagnostics collector against real Chromium: the CDP event names
 * (`Runtime.consoleAPICalled`, `Runtime.exceptionThrown`, `Network.*`) and the
 * `evaluate` round-trip are only trustworthy if a live browser emits them.
 */

import { afterEach, describe, expect, it } from "vitest";

import type { Browser } from "playwright";
import { loadPlaywrightModule } from "../browser-verify/playwright.js";
import { BrowserPaneDiagnostics } from "./browser-pane-diagnostics.js";
import { evaluateInPage } from "./browser-pane-evaluate.js";

let browser: Browser | null = null;

afterEach(async () => {
  await browser?.close();
  browser = null;
});

describe.skipIf(process.env.MOKUN_SKIP_BROWSER_TESTS === "1")("pane diagnostics (Chromium)", () => {
  it("collects console, exceptions, a failed request and evaluates in the page", async () => {
    const playwright = await loadPlaywrightModule();
    if (!playwright) return;
    browser = await playwright.chromium.launch({ headless: true });
    const context = await browser.newContext();
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    const diagnostics = new BrowserPaneDiagnostics();
    await diagnostics.attach(cdp);

    // Nothing listens on this port: a request that fails at the socket.
    await page.goto(
      "data:text/html,<script>console.log('hello', 42); console.error('boom');" +
        "setTimeout(function(){throw new Error('kaboom')}, 0)</script>"
    );
    await page.waitForTimeout(300);

    const logs = diagnostics.console();
    expect(
      logs.some((e) => e.kind === "console" && e.level === "log" && e.text.includes("hello"))
    ).toBe(true);
    expect(logs.some((e) => e.level === "error" && e.text.includes("boom"))).toBe(true);
    expect(logs.some((e) => e.kind === "exception" && e.text.includes("kaboom"))).toBe(true);

    expect(await evaluateInPage(cdp, "1 + 2")).toEqual({ ok: true, value: 3 });
    expect(await evaluateInPage(cdp, "const fs = 1; fs + 1")).toEqual({ ok: true, value: 2 });
    expect(await evaluateInPage(cdp, "const fs = 5; fs * 2")).toEqual({ ok: true, value: 10 });
    expect(await evaluateInPage(cdp, "(async () => ({ n: await Promise.resolve(8) }))()")).toEqual({
      ok: true,
      value: { n: 8 }
    });
    expect(await evaluateInPage(cdp, "({ a: [1, 2] })")).toEqual({
      ok: true,
      value: { a: [1, 2] }
    });
    expect(await evaluateInPage(cdp, "Promise.reject(new Error('no'))")).toMatchObject({
      ok: false
    });
    expect(await evaluateInPage(cdp, "await Promise.resolve(7)")).toEqual({ ok: true, value: 7 });
    expect(await evaluateInPage(cdp, "const el = document.body; if (el) { el.tagName }")).toEqual({
      ok: true,
      value: "BODY"
    });

    await page.goto("http://127.0.0.1:9/").catch(() => undefined);
    await page.waitForTimeout(300);
    expect(diagnostics.networkLog().some((e) => e.failed !== undefined)).toBe(true);
    diagnostics.detach();
  }, 30_000);

  it("answers a failure for a promise that never settles instead of hanging", async () => {
    const playwright = await loadPlaywrightModule();
    if (!playwright) return;
    browser = await playwright.chromium.launch({ headless: true });
    const page = await (await browser.newContext()).newPage();
    const cdp = await page.context().newCDPSession(page);

    const started = Date.now();
    const hung = await evaluateInPage(cdp, "new Promise(() => undefined)", { deadlineMs: 400 });
    expect(hung.ok).toBe(false);
    expect(hung.error).toContain("did not finish");
    const hungObject = await evaluateInPage(
      cdp,
      "(async () => { await new Promise(() => undefined); return {}; })()",
      {
        deadlineMs: 400
      }
    );
    expect(hungObject.ok).toBe(false);
    expect(Date.now() - started).toBeLessThan(10_000);
    // The page still answers afterwards.
    expect(await evaluateInPage(cdp, "2 + 2")).toEqual({ ok: true, value: 4 });
  }, 30_000);
});
