import { createRequire } from "node:module";
import { existsSync, readFileSync } from "node:fs";

import { strFromU8, unzipSync } from "fflate";
import { afterAll, describe, expect, it } from "vitest";

import { exportEditableDeck } from "./artifact-export-pptx-editable.js";
import type { SlideLayer, SlidePart } from "./artifact-export-pptx-layers.js";
import { planMasters, type MasterSlide } from "./artifact-export-pptx-masters.js";
import { withRenderPage } from "../browser-verify/render-page.js";
import { disposeAllWarmBrowsers } from "../browser-verify/warm-session.js";
import type { DeckTextBox } from "../deck/deck-slide-text-script.js";

const layer = (
  picture: string,
  x: number,
  y: number,
  extra: Partial<SlideLayer> = {}
): SlidePart => ({
  layer: {
    id: 0,
    mode: "atomic",
    image: Buffer.from(picture),
    x,
    y,
    w: 100,
    h: 40,
    key: 0,
    ...extra
  }
});

const box = (text: string, x: number, y: number, extra: Partial<DeckTextBox> = {}): SlidePart => ({
  box: {
    x,
    y,
    w: 200,
    h: 30,
    wrap: false,
    rtl: false,
    indentPx: 0,
    paragraphs: [
      {
        runs: [
          {
            text,
            font: "Arial",
            sizePx: 20,
            bold: false,
            italic: false,
            color: "112233",
            alpha: 1
          }
        ],
        align: "left",
        lineHeightPx: 24,
        spaceBeforePx: 0,
        level: 0
      }
    ],
    ...extra
  } as DeckTextBox
});

const slide = (background: string, ...parts: SlidePart[]): MasterSlide => ({
  image: Buffer.from(background),
  parts
});

describe("planMasters", () => {
  it("moves a layer that repeats by picture and rect, and keeps one that differs in either", () => {
    const plan = planMasters([
      slide("a", layer("logo", 10, 10), layer("chip", 300, 10)),
      slide("b", layer("logo", 10, 10), layer("chip", 301, 10)),
      slide("c", layer("other", 10, 10), layer("chip", 300, 10))
    ]);
    expect(plan.slides.map((entry) => entry.moved)).toEqual([
      [true, true],
      [true, false],
      [false, true]
    ]);
  });

  it("moves a text box that repeats in every run, style and frame, not one that changes a word or its place", () => {
    const plan = planMasters([
      slide("a", box("Field notes", 10, 10), box("Page one", 10, 500)),
      slide("b", box("Field notes", 10, 10), box("Page two", 10, 500)),
      slide("c", box("Field notes", 11, 10), box("Page one", 10, 500))
    ]);
    expect(plan.slides.map((entry) => entry.moved)).toEqual([
      [true, true],
      [true, false],
      [false, true]
    ]);
  });

  it("ignores where the browser painted a part, only what it is and where", () => {
    const plan = planMasters([
      slide("a", layer("logo", 10, 10, { key: 3 })),
      slide("b", layer("logo", 10, 10, { key: 40 }))
    ]);
    expect(plan.layouts).toHaveLength(1);
    expect(plan.slides.map((entry) => entry.moved)).toEqual([[true], [true]]);
  });

  it("keeps a part on every slide when one occurrence has an overlapping part below it", () => {
    const panel = layer("panel", 0, 0, { w: 400, h: 300 });
    const plan = planMasters([
      slide("a", layer("logo", 10, 10)),
      slide("b", panel, layer("logo", 10, 10)),
      slide("c", layer("logo", 10, 10))
    ]);
    expect(plan.slides.map((entry) => entry.moved)).toEqual([[false], [false, false], [false]]);
    expect(plan.layouts.every((layout) => layout.parts.length === 0)).toBe(true);
  });

  it("lets a part below move too when it repeats and moves with its upper partner", () => {
    const base = layer("rule", 0, 0, { w: 300, h: 20 });
    const plan = planMasters([
      slide("a", base, box("Header", 10, 5)),
      slide("b", base, box("Header", 10, 5))
    ]);
    expect(plan.slides.map((entry) => entry.moved)).toEqual([
      [true, true],
      [true, true]
    ]);
    expect(plan.layouts[0]!.parts).toHaveLength(2);
    expect("layer" in plan.layouts[0]!.parts[0]!).toBe(true);
  });

  it("does not move a part under a part that stays, even when that part has no frame overlap elsewhere", () => {
    const plan = planMasters([
      slide("a", layer("under", 0, 0, { w: 50, h: 50 }), layer("logo", 10, 10)),
      slide("b", layer("under-2", 0, 0, { w: 50, h: 50 }), layer("logo", 10, 10))
    ]);
    expect(plan.slides.map((entry) => entry.moved)).toEqual([
      [false, false],
      [false, false]
    ]);
  });

  it("moves a part past a part below it that only touches its frame", () => {
    const plan = planMasters([
      slide("a", layer("side", 0, 0), layer("logo", 100, 0)),
      slide("b", layer("side-2", 0, 0), layer("logo", 100, 0))
    ]);
    expect(plan.slides.map((entry) => entry.moved)).toEqual([
      [false, true],
      [false, true]
    ]);
  });

  it("never moves a member of a card nor the head of a card with members", () => {
    const card = (id: number, parent?: number) => ({
      id,
      mode: "own" as const,
      ...(parent === undefined ? {} : { parent })
    });
    const stack = [
      layer("tile", 500, 500, card(1)),
      box("Caption", 510, 510, { parent: 1 }),
      layer("seal", 900, 500, card(2))
    ];
    const plan = planMasters([slide("a", ...stack), slide("b", ...stack)]);
    expect(plan.slides.map((entry) => entry.moved)).toEqual([
      [false, false, true],
      [false, false, true]
    ]);
  });

  it("tells identical parts on one slide apart, and moves the same count everywhere", () => {
    const dot = layer("dot", 5, 5);
    const plan = planMasters([slide("a", dot, dot), slide("b", dot)]);
    expect(plan.slides.map((entry) => entry.moved)).toEqual([[true, false], [true]]);
  });

  it("moves a part that is on more than half of the slides and keeps one that is not", () => {
    const plan = (carrying: number) =>
      planMasters(
        ["a", "b", "c", "d", "e"].map((name, index) =>
          index < carrying ? slide(name, layer("logo", 0, 0)) : slide(name)
        )
      ).slides.map((entry) => entry.moved);
    expect(plan(2)).toEqual([[false], [false], [], [], []]);
    expect(plan(3)).toEqual([[true], [true], [true], [], []]);
    expect(planMasters([slide("a", layer("logo", 0, 0)), slide("b")]).layouts).toEqual([]);
  });

  it("gives slides with the same moved parts and background one layout, others their own", () => {
    const plan = planMasters([
      slide("bg", layer("logo", 0, 0), box("Notes", 0, 90)),
      slide("bg", layer("logo", 0, 0), box("Notes", 0, 90)),
      slide("bg", layer("logo", 0, 0), box("Notes", 0, 90)),
      slide("bg", layer("logo", 0, 0), box("Report", 0, 90)),
      slide("bg", layer("logo", 0, 0), box("Report", 0, 90))
    ]);
    expect(plan.slides.map((entry) => entry.layout)).toEqual([0, 0, 0, 1, 1]);
    expect(plan.layouts.map((layout) => layout.parts.length)).toEqual([2, 1]);
    expect(plan.slides[3]!.moved).toEqual([true, false]);
  });

  it("shares a background that repeats on two slides, however many there are", () => {
    const plan = planMasters(["same", "same", "x", "y", "z"].map((name) => slide(name)));
    expect(plan.slides.map((entry) => entry.layout)).toEqual([
      0,
      0,
      undefined,
      undefined,
      undefined
    ]);
    expect(plan.layouts[0]!.background?.toString()).toBe("same");
    expect(plan.layouts[0]!.parts).toEqual([]);
  });

  it("keeps a slide with a unique background in a layout of its moved parts only", () => {
    const plan = planMasters([
      slide("one", layer("logo", 0, 0)),
      slide("two", layer("logo", 0, 0))
    ]);
    expect(plan.layouts).toHaveLength(1);
    expect(plan.layouts[0]!.background).toBeUndefined();
    expect(plan.layouts[0]!.parts).toHaveLength(1);
  });

  it("plans nothing for no slides and for one slide", () => {
    expect(planMasters([])).toEqual({ layouts: [], slides: [] });
    expect(planMasters([slide("a", layer("logo", 0, 0))]).layouts).toEqual([]);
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

const LOGO = `<svg class="logo" width="64" height="64" viewBox="0 0 64 64"><circle cx="32" cy="32" r="28" fill="#2f5a50"/></svg>`;

/** Four slides: logo and header on 1-3, another header on 4; slide 2 optionally covers the logo's corner first. */
const deckOf = (coverLogoOnSlide2: boolean) => `<!doctype html><html><head>${STAGE_STYLE}
<style>
  body { margin: 0; font-family: Arial, sans-serif; }
  [data-slide] { background: #f4efe6; color: #1d2b24; }
  .logo { position: absolute; left: 80px; top: 50px; }
  .head { position: absolute; left: 170px; top: 62px; margin: 0; font: 600 30px/1 Arial, sans-serif; }
  .body { position: absolute; left: 160px; top: 400px; margin: 0; font: 400 40px/1.2 Arial, sans-serif; }
  .cover { position: absolute; left: 0; top: 0; width: 120px; height: 90px; background: #c1512f; }
</style></head><body><div data-deck>
  <section data-slide>${LOGO}<p class="head">Field notes</p><p class="body">Sowing plan</p></section>
  <section data-slide>${coverLogoOnSlide2 ? '<div class="cover"></div>' : ""}${LOGO}<p class="head">Field notes</p><p class="body">Watering rota</p></section>
  <section data-slide>${LOGO}<p class="head">Field notes</p><p class="body">Harvest log</p></section>
  <section data-slide><p class="head">Annual report</p><p class="body">Closing words</p></section>
</div>${STAGE_SCRIPT}</body></html>`;

/** Whether every XML part parses as XML, decided by the render page's parser. */
async function wellFormed(files: Record<string, Uint8Array>): Promise<string[]> {
  const parts = Object.entries(files)
    .filter(([name]) => /\.(?:xml|rels)$/.test(name))
    .map(([name, bytes]) => [name, strFromU8(bytes)]);
  return withRenderPage({ javaScript: true }, (page) =>
    page.evaluate(
      `(${JSON.stringify(parts)}).filter(([, text]) =>
        new DOMParser().parseFromString(text, "application/xml").querySelector("parsererror"))
        .map(([name]) => name)`
    )
  ) as Promise<string[]>;
}

const layoutOf = (files: Record<string, Uint8Array>, slide: number): string => {
  const rels = strFromU8(files[`ppt/slides/_rels/slide${slide}.xml.rels`]!);
  return /slideLayouts\/(slideLayout\d+\.xml)/.exec(rels)![1]!;
};
const shapeNames = (xml: string): string[] =>
  [...xml.matchAll(/<p:cNvPr id="\d+" name="([^"]*)"/g)].map((match) => match[1]!).slice(1);

describe.skipIf(!chromiumAvailable())("layouts in the exported deck (Chromium)", () => {
  it("writes the logo, the repeated header and the shared background once, in a layout", async () => {
    const deck = await exportEditableDeck(deckOf(false), { title: "garden" });
    expect(deck?.pictureSlides).toEqual([]);
    const files = unzipSync(new Uint8Array(deck!.body));
    expect(await wellFormed(files)).toEqual([]);

    const shared = layoutOf(files, 1);
    expect([layoutOf(files, 2), layoutOf(files, 3)]).toEqual([shared, shared]);
    const layout = strFromU8(files[`ppt/slideLayouts/${shared}`]!);
    expect(layout).toContain('<p:cSld name="Layout 1">');
    expect(layout).toContain("<p:pic>");
    expect(layout).toContain("<a:t>Field notes</a:t>");
    expect(layout).toMatch(/<p:bg>[\s\S]*r:embed=/);
    expect(shapeNames(layout)).toEqual(["Picture 1", "Text 1"]);

    for (const number of [1, 2, 3]) {
      const slide = strFromU8(files[`ppt/slides/slide${number}.xml`]!);
      expect(slide).not.toContain("<p:bg>");
      expect(slide).not.toContain("<p:pic>");
      expect(slide).not.toContain("Field notes");
      expect(shapeNames(slide)).toEqual(["Text 1"]);
    }
    expect(strFromU8(files["ppt/slides/slide1.xml"]!)).toContain("<a:t>Sowing plan</a:t>");

    const other = layoutOf(files, 4);
    expect(other).not.toBe(shared);
    const fourth = strFromU8(files["ppt/slides/slide4.xml"]!);
    expect(fourth).toContain("<a:t>Annual report</a:t>");
    expect(fourth).not.toContain("<p:bg>");
    const rest = strFromU8(files[`ppt/slideLayouts/${other}`]!);
    expect(rest).toContain('<p:cSld name="Layout 2">');
    expect(rest).toMatch(/<p:bg>[\s\S]*r:embed=/);
    expect(rest).not.toContain("<p:pic>");

    for (const name of Object.keys(files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))) {
      const ids = shapeIds(strFromU8(files[name]!));
      expect(new Set(ids).size).toBe(ids.length);
    }
    const ids = shapeIds(layout);
    expect(new Set(ids).size).toBe(ids.length);
  }, 90_000);

  it("keeps the logo on every slide when one slide paints something over it first, and still moves the header", async () => {
    const deck = await exportEditableDeck(deckOf(true), { title: "garden" });
    const files = unzipSync(new Uint8Array(deck!.body));
    expect(await wellFormed(files)).toEqual([]);
    const shared = layoutOf(files, 1);
    const layout = strFromU8(files[`ppt/slideLayouts/${shared}`]!);
    expect(layout).toContain("<a:t>Field notes</a:t>");
    expect(layout).not.toContain("<p:pic>");
    for (const number of [1, 2, 3]) {
      const slide = strFromU8(files[`ppt/slides/slide${number}.xml`]!);
      expect(slide).toContain("<p:pic>");
      expect(slide).not.toContain("Field notes");
    }
    // the cover (a native shape) is below the logo on slide 2 only
    expect(shapeNames(strFromU8(files["ppt/slides/slide2.xml"]!))).toEqual([
      "Shape 1",
      "Picture 1",
      "Text 1"
    ]);
    expect(shapeNames(strFromU8(files["ppt/slides/slide1.xml"]!))).toEqual(["Picture 1", "Text 1"]);
  }, 90_000);
});

const shapeIds = (xml: string): string[] =>
  [...xml.matchAll(/<p:cNvPr id="(\d+)"/g)].map((match) => match[1]!);
