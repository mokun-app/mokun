/** The screenshot settle on the real Chromium: reveal-on-scroll sections are shown before the shot. */

import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { captureScreenshotWithScrollSettle } from "./screenshot.js";
import type { BrowserVerifyPage } from "./evaluate.js";

function chromiumAvailable(): boolean {
  try {
    const require = createRequire(import.meta.url);
    const { chromium } = require("playwright") as typeof import("playwright");
    return existsSync(chromium.executablePath());
  } catch {
    return false;
  }
}

const REVEAL_PAGE = `<!doctype html><html><head><meta charset="utf-8"><style>
html { scroll-behavior: smooth; }
section { height: 700px; }
.fade-in { opacity: 0; transition: opacity 0.2s; }
.fade-in.visible { opacity: 1; }
</style></head><body>
<section>Gießkanne</section>
<section class="fade-in">Funktionen</section>
<section class="fade-in">So geht's</section>
<section class="fade-in">Stimmen</section>
<script>
const observer = new IntersectionObserver((entries) => {
  for (const entry of entries) if (entry.isIntersecting) entry.target.classList.add("visible");
}, { threshold: 0.15 });
document.querySelectorAll(".fade-in").forEach((el) => observer.observe(el));
</script></body></html>`;

describe.skipIf(!chromiumAvailable())("screenshot settle (Chromium)", () => {
  it("reveals every scroll-triggered section of a smooth-scrolling page before the shot", async () => {
    const require = createRequire(import.meta.url);
    const { chromium } = require("playwright") as typeof import("playwright");
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
      await page.setContent(REVEAL_PAGE);
      const shot = path.join(makeTempDirSync("mokun-screenshot-settle-"), "shot.png");
      await captureScreenshotWithScrollSettle(page as unknown as BrowserVerifyPage, shot);
      expect(existsSync(shot)).toBe(true);
      const shown = await page.evaluate(
        "[...document.querySelectorAll('.fade-in')].filter((el) => el.classList.contains('visible')).length"
      );
      expect(shown).toBe(3);
    } finally {
      await browser.close();
    }
  });
});
