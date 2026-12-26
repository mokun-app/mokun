/**
 * The user's pointer, keyboard and page controls against real Chromium: drags
 * (slider, text selection), modifier clicks, the keys a page's handlers see,
 * input-method composition, stop, find in page, zoom, address suggestions,
 * the area reference and the state fields clients read.
 */

import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { loadPlaywrightModule } from "../browser-verify/playwright.js";
import { BrowserPaneHost } from "./browser-pane-host.js";

vi.mock("./browser-pane-ad-block.js", () => ({ enableBrowserPaneAdBlock: async () => undefined }));

const PAGE = `<title>user wire</title>
<style>
  body { margin: 0; font: 20px monospace } * { box-sizing: border-box }
  .at { position: absolute; left: 20px }
</style>
<input id="slider" class="at" type="range" min="0" max="100" value="0" style="top:20px;width:300px">
<p id="para" class="at" style="top:80px;margin:0">Select this sentence by dragging across it</p>
<div id="box" class="at" style="top:140px;width:200px;height:60px;background:#cde"></div>
<input id="typed" class="at" style="top:220px;width:300px;height:32px">
<div id="hover" class="at" style="top:280px;width:200px;height:40px;background:#fdc">area text</div>
<p id="intl" class="at" style="top:340px;margin:0">Straße Café Zürich</p>
<p id="far" class="at" style="top:3000px;margin:0">needle far below</p>
<iframe srcdoc="<p>frame sentence</p>" style="position:absolute;left:400px;top:330px;width:300px;height:80px"></iframe>
<script>
  window.log = [];
  const note = (e) => window.log.push({
    type: e.type, shift: e.shiftKey, ctrl: e.ctrlKey, meta: e.metaKey,
    button: e.button, buttons: e.buttons, id: e.target.id || e.target.tagName
  });
  for (const type of ["mousedown", "mouseup", "click", "contextmenu"]) {
    document.getElementById("box").addEventListener(type, note);
    document.addEventListener(type, (e) => { if (e.target.id !== "box") note(e); });
  }
  window.keys = [];
  window.composition = [];
  const typed = document.getElementById("typed");
  typed.addEventListener("keydown", (e) => window.keys.push(e.key));
  for (const type of ["compositionstart", "compositionupdate", "compositionend"]) {
    typed.addEventListener(type, (e) => window.composition.push(type + ":" + e.data));
  }
</script>`;

let host: BrowserPaneHost | null = null;
const activity: Array<boolean> = [];
let server: Server | null = null;
let base = "";

async function listen(): Promise<string> {
  server = createServer((req, res) => {
    if (req.url?.startsWith("/hang")) return; // never answers: a load that stays pending
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(PAGE);
  });
  await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

async function page<T>(expression: string): Promise<T> {
  const result = await host!.agent.evaluate(expression);
  if (!result.ok) throw new Error(result.error);
  return result.value as T;
}

const send = (event: Parameters<BrowserPaneHost["userInput"]>[0]) => host!.userInput(event);

describe.skipIf(process.env.MOKUN_SKIP_BROWSER_TESTS === "1")("pane user wire (Chromium)", () => {
  let available = false;

  beforeAll(async () => {
    if (!(await loadPlaywrightModule())) return;
    available = true;
    base = await listen();
    host = new BrowserPaneHost({
      developerMode: () => true,
      // A name the guard must treat as a private network device.
      resolveHost: async () => ["10.1.2.3"],
      onStateChange: () => activity.push(host?.state()?.agentActing === true)
    });
    await host.navigate(`${base}/`, "agent");
  }, 60_000);

  beforeEach(async () => {
    if (!available) return;
    await page(`(() => {
      window.log = []; window.keys = []; window.composition = [];
      document.getElementById("slider").value = 0;
      document.getElementById("typed").value = "";
      getSelection().removeAllRanges();
    })()`);
  });

  afterAll(async () => {
    await host?.dispose();
    await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
  });

  it("drags a slider with a press, moves and a release", async () => {
    if (!available) return;
    await send({ kind: "down", x: 28, y: 32 });
    await send({ kind: "move", x: 100, y: 32 });
    await send({ kind: "move", x: 170, y: 32 });
    await send({ kind: "up", x: 170, y: 32 });
    const value = Number(await page<string>("document.getElementById('slider').value"));
    expect(value).toBeGreaterThan(35);
    expect(value).toBeLessThan(60);
  }, 30_000);

  it("selects text by dragging across it", async () => {
    if (!available) return;
    await send({ kind: "down", x: 20, y: 95 });
    await send({ kind: "move", x: 160, y: 95 });
    await send({ kind: "up", x: 160, y: 95 });
    const selected = await page<string>("getSelection().toString()");
    expect(selected.startsWith("Select")).toBe(true);
    expect(selected.length).toBeGreaterThan(5);
    expect(selected.length).toBeLessThan(40);
  }, 30_000);

  it("extends a selection with Shift+click and reports the modifier to the page", async () => {
    if (!available) return;
    await send({ kind: "down", x: 20, y: 95 });
    await send({ kind: "up", x: 20, y: 95 });
    await send({ kind: "down", x: 150, y: 95, modifiers: ["Shift"] });
    await send({ kind: "up", x: 150, y: 95, modifiers: ["Shift"] });
    expect((await page<string>("getSelection().toString()")).length).toBeGreaterThan(5);
    const log = await page<Array<{ type: string; shift: boolean }>>("window.log");
    expect(log.filter((entry) => entry.type === "mousedown").map((entry) => entry.shift)).toEqual([
      false,
      true
    ]);
    // The modifier was let go with the release.
    await send({ kind: "key", key: "a" });
    await send({ kind: "down", x: 60, y: 160 });
    await send({ kind: "up", x: 60, y: 160 });
    const after = await page<Array<{ type: string; shift: boolean }>>("window.log");
    expect(after.filter((entry) => entry.type === "mousedown").at(-1)?.shift).toBe(false);
  }, 30_000);

  it("sends a right and a middle button press as such", async () => {
    if (!available) return;
    await send({ kind: "down", x: 60, y: 160, button: "right" });
    await send({ kind: "up", x: 60, y: 160, button: "right" });
    await send({ kind: "down", x: 60, y: 160, button: "middle" });
    await send({ kind: "up", x: 60, y: 160, button: "middle" });
    const log = await page<Array<{ type: string; button: number }>>("window.log");
    expect(log.filter((entry) => entry.type === "mousedown").map((entry) => entry.button)).toEqual([
      2, 1
    ]);
    expect(log.some((entry) => entry.type === "contextmenu")).toBe(true);
  }, 30_000);

  it("keeps Ctrl+click a click with a toggle modifier, not a context menu", async () => {
    if (!available) return;
    await send({ kind: "down", x: 60, y: 160, modifiers: ["Control"] });
    await send({ kind: "up", x: 60, y: 160, modifiers: ["Control"] });
    const log =
      await page<Array<{ type: string; ctrl: boolean; meta: boolean; button: number }>>(
        "window.log"
      );
    expect(log.some((entry) => entry.type === "contextmenu")).toBe(false);
    const down = log.find((entry) => entry.type === "mousedown");
    expect(down?.button).toBe(0);
    expect(down?.ctrl || down?.meta).toBe(true);
    expect(log.some((entry) => entry.type === "click")).toBe(true);
  }, 30_000);

  it("lets go of a held button when an agent action moves the pointer", async () => {
    if (!available) return;
    await send({ kind: "down", x: 60, y: 160 });
    await host!.agent.scroll({ deltaY: 0 });
    await send({ kind: "move", x: 70, y: 165 });
    const log = await page<Array<{ type: string }>>("window.log");
    expect(log.map((entry) => entry.type)).toContain("mouseup");
  }, 30_000);

  it("gives a page's key handlers the keys of typed text", async () => {
    if (!available) return;
    await send({ kind: "click", x: 100, y: 236 });
    await send({ kind: "text", text: "ab" });
    expect(await page<string[]>("window.keys")).toEqual(["a", "b"]);
    expect(await page<string>("document.getElementById('typed').value")).toBe("ab");
  }, 30_000);

  it("inserts long text in one go without key events", async () => {
    if (!available) return;
    await send({ kind: "click", x: 100, y: 236 });
    await send({ kind: "text", text: "x".repeat(400) });
    expect(await page<string[]>("window.keys")).toEqual([]);
    expect(await page<number>("document.getElementById('typed').value.length")).toBe(400);
  }, 30_000);

  it("composes text with an input method", async () => {
    if (!available) return;
    await send({ kind: "click", x: 100, y: 236 });
    await send({ kind: "composition", text: "に" });
    await send({ kind: "composition", text: "にほ", selectionStart: 2, selectionEnd: 2 });
    await send({ kind: "compositionEnd", text: "日本" });
    expect(await page<string>("document.getElementById('typed').value")).toBe("日本");
    const events = await page<string[]>("window.composition");
    expect(events[0]).toBe("compositionstart:");
    expect(events).toContain("compositionupdate:にほ");
    expect(events.at(-1)).toBe("compositionend:日本");
  }, 30_000);

  it("drops a composition that ends empty", async () => {
    if (!available) return;
    await send({ kind: "click", x: 100, y: 236 });
    await send({ kind: "composition", text: "ab" });
    await send({ kind: "compositionEnd", text: "" });
    expect(await page<string>("document.getElementById('typed').value")).toBe("");
  }, 30_000);

  it("finds text without touching the page and steps through the hits", async () => {
    if (!available) return;
    const before = await page<string>("document.body.innerHTML");
    expect(await host!.tools.findInPage("SENTENCE", "next")).toEqual({ count: 2, current: 1 });
    expect(await host!.tools.findInPage("SENTENCE", "next")).toEqual({ count: 2, current: 2 });
    expect(await host!.tools.findInPage("SENTENCE", "next")).toEqual({ count: 2, current: 1 });
    expect(await host!.tools.findInPage("SENTENCE", "previous")).toEqual({ count: 2, current: 2 });
    expect(await page<boolean>("CSS.highlights.has('mokun-find')")).toBe(true);
    expect(await page<string>("document.body.innerHTML")).toBe(before);
    expect(await host!.tools.findInPage("", "clear")).toEqual({ count: 0, current: 0 });
    expect(await page<boolean>("CSS.highlights.has('mokun-find')")).toBe(false);
    expect(
      await page<boolean>(
        "[...document.adoptedStyleSheets].some((sheet) => sheet.cssRules[0]?.cssText.includes('mokun-find'))"
      )
    ).toBe(false);
  }, 30_000);

  it("folds case and accents and scrolls the current hit into view", async () => {
    if (!available) return;
    expect((await host!.tools.findInPage("cafe zurich", "next")).count).toBe(1);
    expect((await host!.tools.findInPage("STRASSE", "next")).count).toBe(1);
    expect(await host!.tools.findInPage("needle", "next")).toEqual({ count: 1, current: 1 });
    expect(await page<number>("window.scrollY")).toBeGreaterThan(1000);
    expect(await host!.tools.findInPage("no such phrase", "next")).toEqual({
      count: 0,
      current: 0
    });
    await host!.tools.findInPage("", "clear");
    await page("window.scrollTo(0, 0)");
  }, 30_000);

  it("zooms the page and keeps input, frames and screenshots in the zoomed CSS px", async () => {
    if (!available) return;
    expect(await host!.tools.setZoom(2)).toEqual({ ok: true, zoom: 2 });
    const state = host!.state()!;
    expect(state.zoom).toBe(2);
    expect(state.viewport).toEqual({ width: 640, height: 400 });
    expect(await page<number>("innerWidth")).toBe(640);
    expect(await page<number>("devicePixelRatio")).toBe(2);
    await send({ kind: "down", x: 60, y: 160 });
    await send({ kind: "up", x: 60, y: 160 });
    const log = await page<Array<{ type: string; id: string }>>("window.log");
    expect(log.some((entry) => entry.type === "click" && entry.id === "box")).toBe(true);
    const shot = await host!.agent.screenshot();
    expect({ width: shot.width, height: shot.height }).toEqual({ width: 640, height: 400 });
    const frame = await host!.nextFrame(0, { waitMs: 4_000 });
    expect(frame && { width: frame.width, height: frame.height }).toEqual({
      width: 640,
      height: 400
    });
    expect(await page<number>("innerWidth")).toBe(640);
    expect(await host!.tools.setZoom(1)).toEqual({ ok: true, zoom: 1 });
    expect(host!.state()!.zoom).toBeUndefined();
    expect(host!.state()!.viewport).toEqual({ width: 1280, height: 800 });
    expect(await page<number>("innerWidth")).toBe(1280);
    expect(await page<number>("devicePixelRatio")).toBe(1);
  }, 30_000);

  it("keeps the zoom within its range", async () => {
    if (!available) return;
    expect(await host!.tools.setZoom(10)).toEqual({ ok: true, zoom: 3 });
    expect(await host!.tools.setZoom(0.1)).toEqual({ ok: true, zoom: 0.5 });
    expect((await host!.tools.setZoom(Number.NaN)).ok).toBe(false);
    await host!.tools.setZoom(1);
  }, 30_000);

  it("shows the agent acting on both edges and the age of its last action", async () => {
    if (!available) return;
    await new Promise((resolve) => setTimeout(resolve, 400));
    activity.length = 0;
    const waited = host!.agent.waitFor({ ms: 600 });
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(host!.state()!.agentActing).toBe(true);
    await waited;
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(activity).toContain(true);
    expect(activity.at(-1)).toBe(false);
    expect(host!.state()!.agentActing).toBeUndefined();
    await host!.agent.click({ x: 60, y: 160 });
    const { lastAction } = host!.state()!;
    expect(lastAction?.ageMs).toBeGreaterThanOrEqual(0);
    expect(lastAction?.ageMs).toBeLessThanOrEqual(Date.now() - lastAction!.at + 5);
  }, 30_000);

  it("stops a load that never ends and leaves the state truthful", async () => {
    if (!available) return;
    const opening = host!.navigate(`${base}/hang`, "user");
    for (let waited = 0; !host!.state()!.loading && waited < 50; waited += 1) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    expect(host!.state()!.loading).toBe(true);
    expect(await host!.tools.stop()).toEqual({ ok: true });
    expect(host!.state()!.loading).toBe(false);
    expect((await opening).ok).toBe(false);
    expect(host!.state()!.loadError).toBeUndefined();
  }, 40_000);

  it("reports a failed navigation until a page commits", async () => {
    if (!available) return;
    const closed = createServer();
    await new Promise<void>((resolve) => closed.listen(0, "127.0.0.1", resolve));
    const deadPort = (closed.address() as AddressInfo).port;
    await new Promise<void>((resolve) => closed.close(() => resolve()));
    const deadUrl = `http://127.0.0.1:${deadPort}/`;
    const failed = await host!.navigate(deadUrl, "user");
    expect(failed.ok).toBe(false);
    const error = host!.state()!.loadError;
    expect(error?.url).toBe(deadUrl);
    expect(error?.code).toBe("ERR_CONNECTION_REFUSED");
    expect(error?.message).toContain("ERR_CONNECTION_REFUSED");
    // The whole answer, so that a failure names its reason.
    expect(await host!.navigate(`${base}/`, "user")).toMatchObject({ ok: true });
    expect(host!.state()!.loadError).toBeUndefined();
  }, 40_000);

  it("shows why the network guard refused an address", async () => {
    if (!available) return;
    const refused = await host!.navigate("http://printer.test/status", "agent");
    expect(refused.ok).toBe(false);
    expect(host!.state()!.loadError).toMatchObject({ url: "http://printer.test/status" });
    expect(host!.state()!.loadError?.message).toBe(refused.error);
    await host!.navigate(`${base}/`, "user");
    expect(host!.state()!.loadError).toBeUndefined();
  }, 40_000);

  it("suggests the pages visited in this pane", async () => {
    if (!available) return;
    await host!.navigate(`${base}/`, "user");
    const pages = host!.tools.suggest("USER");
    expect(pages[0]).toEqual({ url: `${base}/`, title: "user wire" });
    expect(host!.tools.suggest("127.0.0")[0]?.url).toBe(`${base}/`);
    expect(host!.tools.suggest("zzzz")).toEqual([]);
  }, 30_000);

  it("turns a marked area into a cropped screenshot and a Markdown reference", async () => {
    if (!available) return;
    const picked = await host!.tools.pickArea({ x: 20, y: 280, width: 200, height: 40 });
    if (!picked.ok) throw new Error(picked.error);
    expect(picked.reference.label).toBe("Area 200×40");
    expect(picked.reference.markdown).toContain("area text");
    expect(picked.reference.markdown).toContain(`${base}/`);
    expect({ width: picked.screenshot.width, height: picked.screenshot.height }).toEqual({
      width: 200,
      height: 40
    });
    const outside = await host!.tools.pickArea({ x: 5_000, y: 5_000, width: 10, height: 10 });
    expect(outside.ok).toBe(false);
  }, 30_000);
});
