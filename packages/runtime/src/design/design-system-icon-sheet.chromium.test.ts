import { createRequire } from "node:module";
import { existsSync } from "node:fs";

import { afterAll, describe, expect, it } from "vitest";

import { disposeAllWarmBrowsers } from "../tools/browser-verify/warm-session.js";
import { renderIconSheets } from "./design-system-icon-sheet.js";
import type { IconEntry } from "./design-system-icons.js";

function chromiumAvailable(): boolean {
  try {
    const require = createRequire(import.meta.url);
    const { chromium } = require("playwright") as typeof import("playwright");
    return existsSync(chromium.executablePath());
  } catch {
    return false;
  }
}

afterAll(async () => {
  await disposeAllWarmBrowsers();
});

const entry = (name: string, color: string): IconEntry => ({
  name,
  file: `assets/icons/${name}.svg`,
  aliases: [],
  monochrome: true,
  color,
  uses: 1,
  parts: []
});

const RING =
  '<svg viewBox="0 0 24 24"><rect x="2" y="2" width="20" height="20" fill="currentColor"/></svg>';

describe.skipIf(!chromiumAvailable())("icon sheets in the render plane's browser", () => {
  it("draws a white icon on a grey tile and a dark one on a white tile, at the viewport's size", async () => {
    const sheets = await renderIconSheets({
      entries: [entry("pale-square", "#FFFFFF"), entry("ink-square", "#101820")],
      svgOf: () => RING
    });
    expect(sheets.warnings).toEqual([]);
    const { default: sharp } = await import("sharp");
    const image = sharp(Buffer.from(sheets.files[0]!.bytes));
    const meta = await image.metadata();
    expect(meta.width).toBe(8 * 192 - 8 + 24);
    expect(meta.height).toBe(168 - 8 + 24);
    const { data, info } = await image.raw().toBuffer({ resolveWithObject: true });
    const pixel = (x: number, y: number): number[] => {
      const at = (y * info.width + x) * info.channels;
      return [data[at]!, data[at + 1]!, data[at + 2]!];
    };
    // First tile starts at the margin; its glyph is centered in the top part.
    const centerX = 12 + 92;
    const glyphY = 12 + 10 + 44;
    expect(pixel(centerX, glyphY)).toEqual([255, 255, 255]);
    expect(pixel(12 + 8, 12 + 100)).toEqual([0x8a, 0x8a, 0x90]);
    expect(pixel(centerX + 192, glyphY)).toEqual([0x10, 0x18, 0x20]);
    expect(pixel(12 + 192 + 8, 12 + 100)).toEqual([255, 255, 255]);
  });
});
