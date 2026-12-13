/**
 * The dead-click fingerprint on the real Chromium: a click that changes only
 * state the markup does not carry (checkbox, canvas, scroll, URL hash) is not
 * reported as dead; a click whose handler does nothing is.
 */

import { createRequire } from "node:module";
import { existsSync } from "node:fs";

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Browser, Page } from "playwright";

import type { BrowserVerifyPage } from "./evaluate.js";
import { runClickInteractions } from "./interactions.js";

function chromiumAvailable(): boolean {
  try {
    const require = createRequire(import.meta.url);
    const { chromium } = require("playwright") as typeof import("playwright");
    return existsSync(chromium.executablePath());
  } catch {
    return false; // playwright not installed in this checkout
  }
}

const PAGE = `<!doctype html><html><body style="height:3000px">
<input id="agree" type="checkbox">
<canvas id="board" width="40" height="40"></canvas>
<button id="paint" onclick="document.getElementById('board').getContext('2d').fillRect(0,0,20,20)">Paint</button>
<button id="down" onclick="window.scrollTo(0, 800)">Down</button>
<a id="jump" href="#later">Later</a>
<button id="dead" onclick="void 0">Nothing</button>
</body></html>`;

describe.skipIf(!chromiumAvailable())("runClickInteractions effect (Chromium)", () => {
  let browser: Browser;
  let page: Page;

  beforeAll(async () => {
    const { chromium } = await import("playwright");
    browser = await chromium.launch();
    page = await browser.newPage();
    await page.setContent(PAGE);
  });

  afterAll(async () => {
    await browser?.close();
  });

  it("counts control state, canvas, scroll and URL as an effect; only the dead button is flagged", async () => {
    const results = await runClickInteractions(
      page as unknown as BrowserVerifyPage,
      ["#agree", "#paint", "#down", "#jump", "#dead"].map((selector) => ({
        selector,
        wait_after_ms: 50
      })),
      8_000
    );
    expect(results.map((r) => [r.selector, r.effect ?? "changed"])).toEqual([
      ["#agree", "changed"],
      ["#paint", "changed"],
      ["#down", "changed"],
      ["#jump", "changed"],
      ["#dead", "none"]
    ]);
  }, 30_000);
});

describe.skipIf(!chromiumAvailable())("selector failure diagnosis (Chromium)", () => {
  let browser: Browser;
  let page: Page;

  beforeAll(async () => {
    const { chromium } = await import("playwright");
    browser = await chromium.launch();
    page = await browser.newPage();
    await page.setContent(
      '<button class="save-btn">Save draft</button><button class="save-btn">Save final</button><button id="cancel">Cancel</button>'
    );
  });

  afterAll(async () => {
    await browser?.close();
  });

  it("reports zero matches and the controls that look like the selector", async () => {
    const results = await runClickInteractions(
      page as unknown as BrowserVerifyPage,
      [{ selector: "#save", wait_after_ms: 0 }],
      300
    );
    expect(results[0]?.success).toBe(false);
    expect(results[0]?.error).toContain("selector matches 0 elements");
    expect(results[0]?.error).toContain('button "Save draft"');
    expect(results[0]?.error).not.toContain("Call log");
  });
});
