/**
 * The deck stage starter in a real browser: its script sits in the head, before the deck markup
 * exists, and still drives the deck that is appended to it.
 */

import { readFileSync } from "node:fs";
import path from "node:path";

import { makeTempDir } from "@mokun/core/test-support";
import { afterEach, describe, expect, it } from "vitest";
import { writeFile } from "node:fs/promises";

import type { Browser } from "playwright";
import { loadPlaywrightModule } from "../tools/browser-verify/playwright.js";

let browser: Browser | null = null;

afterEach(async () => {
  await browser?.close();
  browser = null;
});

const STARTER = readFileSync(
  new URL("../../design-pack/parts/deck-stage.html", import.meta.url),
  "utf8"
);
const SCRIPT = /<script data-deck-stage>([\s\S]*?)<\/script>/.exec(STARTER)![1]!;

const slides = (n: number): string =>
  Array.from({ length: n }, (_, i) => `<section data-slide><h1>Slide ${i + 1}</h1></section>`).join(
    "\n"
  );

interface Reading {
  total: number;
  went: number;
  index: number;
  live: boolean;
  shown: number;
}

const READ = `(() => ({
  total: window.mokunDeck.total,
  went: window.mokunDeck.go(2),
  index: window.mokunDeck.index,
  live: document.documentElement.classList.contains("deck-live"),
  shown: document.querySelectorAll("[data-slide][data-current]").length
}))()`;

describe.skipIf(process.env.MOKUN_SKIP_BROWSER_TESTS === "1")(
  "deck stage starter (Chromium)",
  () => {
    it("drives the slides appended to the copied starter", async () => {
      const playwright = await loadPlaywrightModule();
      if (!playwright) return;
      const dir = await makeTempDir("deck-starter-");
      const file = path.join(dir, "deck.html");
      await writeFile(file, `${STARTER}${slides(3)}\n</div>\n</body>\n</html>\n`);
      browser = await playwright.chromium.launch({ headless: true });
      const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
      await page.goto(`file://${file}`);
      await page.waitForFunction("window.mokunDeck");
      expect((await page.evaluate(READ)) as Reading).toEqual({
        total: 3,
        went: 2,
        index: 2,
        live: true,
        shown: 1
      });
      await page.keyboard.press("ArrowRight");
      expect(await page.evaluate("window.mokunDeck.index")).toBe(3);
    });

    it("writes each slide's current place into its number elements", async () => {
      const playwright = await loadPlaywrightModule();
      if (!playwright) return;
      browser = await playwright.chromium.launch({ headless: true });
      const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
      const numbered = ["05", "1"]
        .map((n) => `<section data-slide><p><span data-slide-number>${n}</span></p></section>`)
        .join("");
      await page.setContent(
        `<!doctype html><html><body><div data-deck>${numbered}</div></body></html>`
      );
      await page.addScriptTag({ content: SCRIPT });
      const read = `[...document.querySelectorAll("[data-slide-number]")].map((el) => el.textContent)`;
      expect(await page.evaluate(read)).toEqual(["01", "2"]);
    });

    it("still runs when the page has already loaded", async () => {
      const playwright = await loadPlaywrightModule();
      if (!playwright) return;
      browser = await playwright.chromium.launch({ headless: true });
      const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
      await page.setContent(
        `<!doctype html><html><body><div data-deck>${slides(2)}</div></body></html>`
      );
      expect(await page.evaluate("document.readyState")).toBe("complete");
      await page.addScriptTag({ content: SCRIPT });
      expect(await page.evaluate("window.mokunDeck.total")).toBe(2);
    });
  }
);
