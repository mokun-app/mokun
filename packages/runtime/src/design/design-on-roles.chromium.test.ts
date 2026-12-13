import { createRequire } from "node:module";
import { existsSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { contrastOn } from "./design-on-roles.js";

function chromiumAvailable(): boolean {
  try {
    const require = createRequire(import.meta.url);
    const { chromium } = require("playwright") as typeof import("playwright");
    return existsSync(chromium.executablePath());
  } catch {
    return false;
  }
}

describe.skipIf(!chromiumAvailable())("the status on-role pick in the browser", () => {
  it("has at least 4.5:1 contrast on every ground of a color grid", async () => {
    const require = createRequire(import.meta.url);
    const { chromium } = require("playwright") as typeof import("playwright");
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage();
      const result = (await page.evaluate(`(() => {
        const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
        const rgb = (css) => {
          const el = document.createElement("i");
          el.style.color = css;
          document.body.append(el);
          canvas.clearRect(0, 0, 1, 1);
          canvas.fillStyle = getComputedStyle(el).color;
          canvas.fillRect(0, 0, 1, 1);
          el.remove();
          return [...canvas.getImageData(0, 0, 1, 1).data].slice(0, 3);
        };
        const lum = (c) => {
          const f = (v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
          return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
        };
        const pick = ${JSON.stringify(contrastOn("var(--ground)"))};
        let worst = Infinity;
        let count = 0;
        const steps = [0, 32, 64, 96, 128, 160, 192, 224, 255];
        for (const r of steps)
          for (const g of steps)
            for (const b of steps) {
              document.documentElement.style.setProperty("--ground", "rgb(" + [r, g, b].join(" ") + ")");
              const [hi, lo] = [lum(rgb("var(--ground)")), lum(rgb(pick))].sort((a, c) => c - a);
              worst = Math.min(worst, (hi + 0.05) / (lo + 0.05));
              count++;
            }
        return { worst, count };
      })()`)) as { worst: number; count: number };
      expect(result.count).toBe(729);
      expect(result.worst).toBeGreaterThanOrEqual(4.5);
    } finally {
      await browser.close();
    }
  });
});
