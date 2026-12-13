/**
 * The page edges in a real page: top, left and right stand still, the bottom
 * keeps the native rubber band, and the rule leaves no trace in the page's DOM.
 */

import { afterEach, describe, expect, it } from "vitest";

import type { Browser, Page } from "playwright";
import { loadPlaywrightModule } from "../tools/browser-verify/playwright.js";
import { DESIGN_PREVIEW_AGENT_BUNDLE } from "../tools/design-preview-agent-bundle.generated.js";

let browser: Browser | null = null;

afterEach(async () => {
  await browser?.close();
  browser = null;
});

const TALL = `<!doctype html><html><head><title>Tall</title></head><body style="margin:0">
<div style="height:3000px">Harbor lights</div></body></html>`;
const SHORT = `<!doctype html><html><head><title>Short</title></head><body style="margin:0">
<p>Harbor lights</p></body></html>`;

async function openPage(html: string): Promise<Page | null> {
  const playwright = await loadPlaywrightModule();
  if (!playwright) return null;
  browser = await playwright.chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
  const stub = `window.webkit = { messageHandlers: { mokunDesignPreview: { postMessage() {} } } };`;
  await page.setContent(
    html.replace(
      "</head>",
      `<script>${stub}</script><script>${DESIGN_PREVIEW_AGENT_BUNDLE}</script></head>`
    )
  );
  return page;
}

const behavior = (page: Page): Promise<{ x: string; y: string }> =>
  page.evaluate(() => {
    const style = getComputedStyle(document.documentElement);
    return { x: style.overscrollBehaviorX, y: style.overscrollBehaviorY };
  });

const scrollTo = async (page: Page, y: number | "end"): Promise<void> => {
  await page.evaluate((to) => {
    window.scrollTo(0, to === "end" ? document.documentElement.scrollHeight : to);
  }, y);
};

describe.skipIf(process.env.MOKUN_SKIP_BROWSER_TESTS === "1")("page edges (Chromium)", () => {
  it("stops at the top, bounces at the bottom, stops again back at the top", async () => {
    const page = await openPage(TALL);
    if (!page) return;
    expect(await behavior(page)).toEqual({ x: "none", y: "none" });

    await scrollTo(page, "end");
    await page.waitForFunction(
      () => getComputedStyle(document.documentElement).overscrollBehaviorY === "auto"
    );
    expect(await behavior(page)).toEqual({ x: "none", y: "auto" });

    await scrollTo(page, 0);
    await page.waitForFunction(
      () => getComputedStyle(document.documentElement).overscrollBehaviorY === "none"
    );
    expect(await behavior(page)).toEqual({ x: "none", y: "none" });
  });

  it("flips at the middle of the range, not before", async () => {
    const page = await openPage(TALL);
    if (!page) return;
    await scrollTo(page, 1000);
    await page.waitForFunction(() => window.scrollY === 1000);
    expect((await behavior(page)).y).toBe("none");
    await scrollTo(page, 1500);
    await page.waitForFunction(
      () => getComputedStyle(document.documentElement).overscrollBehaviorY === "auto"
    );
  });

  it("treats a page without vertical overflow as at its top", async () => {
    const page = await openPage(SHORT);
    if (!page) return;
    expect(await behavior(page)).toEqual({ x: "none", y: "none" });
  });

  it("leaves no style element, link or attribute in the page", async () => {
    const page = await openPage(TALL);
    if (!page) return;
    await scrollTo(page, "end");
    await page.waitForFunction(
      () => getComputedStyle(document.documentElement).overscrollBehaviorY === "auto"
    );
    const traces = await page.evaluate(() => ({
      styles: document.querySelectorAll("style, link").length,
      htmlAttributes: document.documentElement.getAttributeNames(),
      bodyAttributes: document.body.getAttributeNames()
    }));
    expect(traces).toEqual({ styles: 0, htmlAttributes: [], bodyAttributes: ["style"] });
  });
});
