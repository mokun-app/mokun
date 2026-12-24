/**
 * A deck page on the real Chromium and the design-pack deck stage: one verify call with a screenshot
 * gives numbered contact sheets of every slide, `slide: N` and the stage API are usable from the call,
 * and a page that is not a deck keeps its one screenshot.
 */

import { createRequire } from "node:module";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { makeTempDir } from "@mokun/core/test-support";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { disposeAllWarmBrowsers } from "./warm-session.js";
import { DECK_SHEET_MAX_SLIDES } from "./deck-sheet.js";
import { resetBrowserVerifyLoopTrackers } from "./verify-loop-trackers.js";
import { workspaceBrowserVerifyFromArgs } from "../workspace/workspace-browser-verify.js";
import type { ImageAttachment } from "../../image/types.js";

function chromiumAvailable(): boolean {
  try {
    const require = createRequire(import.meta.url);
    const { chromium } = require("playwright") as typeof import("playwright");
    return existsSync(chromium.executablePath());
  } catch {
    return false;
  }
}

const STAGE = readFileSync(
  path.join(
    path.dirname(fileURLToPath(import.meta.url)),
    "../../../design-pack/parts/deck-stage.html"
  ),
  "utf8"
);
const stageBlock = (tag: "style" | "script"): string =>
  new RegExp(`<${tag} data-deck-stage>[\\s\\S]*?</${tag}>`).exec(STAGE)![0];

/** Slide `n` is a flat hue of its own, so a tile on a sheet says which slide it shows. */
const hue = (n: number): number => (n * 47) % 360;

function deckPage(slides: number): string {
  const sections = Array.from(
    { length: slides },
    (_, i) =>
      `<section data-slide style="background:hsl(${hue(i + 1)} 70% 45%)"><h1 style="margin:40px;font:700 72px sans-serif;color:#fff">Tea terrace ${i + 1}</h1></section>`
  ).join("\n");
  return `<!doctype html><html><head><meta charset="utf-8"><title>Tea</title>${stageBlock("style")}</head>
<body style="margin:0"><div data-deck>${sections}</div>${stageBlock("script")}</body></html>`;
}

const attach = async (sessionId: string, source: string): Promise<ImageAttachment> => ({
  id: path.basename(source),
  sessionId,
  originalPath: source,
  tempPath: source,
  mimeType: "image/png",
  extension: ".png",
  sizeBytes: 1,
  width: 1984,
  height: 1520,
  createdAt: 0
});

interface VerifyJson {
  success: boolean;
  screenshot_path?: string;
  screenshot_paths?: string[];
  deck?: { slides: number; shown?: number; sheet_slides?: number; sheets?: number; note?: string };
  seed_results?: Array<{ success: boolean; value?: unknown }>;
  evaluate_results: Array<{ success: boolean }>;
}

describe.skipIf(!chromiumAvailable())("deck contact sheets (Chromium)", () => {
  let root: string;

  beforeEach(async () => {
    root = await makeTempDir("deck-sheet-");
    await mkdir(path.join(root, "artifacts"), { recursive: true });
    resetBrowserVerifyLoopTrackers();
  });
  afterAll(async () => {
    await disposeAllWarmBrowsers();
  });

  async function verify(html: string, args: Record<string, unknown>) {
    await writeFile(path.join(root, "page.html"), html, "utf8");
    const raw = await workspaceBrowserVerifyFromArgs(
      root,
      { html_path: "page.html", ...args },
      { sessionId: "s1", attachImageFromPath: attach }
    );
    const jsonText = raw.split("\n")[0]!;
    return { raw, result: JSON.parse(jsonText) as VerifyJson };
  }

  /** The colour near the bottom of each tile of a sheet beside the colour its slide (`firstSlide` on) should have. */
  async function tileColours(sheetPath: string, count: number, firstSlide = 1) {
    const { chromium } = await import("playwright");
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage();
      const png = (await readFile(sheetPath)).toString("base64");
      const hues = Array.from({ length: count }, (_, i) => hue(firstSlide + i));
      // A string: the page code runs in the browser and this project compiles without DOM libs.
      return (await page.evaluate(`(async () => {
        const img = new Image();
        img.src = ${JSON.stringify(`data:image/png;base64,${png}`)};
        await img.decode();
        const canvas = document.createElement("canvas");
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0);
        const ref = document.createElement("canvas").getContext("2d");
        const out = [];
        for (const [i, h] of ${JSON.stringify(hues)}.entries()) {
          const x = 16 + (i % 3) * 656 + 320;
          const y = 16 + Math.floor(i / 3) * 400 + 24 + 300;
          ref.fillStyle = "hsl(" + h + " 70% 45%)";
          ref.fillRect(0, 0, 1, 1);
          out.push({
            got: [...ctx.getImageData(x, y, 1, 1).data].slice(0, 3),
            want: [...ref.getImageData(0, 0, 1, 1).data].slice(0, 3)
          });
        }
        return { size: [img.width, img.height], tiles: out };
      })()`)) as { size: number[]; tiles: Array<{ got: number[]; want: number[] }> };
    } finally {
      await browser.close();
    }
  }

  it("shows a 12-slide deck as one sheet with every slide in its tile", async () => {
    const { raw, result } = await verify(deckPage(12), { screenshot: true });
    expect(result.deck).toEqual({ slides: 12, sheet_slides: 12, sheets: 1 });
    expect(result.screenshot_paths).toHaveLength(1);
    expect(result.screenshot_path).toBe(result.screenshot_paths![0]);
    expect(result.screenshot_path).toMatch(
      /^\.mokun\/verify-screenshots\/verify-\d+-sheet-1\.png$/
    );
    expect(raw.match(/\[Verify screenshot attached for vision:/g)).toHaveLength(1);

    const sheet = await tileColours(path.join(root, result.screenshot_path!), 12);
    expect(sheet.size).toEqual([1984, 1616]);
    sheet.tiles.forEach(({ got, want }) => {
      got.forEach((channel, i) => expect(Math.abs(channel - want[i]!)).toBeLessThan(14));
    });
  }, 90_000);

  it("writes one more sheet for every full cap of slides, all attached", async () => {
    const slides = DECK_SHEET_MAX_SLIDES * 2 + 1;
    const { raw, result } = await verify(deckPage(slides), { screenshot: true });
    expect(result.deck).toEqual({ slides, sheet_slides: slides, sheets: 3 });
    expect(result.screenshot_paths).toHaveLength(3);
    expect(raw.match(/\[Verify screenshot attached for vision:/g)).toHaveLength(3);
    const last = await tileColours(path.join(root, result.screenshot_paths![2]!), 1, slides);
    expect(last.size[1]).toBeLessThan(500);
    expect(Math.abs(last.tiles[0]!.got[0]! - last.tiles[0]!.want[0]!)).toBeLessThan(14);
  }, 120_000);

  it("opens the deck at slide N for the checks and the screenshot, and the stage API is usable from a seed", async () => {
    const { result } = await verify(deckPage(12), {
      slide: 5,
      screenshot: true,
      evaluate: ["window.mokunDeck.index === 5"]
    });
    expect(result.success).toBe(true);
    expect(result.deck).toEqual({ slides: 12, shown: 5 });
    expect(result.screenshot_paths).toBeUndefined();
    expect(result.screenshot_path).toMatch(/verify-\d+\.png$/);

    const seeded = await verify(deckPage(12), {
      seed_evaluate: ["window.mokunDeck.go(7)"],
      evaluate: ["window.mokunDeck.index === 7"]
    });
    expect(seeded.result.seed_results).toMatchObject([{ success: true, value: 7 }]);
    expect(seeded.result.evaluate_results.every((r) => r.success)).toBe(true);
  }, 90_000);

  it("keeps one plain screenshot for a page that is not a deck, and says a slide request had no deck", async () => {
    const page = `<!doctype html><html><body><main><h1>Tea notes</h1></main></body></html>`;
    const plain = await verify(page, { screenshot: true });
    expect(plain.result.deck).toBeUndefined();
    expect(plain.result.screenshot_paths).toBeUndefined();
    expect(plain.result.screenshot_path).toMatch(/verify-\d+\.png$/);

    const asked = await verify(page, { slide: 3 });
    expect(asked.result.deck?.note).toContain("no deck");
  }, 90_000);
});
