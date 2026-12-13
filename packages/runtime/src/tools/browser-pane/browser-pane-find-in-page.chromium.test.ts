/**
 * The user's find in page against real Chromium: a phrase split by inline
 * markup, open shadow roots, and frames on another site (two loopback hosts are
 * two sites; with `--site-per-process` the frame is out of process, asserted
 * through its own DevTools session). Hits of all frames are one ordered list.
 */

import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Browser, Page } from "playwright";

import { loadPlaywrightModule } from "../browser-verify/playwright.js";
import { findInPage } from "./browser-pane-find-in-page.js";

let server: Server | null = null;
let port = 0;

const MAIN = (foreign: string) => `<title>find</title>
<style>body { margin: 0; height: 3200px; font: 16px sans-serif }</style>
<p id="split">Pay the <b>total</b> amount now</p>
<div><p>first block ends with one</p><p>two starts the next</p></div>
<p>Maße der Stra<b>ß</b>e und Straße</p>
<div id="host"></div>
<p style="visibility:hidden">hidden needle</p>
<script>
  const root = document.getElementById("host").attachShadow({ mode: "open" });
  root.innerHTML = "<p>Shadow <i>needle</i> in a root</p><slot></slot>";
</script>
<iframe id="hid" src="${foreign}" style="display:none"></iframe>
<iframe id="tiny" src="${foreign}" style="width:1px;height:1px"></iframe>
<iframe id="far" src="${foreign}" style="position:absolute;top:2600px;left:20px;width:420px;height:120px"></iframe>`;
const INNER = `<p style="margin-top:40px">Inner frame needle sits here with <em>Wide</em> Context</p>`;

describe.skipIf(process.env.MOKUN_SKIP_BROWSER_TESTS === "1").each([
  ["without site isolation", ["--disable-site-isolation-trials"], false],
  ["as the pane launches", ["--site-per-process"], true]
] as const)("find in page, %s (Chromium)", (_label, args, isolated) => {
  let browser: Browser | null = null;
  let page: Page;

  beforeAll(async () => {
    const playwright = await loadPlaywrightModule();
    if (!playwright) return;
    server = createServer((req, res) => {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(req.url?.startsWith("/inner") ? INNER : MAIN(`http://localhost:${port}/inner`));
    });
    await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
    port = (server.address() as AddressInfo).port;
    browser = await playwright.chromium.launch({ headless: true, args: [...args] });
    page = await (await browser.newContext({ viewport: { width: 800, height: 600 } })).newPage();
    await page.goto(`http://127.0.0.1:${port}/`);
    await page.waitForLoadState("load");
    await page
      .frames()
      .find((frame) => frame.url().includes("/inner"))
      ?.waitForLoadState("load");
  }, 60_000);

  afterAll(async () => {
    await browser?.close();
    await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
  });

  const hostile = () => page.frames().filter((frame) => frame.url().includes("/inner"));

  it("puts the frame in another process only when site isolation is on", async () => {
    if (!browser) return;
    const frame = hostile()[2]!;
    const separate = await page
      .context()
      .newCDPSession(frame)
      .then(
        (cdp) => cdp.detach().then(() => true),
        () => false
      );
    expect(separate).toBe(isolated);
  });

  it("finds a phrase across inline markup and not across blocks", async () => {
    if (!browser) return;
    const before = await page.evaluate("document.documentElement.outerHTML");
    expect(await findInPage(page, "pay the TOTAL amount", "next")).toEqual({
      count: 1,
      current: 1
    });
    expect(await findInPage(page, "one two", "next")).toEqual({ count: 0, current: 0 });
    expect(await findInPage(page, "one", "next")).toMatchObject({ count: 1 });
    // ß in its own node: folding lengthens the text, the offsets stay true.
    expect(await findInPage(page, "strasse", "next")).toMatchObject({ count: 2 });
    expect(
      await page.evaluate(`[...CSS.highlights.get("mokun-find-current")].map(String).join("")`)
    ).toBe("Straße");
    await findInPage(page, "", "clear");
    expect(await page.evaluate("document.documentElement.outerHTML")).toBe(before);
    expect(await page.evaluate("CSS.highlights.size")).toBe(0);
  });

  it("walks next and previous through shadow roots and frames in one list", async () => {
    if (!browser) return;
    // Shadow root, then the one frame that takes up room; the hidden ones and the tiny one are skipped.
    expect(await findInPage(page, "needle", "next")).toEqual({ count: 2, current: 1 });
    const shadow = await page.evaluate(`(() => {
      const range = [...CSS.highlights.get("mokun-find-current")][0];
      const element = range.startContainer.parentElement;
      return {
        text: range.toString(),
        inShadow: element.getRootNode() instanceof ShadowRoot,
        paint: getComputedStyle(element, "::highlight(mokun-find-current)").backgroundColor
      };
    })()`);
    expect(shadow).toEqual({ text: "needle", inShadow: true, paint: "rgb(255, 150, 50)" });
    expect(await page.evaluate("scrollY")).toBeLessThan(100);

    expect(await findInPage(page, "needle", "next")).toEqual({ count: 2, current: 2 });
    const inFrame = hostile()[2]!;
    expect(await inFrame.evaluate('CSS.highlights.has("mokun-find-current")')).toBe(true);
    // The page scrolled so that the frame holding the hit is in view.
    const box = await (await page.locator("#far").boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(600);
    expect(await shadowMarked(page)).toBe(false);

    expect(await findInPage(page, "needle", "next")).toEqual({ count: 2, current: 1 });
    expect(await findInPage(page, "needle", "previous")).toEqual({ count: 2, current: 2 });
    expect(await findInPage(page, "needle", "previous")).toEqual({ count: 2, current: 1 });
    expect(await findInPage(page, "wide context", "previous")).toEqual({ count: 1, current: 1 });
    await findInPage(page, "", "clear");
    expect(await inFrame.evaluate("CSS.highlights.size")).toBe(0);
  });

  it("survives a frame that goes away during the search", async () => {
    if (!browser) return;
    const [answer] = await Promise.all([
      findInPage(page, "needle", "next"),
      page.evaluate('document.getElementById("far")?.remove()')
    ]);
    expect(answer.count).toBeGreaterThanOrEqual(1);
    expect(await findInPage(page, "needle", "next")).toMatchObject({ count: 1 });
  });
});

async function shadowMarked(page: Page): Promise<boolean> {
  return page.evaluate('CSS.highlights.has("mokun-find-current")');
}
