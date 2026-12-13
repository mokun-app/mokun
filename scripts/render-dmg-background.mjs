#!/usr/bin/env node
/**
 * Renders the installer-window background master
 * (`packages/swift-gui/dmg/background.svg`) into the committed rasters that
 * `scripts/build-dmg.sh` packs, so a DMG build needs no SVG renderer:
 *   - `background.png`     660 x 400 (1x)
 *   - `background@2x.png` 1320 x 800 (Retina)
 * The riso grain is drawn with SVG filters (feTurbulence / feDisplacementMap),
 * which only a browser engine renders faithfully, hence Chromium via Playwright.
 * Run: `node scripts/render-dmg-background.mjs`.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dir = path.join(root, "packages/swift-gui/dmg");
const master = path.join(dir, "background.svg");

const svg = await readFile(master, "utf8");
const size = svg.match(/<svg[^>]*\bwidth="(\d+)"[^>]*\bheight="(\d+)"/);
if (!size) throw new Error(`${master}: <svg> needs numeric width and height`);
const [width, height] = [Number(size[1]), Number(size[2])];

const browser = await chromium.launch();
try {
  for (const [scale, name] of [
    [1, "background.png"],
    [2, "background@2x.png"]
  ]) {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: scale });
    await page.goto(pathToFileURL(master).href);
    await page.screenshot({ path: path.join(dir, name), clip: { x: 0, y: 0, width, height } });
    await page.close();
    console.log(
      `wrote ${path.relative(root, path.join(dir, name))} (${width * scale} x ${height * scale})`
    );
  }
} finally {
  await browser.close();
}
