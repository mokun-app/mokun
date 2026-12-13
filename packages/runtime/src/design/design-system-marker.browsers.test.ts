import { existsSync } from "node:fs";
import { createRequire } from "node:module";

import { describe, expect, it } from "vitest";

import { withSystemMarker } from "./design-system-marker.js";

type Launcher = {
  name: string;
  launch: () => Promise<import("playwright").Browser>;
  executablePath: () => string;
};

/** The engines of Mokun's previews (WebKit) and exports (Chromium) that are installed here. */
function installedEngines(): Launcher[] {
  try {
    const { chromium, webkit } = createRequire(import.meta.url)(
      "playwright"
    ) as typeof import("playwright");
    return [chromium, webkit]
      .filter((type) => existsSync(type.executablePath()))
      .map((type) => ({
        name: type.name(),
        launch: () => type.launch(),
        executablePath: () => type.executablePath()
      }));
  } catch {
    return [];
  }
}

const SYSTEM = withSystemMarker(":root{--muted:#444444}");
const PAGE = (system: boolean): string => `<!doctype html><html><head>
${system ? `<style>${SYSTEM}</style>` : ""}
<style>
@layer defaults{:root{--design-system:initial;--muted:#999999;
  --tone:var(--design-system) var(--muted);--fade:var(--design-system) 1}}
.note{color:var(--tone,#abcdef);opacity:var(--fade,.5)}
</style></head><body><p class="note">text</p></body></html>`;

const engines = installedEngines();

describe.skipIf(engines.length === 0)("the system marker switches a page's values", () => {
  for (const engine of engines) {
    it(`reads the plain value without a system and the system value with one (${engine.name})`, async () => {
      const browser = await engine.launch();
      try {
        const read = async (system: boolean) => {
          const page = await browser.newPage();
          await page.setContent(PAGE(system));
          return page.evaluate(`(() => {
            const style = getComputedStyle(document.querySelector(".note"));
            return { color: style.color, opacity: style.opacity };
          })()`);
        };
        expect(await read(false)).toEqual({ color: "rgb(171, 205, 239)", opacity: "0.5" });
        expect(await read(true)).toEqual({ color: "rgb(68, 68, 68)", opacity: "1" });
      } finally {
        await browser.close();
      }
    });
  }
});
