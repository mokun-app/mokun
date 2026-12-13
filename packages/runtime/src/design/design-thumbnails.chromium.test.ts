/** Slide pictures of a deck page from the real stage: one page load, a picture per slide. */

import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { loadPlaywrightModule } from "../tools/browser-verify/playwright.js";
import { designDeckThumbnail } from "./design-thumbnails.js";

const STARTER = readFileSync(
  new URL("../../design-pack/parts/deck-stage.html", import.meta.url),
  "utf8"
);

const slide = (color: string): string =>
  `<section data-slide style="background:${color}"><h1>Slide ${color}</h1></section>`;

describe.skipIf(process.env.MOKUN_SKIP_BROWSER_TESTS === "1")(
  "designDeckThumbnail (Chromium)",
  () => {
    it("shoots each slide of the stage as its own JPEG", async () => {
      if (!(await loadPlaywrightModule())) return;
      const dir = makeTempDirSync("mokun-deck-thumb-chromium-");
      const page = path.join(dir, "deck.html");
      writeFileSync(page, `${STARTER}${slide("#c00")}${slide("#0a0")}\n</div>\n</body>\n</html>\n`);
      const first = await designDeckThumbnail(page, 0);
      const second = await designDeckThumbnail(page, 1);
      expect(first).not.toBeNull();
      expect(second).not.toBeNull();
      expect(first!.startsWith("/9j/")).toBe(true);
      expect(first).not.toBe(second);
    }, 60_000);

    it("keeps the stage's own controls out of the picture: corners equal the slide colour", async () => {
      const playwright = await loadPlaywrightModule();
      if (!playwright) return;
      const dir = makeTempDirSync("mokun-deck-thumb-corners-");
      const page = path.join(dir, "deck.html");
      const colors = [
        { css: "#1e6fd0", rgb: [0x1e, 0x6f, 0xd0] },
        { css: "#d0701e", rgb: [0xd0, 0x70, 0x1e] },
        { css: "#2a9d5c", rgb: [0x2a, 0x9d, 0x5c] }
      ];
      writeFileSync(
        page,
        `${STARTER}${colors.map((c) => slide(c.css)).join("")}\n</div>\n</body>\n</html>\n`
      );
      const browser = await playwright.chromium.launch();
      try {
        const view = await browser.newPage();
        for (const [index, color] of colors.entries()) {
          const jpeg = await designDeckThumbnail(page, index);
          expect(jpeg).not.toBeNull();
          await view.setContent(
            `<canvas id="c"></canvas><img id="i" src="data:image/jpeg;base64,${jpeg}">`
          );
          const corner = (await view.evaluate(`(() => {
            const img = document.getElementById("i");
            const canvas = document.getElementById("c");
            canvas.width = img.naturalWidth;
            canvas.height = img.naturalHeight;
            const g = canvas.getContext("2d");
            g.drawImage(img, 0, 0);
            return [...g.getImageData(canvas.width - 6, canvas.height - 6, 1, 1).data];
          })()`)) as number[];
          color.rgb.forEach((v, k) => expect(Math.abs(corner[k]! - v)).toBeLessThan(12));
        }
      } finally {
        await browser.close();
      }
    }, 90_000);
  }
);
