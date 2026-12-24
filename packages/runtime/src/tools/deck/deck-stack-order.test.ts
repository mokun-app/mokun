import { createRequire } from "node:module";
import { existsSync, readFileSync } from "node:fs";

import { afterAll, describe, expect, it } from "vitest";

import { countGroups, groupRuns } from "./deck-group-runs.js";
import { orderByOverlap, type StackEntry } from "./deck-stack-order.js";
import {
  slidePartCard,
  stackSlideParts,
  type SlideLayer,
  type SlidePart
} from "../artifact/artifact-export-pptx-layers.js";
import { FINISH_ANIMATIONS_SCRIPT } from "../browser-verify/render-page.js";
import { withArtifactPage } from "../browser-verify/render-export.js";
import { disposeAllWarmBrowsers } from "../browser-verify/warm-session.js";
import {
  DECK_LAYER_CSS,
  DECK_SLIDE_LAYER_SCRIPT,
  type DeckSlideLayers
} from "./deck-slide-layer-script.js";
import {
  DECK_SLIDE_TEXT_SCRIPT,
  DECK_TEXT_HIDE_CSS,
  type DeckTextBox
} from "./deck-slide-text-script.js";

const at = (x: number, y: number, extra: Partial<StackEntry> = {}): StackEntry => ({
  x,
  y,
  w: 100,
  h: 100,
  ...extra
});

describe("orderByOverlap", () => {
  it("keeps the paint order when every part overlaps the next", () => {
    const stack = [at(0, 0), at(50, 0), at(100, 0), at(150, 0)];
    expect(orderByOverlap(stack)).toEqual([0, 1, 2, 3]);
  });

  it("treats touching frames and zero-area frames as not overlapping", () => {
    const stack = [at(0, 0, { id: 1 }), at(300, 0, { id: 2 }), at(100, 0, { parent: 1 })];
    expect(orderByOverlap(stack)).toEqual([0, 2, 1]);
    const hairline = [at(0, 0), { x: 20, y: 20, w: 0, h: 60 }];
    expect(orderByOverlap(hairline)).toEqual([0, 1]);
  });

  it("closes side-by-side cards whose positioned items paint after both", () => {
    // paint order: card A, its title, card B, its title, A's items, B's items
    const stack = [
      at(0, 0, { id: 1 }),
      at(10, 10, { parent: 1 }),
      at(300, 0, { id: 2 }),
      at(310, 10, { parent: 2 }),
      at(10, 50, { parent: 1 }),
      at(310, 50, { parent: 2 })
    ];
    const order = orderByOverlap(stack);
    expect(order).toEqual([0, 1, 4, 2, 3, 5]);
    const tree = groupRuns(order.map((index) => stack[index]!));
    expect(countGroups(tree)).toBe(2);
    expect(countGroups(groupRuns(stack))).toBe(0);
  });

  it("keeps a later card above the content of an earlier one it covers", () => {
    // B covers A's title; A's top-layer item overlaps B and stays above it
    const stack = [
      at(0, 0, { id: 1 }),
      at(60, 10, { parent: 1 }),
      at(50, 0, { id: 2 }),
      at(60, 10, { parent: 2 }),
      at(70, 20, { parent: 1 })
    ];
    const order = orderByOverlap(stack);
    expect(order).toEqual([0, 1, 2, 3, 4]);
    expect(countGroups(groupRuns(order.map((index) => stack[index]!)))).toBe(1);
  });

  it("nests an inner card's parts inside the outer card's run", () => {
    const stack = [
      at(0, 0, { id: 1 }),
      at(400, 0, { id: 9 }),
      at(10, 10, { id: 2, parent: 1 }),
      at(500, 0, { parent: 9 }),
      at(20, 20, { parent: 2 }),
      at(10, 150, { parent: 1 })
    ];
    const order = orderByOverlap(stack);
    expect(order).toEqual([0, 2, 4, 5, 1, 3]);
    expect(countGroups(groupRuns(order.map((index) => stack[index]!)))).toBe(3);
  });

  it("never lets a part fall below an earlier part it overlaps, whatever the layout", () => {
    let seed = 7;
    const next = (limit: number): number => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return seed % limit;
    };
    for (let round = 0; round < 40; round += 1) {
      const stack: StackEntry[] = Array.from({ length: 30 }, (_, index) => {
        const card = index > 0 && next(3) > 0 ? { parent: next(index) } : {};
        return at(next(500), next(300), { id: index, ...card });
      });
      const order = orderByOverlap(stack);
      expect([...order].sort((a, b) => a - b)).toEqual(stack.map((_, index) => index));
      const rank = new Map(order.map((index, place) => [index, place]));
      for (let low = 0; low < stack.length; low += 1) {
        for (let high = low + 1; high < stack.length; high += 1) {
          const a = stack[low]!;
          const b = stack[high]!;
          const apart = Math.abs(a.x - b.x) >= a.w || Math.abs(a.y - b.y) >= a.h;
          if (!apart) expect(rank.get(low)!).toBeLessThan(rank.get(high)!);
        }
      }
    }
  });

  it("returns a permutation for a parent cycle and an unknown parent", () => {
    const cyclic = [
      at(0, 0, { id: 1, parent: 2 }),
      at(200, 0, { id: 2, parent: 1 }),
      at(400, 0, { parent: 7 })
    ];
    expect([...orderByOverlap(cyclic)].sort()).toEqual([0, 1, 2]);
    expect(orderByOverlap([])).toEqual([]);
  });
});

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
  .card { box-sizing: border-box; width: 600px; height: 400px; padding: 40px; background: #e6c9b5; }
  .card h2 { margin: 0 0 20px; font: 700 44px/1.1 Arial, sans-serif; }
  .card ul { margin: 0; padding: 0; list-style: none; }
  .card li { position: relative; margin: 0 0 12px; }
  ${css}
</style></head><body><div data-deck><section data-slide>${body}</section></div>${STAGE_SCRIPT}</body></html>`;

interface Measured {
  parts: SlidePart[];
  /** data-id → stack index of the part that paints that element. */
  partOf: Record<string, number>;
  /** For every overlapping pair of elements: the ids under the middle of the overlap, topmost first. */
  hits: string[][];
  byKey: SlidePart[];
}

const PLACEHOLDER = Buffer.from("png");

/** The stack the export writes for the first slide, next to the ids the browser reports under each overlap. */
async function measureStack(html: string): Promise<Measured> {
  const read = await withArtifactPage(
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
      const text = (await page.evaluate("window.__mokunDeckText.slide(0)")) as {
        boxes: DeckTextBox[];
      };
      const plan = (await page.evaluate("window.__mokunDeckLayers.slide(0)")) as DeckSlideLayers;
      const elements = (await page.evaluate(`(() => {
        const slide = document.querySelector("[data-deck] > [data-slide]");
        const sr = slide.getBoundingClientRect();
        const items = [...slide.querySelectorAll("[data-id]")].map((el) => {
          const r = el.getBoundingClientRect();
          return { id: el.dataset.id, text: el.textContent.trim(),
            x: r.left - sr.left, y: r.top - sr.top, w: r.width, h: r.height };
        });
        const hits = [];
        for (const a of items) for (const b of items) {
          if (a.id >= b.id) continue;
          const left = Math.max(a.x, b.x), right = Math.min(a.x + a.w, b.x + b.w);
          const top = Math.max(a.y, b.y), bottom = Math.min(a.y + a.h, b.y + b.h);
          if (right <= left || bottom <= top) continue;
          hits.push(document.elementsFromPoint(sr.left + (left + right) / 2, sr.top + (top + bottom) / 2)
            .map((el) => el.dataset && el.dataset.id).filter(Boolean));
        }
        return { items, hits };
      })()`)) as {
        items: Array<{ id: string; text: string; x: number; y: number; w: number; h: number }>;
        hits: string[][];
      };
      return { text, plan, elements };
    }
  );
  const { text, plan, elements } = read!;
  const boxes = text.boxes;
  boxes.forEach((box, index) => {
    box.paintKey = plan.textKeys[String(index)]!;
    const parent = plan.textParents[String(index)];
    if (parent !== undefined) box.parent = parent;
  });
  const layers: SlideLayer[] = plan.units.map((unit) => ({ ...unit, image: PLACEHOLDER }));
  const parts = stackSlideParts(layers, boxes);
  const boxText = (box: DeckTextBox) =>
    box.paragraphs.map((p) => p.runs.map((r) => r.text).join("")).join("");
  const near = (a: number, b: number) => Math.abs(a - b) <= 1;
  const partOf: Record<string, number> = {};
  for (const item of elements.items) {
    const index = parts.findIndex((part) =>
      "layer" in part
        ? near(part.layer.x, item.x) &&
          near(part.layer.y, item.y) &&
          near(part.layer.w, item.w) &&
          near(part.layer.h, item.h)
        : "box" in part && boxText(part.box) === item.text.replace(/\s+/g, " ")
    );
    if (index >= 0) partOf[item.id] = index;
  }
  const keyOf = (part: SlidePart) =>
    "layer" in part ? part.layer.key : "box" in part ? (part.box.paintKey ?? 0) : 0;
  return {
    parts,
    partOf,
    hits: elements.hits,
    byKey: [...parts].sort((a, b) => keyOf(a) - keyOf(b))
  };
}

/** Every overlapping pair of painted elements is stacked the way the browser shows it. */
function expectBrowserOrder(measured: Measured): void {
  let compared = 0;
  for (const hit of measured.hits) {
    const stacked = hit.filter((id) => measured.partOf[id] !== undefined);
    const positions = stacked.map((id) => measured.partOf[id]!);
    expect(positions, `topmost first: ${stacked.join(" > ")}`).toEqual(
      [...positions].sort((a, b) => b - a)
    );
    compared += stacked.length > 1 ? 1 : 0;
  }
  expect(compared).toBeGreaterThan(0);
}

const groupsOf = (parts: readonly SlidePart[]) => countGroups(groupRuns(parts.map(slidePartCard)));

describe.skipIf(!chromiumAvailable())("stack against the browser (Chromium)", () => {
  it("groups side-by-side cards whose positioned list items the browser paints after both", async () => {
    const css = `.row { display: flex; gap: 80px; left: 100px; top: 200px; }
      .row .card { flex: none; }`;
    const body = `<div class="abs row">
        <div class="card" data-id="a"><h2 data-id="at">Seeds</h2>
          <ul><li data-id="a1">Basil trays</li><li data-id="a2">Pea rows</li></ul></div>
        <div class="card" data-id="b"><h2 data-id="bt">Tools</h2>
          <ul><li data-id="b1">Hand fork</li><li data-id="b2">Twine</li></ul></div>
      </div>`;
    const measured = await measureStack(deckOf(css, body));
    expect(groupsOf(measured.byKey)).toBe(0);
    expect(groupsOf(measured.parts)).toBe(2);
    expectBrowserOrder(measured);
  }, 60_000);

  it("keeps an item above the card that covers its own card's title", async () => {
    const css = `.one { left: 100px; top: 200px; } .two { left: 400px; top: 300px; }
      .one li { z-index: 2; }`;
    const body = `<div class="abs card one" data-id="a"><h2 data-id="at">Seeds</h2>
        <ul><li data-id="a1" style="margin-left:300px">Basil trays</li></ul></div>
      <div class="abs card two" data-id="b"><h2 data-id="bt">Tools</h2>
        <ul><li data-id="b1">Hand fork</li></ul></div>`;
    const measured = await measureStack(deckOf(css, body));
    expect(measured.partOf["a1"]).toBeGreaterThan(measured.partOf["b"]!);
    expect(measured.partOf["bt"]).toBeGreaterThan(measured.partOf["at"]!);
    expect(groupsOf(measured.parts)).toBe(1);
    expectBrowserOrder(measured);
  }, 60_000);
});
