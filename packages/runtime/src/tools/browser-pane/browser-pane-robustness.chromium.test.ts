/**
 * What keeps the agent's browser calls from hanging or going blind against real
 * Chromium: dialogs during reads, a stopped turn, a crashed tab or browser,
 * popups opening together, per-tab logs, frames and shadow roots in the page
 * text, typing, and the tabs / page errors an action reports. The pages are
 * invented.
 */

import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";

import { loadPlaywrightModule } from "../browser-verify/playwright.js";
import { runWithToolCallSignal } from "../../utils/tool-call-context.js";
import { BrowserPaneHost } from "./browser-pane-host.js";
import type { BrowserPanePageSession } from "./browser-pane-page-session.js";
import { BrowserPaneScreencast } from "./browser-pane-screencast.js";

vi.mock("./browser-pane-ad-block.js", () => ({ enableBrowserPaneAdBlock: async () => undefined }));

const PAGES: Record<string, string> = {
  "/": "<title>Home</title><p>home page</p>",
  "/dialog":
    "<title>Dialog</title><button onclick=\"alert('hold')\">Open</button><p>dialog page</p>",
  "/late-dialog":
    "<title>Late</title><p>late dialog page</p><script>setTimeout(() => alert('late'), 150)</script>",
  // Popups stay on about:blank: the pane's network guard refuses a popup's navigation to loopback.
  "/popups":
    "<title>Popups</title><button onclick=\"for (const n of ['A','B']) { const w = window.open('about:blank'); w.document.write('<title>' + n + '</title><p>' + n + '</p>'); w.document.close() }\">Both</button>",
  "/one-popup":
    "<title>One</title><script>console.log('from-opener')</script><button onclick=\"const w = window.open('about:blank'); w.document.write('<title>B</title><script>console.log(\\'from-popup-load\\')</scr' + 'ipt>'); w.document.close()\">Open B</button>",
  "/closer":
    "<title>Closer</title><button onclick=\"const w = window.open('about:blank'); w.document.write('<button onclick=window.close()>Shut</button>'); w.document.close()\">Open popup</button>",
  "/throws":
    "<title>Throws</title><button onclick=\"setTimeout(() => { throw new Error('kaboom in handler') }, 0)\">Boom</button>",
  "/form":
    "<title>Form</title><input id='ro' readonly aria-label='Locked' value='keep'><input id='free' aria-label='Free'><textarea id='area' aria-label='Notes'></textarea>",
  "/shadow":
    "<title>Shadow</title><p>light text</p><div id='h'></div><script>const r=document.getElementById('h').attachShadow({mode:'open'});r.innerHTML='<p>shadow words</p>'</script>" +
    "<iframe name='inner' src='/frame' width='300' height='80'></iframe>" +
    "<iframe src='/frame-hidden' style='display:none'></iframe>" +
    "<iframe src='/frame-pixel' width='1' height='1'></iframe>",
  "/cross":
    "<title>Cross</title><p>near text</p><script>document.write('<iframe name=\"far\" src=\"http://localhost:' + location.port + '/frame-cross\" width=300 height=80></iframe>')</script>",
  "/frame-cross": "<p>text from another origin</p>",
  "/frame": "<p>inside the frame</p>",
  "/frame-hidden": "<p>hidden frame text</p>",
  "/frame-pixel": "<p>pixel frame text</p>",
  "/late-frame":
    "<title>LateFrame</title><script>setTimeout(() => { const f = document.createElement('iframe'); f.src = '/frame'; document.body.append(f) }, 400)</script>"
};

let host: BrowserPaneHost | null = null;
let server: Server | null = null;

afterEach(async () => {
  vi.restoreAllMocks();
  await host?.dispose();
  host = null;
  await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
  server = null;
});

async function open(path = "/"): Promise<string> {
  server = createServer((req, res) => {
    res.writeHead(200, { "content-type": "text/html" });
    res.end(PAGES[req.url?.split("?")[0] ?? "/"] ?? "<p>missing</p>");
  });
  await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  host = new BrowserPaneHost();
  expect((await host.navigate(`${base}${path}`, "agent")).ok).toBe(true);
  return base;
}

function sessionOf(): BrowserPanePageSession {
  const { life } = host as unknown as { life: { live(): BrowserPanePageSession | null } };
  return life.live()!;
}

function promptId(): string {
  const prompt = host!.state()?.prompt;
  if (!prompt) throw new Error("no prompt");
  return prompt.id;
}

describe.skipIf(process.env.MOKUN_SKIP_BROWSER_TESTS === "1")("pane robustness (Chromium)", () => {
  it("reads stop at a dialog that is open, and at one that opens during the read", async () => {
    if (!(await loadPlaywrightModule())) return;
    const base = await open("/dialog");
    const clicked = await host!.agent.click({ role: "button", name: "Open" });
    expect(clicked.detail).toContain("dialog");
    expect(host!.blockingPrompt()?.kind).toBe("dialog");
    for (const read of [
      () => host!.agent.snapshot(),
      () => host!.agent.readText(),
      () => host!.agent.screenshot(),
      () => host!.agent.evaluate("1 + 1")
    ]) {
      await expect(read()).rejects.toThrow(/waiting for the user/);
    }
    await host!.answerPrompt(promptId(), { accept: true });
    expect((await host!.agent.readText()).text).toContain("dialog page");

    // The dialog opens while the read settles: the read does not wait for the user.
    const started = Date.now();
    const navigated = await host!.navigate(`${base}/late-dialog`, "agent");
    expect(navigated.ok).toBe(true);
    await expect(host!.agent.readText()).rejects.toThrow(/waiting for the user/);
    expect(Date.now() - started).toBeLessThan(15_000);
    await host!.answerPrompt(promptId(), { accept: true });
  }, 60_000);

  it("ends a wait at once when the turn is aborted, and the next call runs", async () => {
    if (!(await loadPlaywrightModule())) return;
    await open("/");
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 150);
    const started = Date.now();
    const waited = await runWithToolCallSignal(controller.signal, () =>
      host!.agent.waitFor({ text: "never shown", ms: 30_000 })
    );
    expect(waited.ok).toBe(false);
    expect(waited.error).toContain("Stopped");
    expect(Date.now() - started).toBeLessThan(5_000);
    expect((await host!.agent.readText()).text).toContain("home page");
  }, 60_000);

  it("runs agent actions in call order", async () => {
    if (!(await loadPlaywrightModule())) return;
    await open("/");
    const order: string[] = [];
    const slow = host!.agent.waitFor({ ms: 600 }).then(() => order.push("wait"));
    const quick = host!.agent.press("Shift").then(() => order.push("press"));
    await Promise.all([slow, quick]);
    expect(order).toEqual(["wait", "press"]);
  }, 60_000);

  it("marks a crashed tab, refuses actions on it, and reload reopens the page", async () => {
    if (!(await loadPlaywrightModule())) return;
    const base = await open("/");
    const session = sessionOf();
    await host!.nextFrame(0, { waitMs: 50 });
    const cdp = await session.page.context().newCDPSession(session.page);
    cdp.send("Page.crash").catch(() => undefined);
    await vi.waitFor(() => expect(host!.state()?.tabs[0]?.crashed).toBe(true), { timeout: 10_000 });
    expect(session.screencastRunning).toBe(false);
    const refused = await host!.agent.click({ x: 5, y: 5 });
    expect(refused.ok).toBe(false);
    expect(refused.error).toContain("crashed");
    await expect(host!.agent.readText()).rejects.toThrow(/crashed/);

    const reloaded = await host!.reload("agent");
    expect(reloaded.ok).toBe(true);
    expect(reloaded.url).toBe(`${base}/`);
    expect(host!.state()?.tabs).toHaveLength(1);
    expect(host!.state()?.tabs[0]?.crashed).toBeUndefined();
    expect((await host!.agent.readText()).text).toContain("home page");
  }, 60_000);

  it("goes closed when the browser dies, and the next navigate relaunches", async () => {
    if (!(await loadPlaywrightModule())) return;
    const base = await open("/");
    const browser = (sessionOf() as unknown as { browser: { close(): Promise<void> } }).browser;
    await browser.close();
    await vi.waitFor(() => expect(host!.state()).toBeNull(), { timeout: 10_000 });
    const again = await host!.navigate(`${base}/dialog`, "agent");
    expect(again.ok).toBe(true);
    expect(host!.state()?.title).toBe("Dialog");
  }, 60_000);

  it("keeps one screencast and a single active tab when two popups open at once", async () => {
    if (!(await loadPlaywrightModule())) return;
    const live = new Set<unknown>();
    const start = BrowserPaneScreencast.prototype.start;
    const detach = BrowserPaneScreencast.prototype.detach;
    vi.spyOn(BrowserPaneScreencast.prototype, "start").mockImplementation(function (
      this: never,
      ...args
    ) {
      live.add(this);
      return start.apply(this, args as never);
    });
    vi.spyOn(BrowserPaneScreencast.prototype, "detach").mockImplementation(function (this: never) {
      live.delete(this);
      return detach.call(this);
    });
    await open("/popups");
    await host!.nextFrame(0, { waitMs: 100 });
    live.clear();
    const clicked = await host!.agent.click({ role: "button", name: "Both" });
    expect(clicked.ok).toBe(true);
    const session = sessionOf();
    await session.whenAdopted();
    const tabs = host!.state()!.tabs;
    expect(tabs).toHaveLength(3);
    const active = tabs.filter((tab) => tab.active);
    expect(active).toHaveLength(1);
    expect(active[0]!.title).toBe("B");
    expect(clicked.tabChange).toMatchObject({ count: 3, opened: 2, activeTab: active[0]!.id });
    expect(live.size).toBeLessThanOrEqual(1);
    expect(session.screencastRunning).toBe(true);
  }, 60_000);

  it("keeps each tab's console log across switches and records a popup's first load", async () => {
    if (!(await loadPlaywrightModule())) return;
    await open("/one-popup");
    const first = host!.state()!.tabs[0]!.id;
    const opened = await host!.agent.click({ role: "button", name: "Open B" });
    expect(opened.tabChange).toMatchObject({ opened: 1, count: 2 });
    await vi.waitFor(async () => {
      const log = await host!.agent.consoleLog();
      expect(log.entries.some((entry) => entry.text.includes("from-popup-load"))).toBe(true);
    });
    expect(
      (await host!.agent.consoleLog()).entries.some((e) => e.text.includes("from-opener"))
    ).toBe(false);
    await host!.selectTab(first, "agent");
    expect(
      (await host!.agent.consoleLog()).entries.some((e) => e.text.includes("from-opener"))
    ).toBe(true);
  }, 60_000);

  it("says when a click closed the tab, and when the page threw", async () => {
    if (!(await loadPlaywrightModule())) return;
    const base = await open("/throws");
    const boom = await host!.agent.click({ role: "button", name: "Boom" });
    expect(boom.pageErrors).toMatchObject({ count: 1 });
    expect(boom.pageErrors?.first).toContain("kaboom in handler");
    expect(boom.pageErrors?.first).not.toContain("\n");

    expect((await host!.navigate(`${base}/closer`, "agent")).ok).toBe(true);
    const opened = await host!.agent.click({ role: "button", name: "Open popup" });
    expect(opened.tabChange).toMatchObject({ opened: 1, count: 2 });
    const closed = await host!.agent.click({ role: "button", name: "Shut" });
    expect(closed.tabChange).toMatchObject({ closed: 1, count: 1 });
  }, 60_000);

  it("reads frames, cross-origin frames and shadow roots, not hidden or pixel frames", async () => {
    if (!(await loadPlaywrightModule())) return;
    await open("/shadow");
    const read = await host!.agent.readText();
    expect(read.text).toContain("light text");
    expect(read.text).toContain("shadow words");
    expect(read.text).toMatch(/\[frame inner\]\ninside the frame/);
    expect(read.text).not.toContain("hidden frame text");
    expect(read.text).not.toContain("pixel frame text");
  }, 60_000);

  it("reads a frame from another origin", async () => {
    if (!(await loadPlaywrightModule())) return;
    await open("/cross");
    await vi.waitFor(async () => {
      const read = await host!.agent.readText();
      expect(read.text).toMatch(/\[frame far\]\ntext from another origin/);
    });
  }, 60_000);

  it("waits for text that appears in a frame added after the wait began", async () => {
    if (!(await loadPlaywrightModule())) return;
    await open("/late-frame");
    const waited = await host!.agent.waitFor({ text: "inside the frame", ms: 5_000 });
    expect(waited.ok).toBe(true);
  }, 60_000);

  it("fails a fill that cannot happen instead of typing elsewhere, and types long text at once", async () => {
    if (!(await loadPlaywrightModule())) return;
    await open("/form");
    const locked = await host!.agent.type({ selector: "#ro" }, "overwritten", {});
    expect(locked.ok).toBe(false);
    const free = await host!.agent.evaluate(
      "document.getElementById('free').value + '|' + document.getElementById('ro').value"
    );
    expect(free).toEqual({ ok: true, value: "|keep" });

    const clicked = await host!.agent.click({ selector: "#area" });
    expect(clicked.ok).toBe(true);
    const long = "x".repeat(10_000);
    const started = Date.now();
    const typed = await host!.agent.type(undefined, long, {});
    expect(typed.ok).toBe(true);
    expect(Date.now() - started).toBeLessThan(5_000);
    const length = await host!.agent.evaluate("document.getElementById('area').value.length");
    expect(length).toEqual({ ok: true, value: 10_000 });
  }, 60_000);
});
