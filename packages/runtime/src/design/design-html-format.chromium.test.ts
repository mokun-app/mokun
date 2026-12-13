/**
 * The formatter on the real Chromium: a formatted snippet renders pixel for
 * pixel like the converter's own output, in a pre-wrap text box, a no-wrap
 * box, a table, custom geometry and a masked icon, and in a normal-flow
 * block whose inline runs must stay contiguous.
 */

import { createRequire } from "node:module";
import { existsSync } from "node:fs";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { formatHtml } from "./design-html-format.js";
import { richSlideHtml } from "./fixtures/office/rich-slide.js";

type Playwright = typeof import("playwright");
type Browser = Awaited<ReturnType<Playwright["chromium"]["launch"]>>;

function playwrightWithChromium(): Playwright | null {
  try {
    const require = createRequire(import.meta.url);
    const playwright = require("playwright") as Playwright;
    return existsSync(playwright.chromium.executablePath()) ? playwright : null;
  } catch {
    return null;
  }
}

const playwright = playwrightWithChromium();

/** Normal-flow content: inline runs with significant spaces, a list, a cell, and a paragraph long enough to wrap in the source. */
const FLOW = `<section style="position:relative;width:1920px;height:1080px;font:28px/1.3 sans-serif;color:#14202B"><div style="position:absolute;left:40px;top:40px;width:900px"><p style="margin:0 0 12px">Piers open <b>north</b> and <i>south</i>, <span style="color:#D9480F">closed</span> for the quay; ${"the harbor master keeps the schedule and the night crew reads it twice. ".repeat(4)}</p><ul style="margin:0;padding-left:32px"><li>Berth <b>14</b></li><li><span>Free</span><span> tonight</span></li></ul><table style="margin-top:12px;border-collapse:collapse"><tr><td style="border:1px solid #14202B;padding:4px 8px">A <i>b</i> c</td><td style="border:1px solid #14202B;padding:4px 8px">14</td></tr></table></div><div style="position:absolute;left:1000px;top:40px;display:flex;gap:8px"><span>one</span><span>two</span> three</div></section>`;

const page = (snippet: string): string =>
  `<!doctype html><html><head><meta charset="utf-8"><style>:root{--accent:#D9480F;--ink:#14202B} body{margin:0;background:#fff}</style></head><body>${snippet}</body></html>`;

describe.skipIf(!playwright)("formatted markup renders the same (Chromium)", () => {
  let browser: Browser;

  beforeAll(async () => {
    browser = await playwright!.chromium.launch({ headless: true });
  });
  afterAll(async () => {
    await browser?.close();
  });

  async function shot(snippet: string): Promise<Buffer> {
    const tab = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
    try {
      await tab.setContent(page(snippet));
      return await tab.screenshot({ clip: { x: 0, y: 0, width: 1920, height: 1080 } });
    } finally {
      await tab.close();
    }
  }

  it("keeps a converted slide pixel for pixel", async () => {
    const raw = await richSlideHtml();
    const formatted = formatHtml(raw);
    expect(formatted).not.toBe(raw);
    expect((await shot(formatted)).equals(await shot(raw))).toBe(true);
  }, 60_000);

  it("keeps normal-flow inline runs, a list and a cell pixel for pixel", async () => {
    const formatted = formatHtml(FLOW);
    expect(formatted.split("\n").length).toBeGreaterThan(8);
    expect((await shot(formatted)).equals(await shot(FLOW))).toBe(true);
  }, 60_000);

  it("sees a space added between two runs of a pre-wrap box", async () => {
    const raw = await richSlideHtml();
    const spaced = raw.replace("</span><span", "</span> <span");
    expect(spaced).not.toBe(raw);
    expect((await shot(spaced)).equals(await shot(raw))).toBe(false);
  }, 60_000);
});
