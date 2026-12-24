import { createRequire } from "node:module";
import { existsSync, readFileSync } from "node:fs";

import { afterAll, describe, expect, it } from "vitest";

import { FINISH_ANIMATIONS_SCRIPT } from "../browser-verify/render-page.js";
import { withArtifactPage } from "../browser-verify/render-export.js";
import { disposeAllWarmBrowsers } from "../browser-verify/warm-session.js";
import {
  DECK_LAYER_CSS,
  DECK_SLIDE_LAYER_SCRIPT,
  type DeckSlideLayers
} from "./deck-slide-layer-script.js";
import { DECK_SLIDE_TEXT_SCRIPT, DECK_TEXT_HIDE_CSS } from "./deck-slide-text-script.js";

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

const STAGE = readFileSync(
  new URL("../../../design-pack/parts/deck-stage.html", import.meta.url),
  "utf8"
);
const STAGE_STYLE = /<style data-deck-stage>[\s\S]*?<\/style>/.exec(STAGE)![0];
const STAGE_SCRIPT = /<script data-deck-stage>[\s\S]*?<\/script>/.exec(STAGE)![0];

const deckOf = (css: string, body: string) => `<!doctype html><html><head>${STAGE_STYLE}
<style>
  body { margin: 0; font: 28px/1.2 Arial, sans-serif; }
  [data-slide] { background: #f4efe6; color: #1d2b24; }
  .abs { position: absolute; margin: 0; }
  ${css}
</style></head><body><div data-deck><section data-slide>${body}</section></div>${STAGE_SCRIPT}</body></html>`;

interface Ground {
  keys: Record<string, number | undefined>;
  /** For every pair: the ids under the middle of the pair's overlap, topmost first. */
  hits: string[][];
}

/**
 * The layer plan of the first slide next to what the browser says is on top:
 * `elementsFromPoint` over the overlap of each pair of data-id elements.
 */
async function groundTruth(html: string, pairs: Array<[string, string]>): Promise<Ground> {
  const found = await withArtifactPage(
    html,
    { width: 1920, height: 1080, scale: 1 },
    async (page, load) => {
      await load();
      await page.waitForTimeout(300);
      await page.evaluate(FINISH_ANIMATIONS_SCRIPT);
      await page.emulateMedia({ media: "print" });
      await page.evaluate(DECK_SLIDE_TEXT_SCRIPT);
      await page.addStyleTag({ content: DECK_TEXT_HIDE_CSS });
      await page.addStyleTag({ content: DECK_LAYER_CSS });
      await page.evaluate(DECK_SLIDE_LAYER_SCRIPT);
      await page.evaluate("window.__mokunDeckText.slide(0)");
      const plan = (await page.evaluate("window.__mokunDeckLayers.slide(0)")) as DeckSlideLayers;
      const measured = (await page.evaluate(`(() => {
      const slide = document.querySelector("[data-deck] > [data-slide]");
      const sr = slide.getBoundingClientRect();
      const rect = (id) => {
        const r = slide.querySelector('[data-id="' + id + '"]').getBoundingClientRect();
        return { x: r.left - sr.left, y: r.top - sr.top, w: r.width, h: r.height };
      };
      const hits = ${JSON.stringify(pairs)}.map(([a, b]) => {
        const p = rect(a), q = rect(b);
        const left = Math.max(p.x, q.x), right = Math.min(p.x + p.w, q.x + q.w);
        const top = Math.max(p.y, q.y), bottom = Math.min(p.y + p.h, q.y + q.h);
        if (right <= left || bottom <= top) return null;
        return document.elementsFromPoint(sr.left + (left + right) / 2, sr.top + (top + bottom) / 2)
          .map((el) => el.dataset && el.dataset.id).filter(Boolean);
      });
      const rects = {};
      for (const el of slide.querySelectorAll("[data-id]")) rects[el.dataset.id] = rect(el.dataset.id);
      return { hits, rects };
    })()`)) as {
        hits: Array<string[] | null>;
        rects: Record<string, { x: number; y: number; w: number; h: number }>;
      };
      const keys: Ground["keys"] = {};
      for (const [id, r] of Object.entries(measured.rects)) {
        keys[id] = plan.units.find(
          (u) =>
            Math.abs(u.x - r.x) <= 1 &&
            Math.abs(u.y - r.y) <= 1 &&
            Math.abs(u.w - r.w) <= 1 &&
            Math.abs(u.h - r.h) <= 1
        )?.key;
      }
      return { keys, hits: measured.hits.map((hit) => hit ?? []) };
    }
  );
  return found!;
}

/** Every pair overlaps, every element is a layer, and the layers' keys follow the browser's stacking. */
function expectStacking(ground: Ground, ids: string[]): void {
  for (const id of ids) expect(ground.keys[id], `${id} is a layer`).toBeDefined();
  for (const hit of ground.hits) {
    const stacked = hit.filter((id) => ground.keys[id] !== undefined);
    expect(stacked.length).toBeGreaterThanOrEqual(2);
    const keys = stacked.map((id) => ground.keys[id]!);
    expect(keys, `topmost first: ${stacked.join(" > ")}`).toEqual([...keys].sort((a, b) => b - a));
  }
}

describe.skipIf(!chromiumAvailable())("paint order against the browser (Chromium)", () => {
  it("orders flex items, their absolute badges and a z-indexed child like the page", async () => {
    const css = `
      .row { display: flex; left: 100px; top: 200px; }
      .fcard { flex: none; width: 400px; height: 300px; margin-left: -100px; }
      .fcard:first-child { margin-left: 0; }
      .row .badge { left: 330px; top: -20px; width: 80px; height: 80px; background: #c1512f; }
      .row .badge.two { left: 630px; }
      .top { position: relative; z-index: 2; display: block; left: 330px; top: 100px; width: 100px; height: 60px; background: #123456; }`;
    const body = `<div class="abs row">
        <div class="fcard" data-id="c0" style="background:#e6c9b5">Card A<b class="top" data-id="t0"></b></div>
        <div class="fcard" data-id="c1" style="background:#2f5a50">Card B</div>
        <div class="fcard" data-id="c2" style="background:#8a8a8a">Card C</div>
        <i class="abs badge" data-id="b0"></i><i class="abs badge two" data-id="b1"></i>
      </div>`;
    const pairs: Array<[string, string]> = [
      ["b0", "c1"],
      ["b1", "c2"],
      ["t0", "c1"],
      ["c0", "c1"],
      ["c1", "c2"]
    ];
    expectStacking(await groundTruth(deckOf(css, body), pairs), [
      "c0",
      "c1",
      "c2",
      "b0",
      "b1",
      "t0"
    ]);
  }, 60_000);

  it("orders a relative card with an absolute child, later positioned siblings and a static block", async () => {
    const css = `
      .rcard { position: relative; margin: 200px 0 0 200px; width: 400px; height: 300px; background: #2f5a50; }
      .chip { left: 300px; top: 200px; width: 200px; height: 200px; background: #c1512f; }
      .later { left: 550px; top: 350px; width: 300px; height: 200px; background: #123456; }
      .plain { margin: -250px 0 0 450px; width: 300px; height: 100px; background: #e6c9b5; }`;
    const body = `<div class="rcard" data-id="card">Relative<i class="abs chip" data-id="chip"></i></div>
      <i class="abs later" data-id="later"></i><div class="plain" data-id="plain">Plain</div>`;
    const pairs: Array<[string, string]> = [
      ["plain", "card"],
      ["card", "chip"],
      ["chip", "later"]
    ];
    expectStacking(await groundTruth(deckOf(css, body), pairs), ["card", "chip", "later", "plain"]);
  }, 60_000);

  it("lifts a z-indexed child of a float into the slide's context", async () => {
    const css = `
      .fl { float: left; width: 300px; height: 200px; margin: 100px 0 0 100px; background: #2f5a50; }
      .zc { left: 200px; top: 150px; width: 200px; height: 120px; z-index: 5; background: #c1512f; }
      .mid { left: 300px; top: 200px; width: 200px; height: 200px; z-index: 1; background: #123456; }`;
    const body = `<div class="fl" data-id="fl">Float<i class="abs zc" data-id="zc"></i></div>
      <i class="abs mid" data-id="mid"></i><p class="abs" style="left:700px;top:600px">After</p>`;
    const pairs: Array<[string, string]> = [
      ["zc", "mid"],
      ["mid", "fl"],
      ["zc", "fl"]
    ];
    expectStacking(await groundTruth(deckOf(css, body), pairs), ["fl", "zc", "mid"]);
  }, 60_000);
});
