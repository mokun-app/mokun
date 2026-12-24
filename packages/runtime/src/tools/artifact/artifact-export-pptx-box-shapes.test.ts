import { createRequire } from "node:module";
import { existsSync, readFileSync } from "node:fs";

import { strFromU8, unzipSync } from "fflate";
import { afterAll, describe, expect, it } from "vitest";

import { boxShapeOf, boxShapeSvg, type BoxShape } from "./artifact-export-pptx-box-shapes.js";
import { exportEditableDeck } from "./artifact-export-pptx-editable.js";
import type { SlideLayer } from "./artifact-export-pptx-layers.js";
import { layerShape } from "./artifact-export-pptx-shapes.js";
import { differingShare, MAX_DIFFERING_SHARE } from "./artifact-export-pptx-sources.js";
import { withRenderPage } from "../browser-verify/render-page.js";
import { disposeAllWarmBrowsers } from "../browser-verify/warm-session.js";
import type { DeckBoxPaint } from "../deck/deck-layer-shape-script.js";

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

const paint = (extra: Partial<DeckBoxPaint> = {}): DeckBoxPaint => ({
  box: { x: 100, y: 50, w: 400, h: 200 },
  radius: { rx: 0, ry: 0 },
  border: null,
  fill: { hex: "2F5A50", alpha: 1 },
  clip: "border-box",
  opacity: 1,
  shadow: false,
  ...extra
});

const shapeOf = (extra: Partial<DeckBoxPaint>): BoxShape => {
  const shape = boxShapeOf(paint(extra));
  if ("refused" in shape) throw new Error(shape.refused);
  return shape;
};

describe("boxShapeOf", () => {
  it("maps a plain box to a rectangle over the border box with a solid fill", () => {
    expect(shapeOf({})).toEqual({
      geometry: { kind: "rect" },
      frame: { x: 100, y: 50, w: 400, h: 200 },
      fill: { color: "2F5A50", transparency: 0 }
    });
  });

  it("insets the path by half the border and takes the corner from the path's radius", () => {
    const shape = shapeOf({
      radius: { rx: 20, ry: 20 },
      border: { width: 4, hex: "C1512F", alpha: 1 }
    });
    expect(shape.frame).toEqual({ x: 102, y: 52, w: 396, h: 196 });
    // (20 - 2) / 196 of the shorter side
    expect(shape.geometry).toEqual({ kind: "roundRect", adj: Math.round((18 / 196) * 100_000) });
    expect(shape.line).toEqual({ color: "C1512F", width: 4, transparency: 0 });
  });

  it("writes a pill as a rounded rectangle at its largest corner and a circle as an ellipse", () => {
    expect(
      shapeOf({ box: { x: 0, y: 0, w: 200, h: 40 }, radius: { rx: 20, ry: 20 } }).geometry
    ).toEqual({ kind: "roundRect", adj: 50_000 });
    expect(
      shapeOf({ box: { x: 0, y: 0, w: 48, h: 48 }, radius: { rx: 24, ry: 24 } }).geometry
    ).toEqual({ kind: "ellipse" });
    expect(
      shapeOf({ box: { x: 0, y: 0, w: 200, h: 100 }, radius: { rx: 100, ry: 50 } }).geometry
    ).toEqual({ kind: "ellipse" });
  });

  it("turns alpha and the opacity chain into transparency of the fill and of the line", () => {
    const shape = shapeOf({
      fill: { hex: "FFFFFF", alpha: 0.5 },
      border: { width: 2, hex: "000000", alpha: 0.8 },
      opacity: 0.5
    });
    expect(shape.fill?.transparency).toBe(75);
    expect(shape.line?.transparency).toBe(60);
  });

  it("keeps the fill under an invisible border: the border box, or the padding box when the background stops there", () => {
    const invisible = { width: 6, hex: "000000", alpha: 0 };
    expect(shapeOf({ border: invisible }).frame).toEqual({ x: 100, y: 50, w: 400, h: 200 });
    expect(shapeOf({ border: invisible }).line).toBeUndefined();
    expect(shapeOf({ border: invisible, clip: "padding-box" }).frame).toEqual({
      x: 106,
      y: 56,
      w: 388,
      h: 188
    });
  });

  it("refuses what has nothing to paint, a border wider than the box and corners that are not circular", () => {
    expect(boxShapeOf(paint({ fill: null }))).toEqual({ refused: "no-paint" });
    expect(
      boxShapeOf(paint({ border: { width: 300, hex: "000000", alpha: 1 }, fill: null }))
    ).toEqual({ refused: "border-width" });
    expect(boxShapeOf(paint({ radius: { rx: 30, ry: 12 } }))).toEqual({ refused: "radius" });
  });
});

describe("boxShapeSvg", () => {
  it("draws the same path with a centred stroke and the same paints", () => {
    const shape = shapeOf({
      radius: { rx: 20, ry: 20 },
      border: { width: 4, hex: "C1512F", alpha: 0.5 },
      fill: { hex: "FFFFFF", alpha: 0.5 }
    });
    const svg = boxShapeSvg(shape, { x: 90, y: 40, w: 420, h: 220 });
    expect(svg).toContain('width="420" height="220" viewBox="0 0 420 220"');
    expect(svg).toContain('x="12" y="12" width="396" height="196"');
    expect(svg).toContain(
      `rx="${Math.round(((shape.geometry as { adj: number }).adj / 100_000) * 196 * 1000) / 1000}"`
    );
    expect(svg).toContain('fill="#FFFFFF" fill-opacity="0.5"');
    expect(svg).toContain('stroke="#C1512F" stroke-width="4" stroke-opacity="0.5"');
  });

  it("draws a circle as an ellipse", () => {
    const svg = boxShapeSvg(
      shapeOf({ box: { x: 10, y: 10, w: 48, h: 48 }, radius: { rx: 24, ry: 24 } }),
      { x: 10, y: 10, w: 48, h: 48 }
    );
    expect(svg).toContain('<ellipse cx="24" cy="24" rx="24" ry="24" fill="#2F5A50"/>');
  });
});

describe("layerShape", () => {
  const layer = (shape: BoxShape): SlideLayer => ({
    id: 0,
    mode: "own",
    image: Buffer.alloc(0),
    shape,
    x: 0,
    y: 0,
    w: 0,
    h: 0,
    key: 0
  });

  it("writes slide inches, the line in points and the corner as a radius in inches", () => {
    const inchPerPx = 40 / 3 / 1920;
    const shape = shapeOf({
      radius: { rx: 20, ry: 20 },
      border: { width: 4, hex: "C1512F", alpha: 1 }
    });
    const { type, options } = layerShape(layer(shape), inchPerPx, "Shape 1");
    expect(type).toBe("roundRect");
    expect(options).toMatchObject({
      objectName: "Shape 1",
      fill: { color: "2F5A50" },
      line: { color: "C1512F", width: 2 }
    });
    expect(options.x).toBeCloseTo(102 * inchPerPx, 5);
    expect(options.rectRadius).toBeCloseTo((18 / 196) * 196 * inchPerPx, 5);
  });

  it("states an outline-free shape explicitly", () => {
    expect(layerShape(layer(shapeOf({})), 0.01, "Shape 2").options.line).toEqual({ type: "none" });
  });
});

const STAGE = readFileSync(
  new URL("../../../design-pack/parts/deck-stage.html", import.meta.url),
  "utf8"
);
const STAGE_STYLE = /<style data-deck-stage>[\s\S]*?<\/style>/.exec(STAGE)![0];
const STAGE_SCRIPT = /<script data-deck-stage>[\s\S]*?<\/script>/.exec(STAGE)![0];
const EMU_PER_PX = 12_192_000 / 1920;

const CARD_LOOK = `left:500px;top:480px;width:340px;height:170px;box-sizing:border-box;border-radius:20px;
  background:#c1512f;border:14px solid #2f5a50;opacity:.5`;
const VEIL_LOOK = `left:900px;top:480px;width:340px;height:170px;border-radius:20px;background:#c1512f;opacity:.5`;

const DECK = `<!doctype html><html><head><title>Orchard day</title>${STAGE_STYLE}
<style>
  body { margin: 0; font-family: Arial, sans-serif; }
  [data-slide] { background: #f4efe6; color: #1d2b24; }
  .abs { position: absolute; margin: 0; }
  .card { left: 100px; top: 100px; width: 520px; height: 260px; border-radius: 28px; background: #ffffff;
    box-shadow: 0 14px 34px rgba(0, 0, 0, 0.2); }
  .card h3 { position: absolute; left: 30px; top: 30px; margin: 0; font: 700 40px/1 Arial, sans-serif; }
  .pill { left: 720px; top: 100px; padding: 14px 40px; border-radius: 999px; background: #2f5a50;
    color: #ffffff; font: 600 30px/1 Arial, sans-serif; }
  .dot { left: 720px; top: 220px; width: 48px; height: 48px; border-radius: 50%; background: #c1512f; }
  .rule { left: 100px; top: 420px; width: 700px; height: 1px; background: #8a8a8a; }
  .frame { left: 100px; top: 480px; width: 340px; height: 170px; box-sizing: border-box; border-radius: 20px;
    background: rgba(47, 90, 80, 0.15); border: 4px solid #2f5a50; padding: 20px; font: 600 30px/1 Arial, sans-serif; }
  .faded { ${CARD_LOOK}; padding: 20px; font: 600 30px/1 Arial, sans-serif; }
  .veil { ${VEIL_LOOK}; padding: 20px; font: 600 30px/1 Arial, sans-serif; }
  .gradient { left: 1300px; top: 480px; width: 340px; height: 170px; border-radius: 20px; padding: 20px;
    background: linear-gradient(#ffffff, #e6c9b5); font: 600 30px/1 Arial, sans-serif; }
  .dashed { left: 100px; top: 720px; width: 340px; height: 170px; box-sizing: border-box; padding: 20px;
    border: 4px dashed #2f5a50; font: 600 30px/1 Arial, sans-serif; }
  .glow { left: 1300px; top: 720px; width: 340px; height: 170px; box-sizing: border-box; border-radius: 20px;
    background: #102a43; border: 14px solid rgba(255, 255, 255, 0.5); padding: 20px; font: 600 30px/1 Arial, sans-serif; }
  .tilted { left: 500px; top: 720px; width: 340px; height: 170px; padding: 20px; background: #e6c9b5;
    transform: rotate(6deg); font: 600 30px/1 Arial, sans-serif; }
  .spin { left: 1150px; top: 720px; width: 100px; height: 100px; background: #e6c9b5; transform: rotate(6deg); }
  .chip { left: 900px; top: 720px; display: block; width: 200px; height: 60px; border-radius: 12px; background: #1d6fb8; }
</style></head><body>
<div data-deck>
  <section data-slide>
    <div class="abs card"><h3>Harvest</h3></div>
    <div class="abs pill">Book now</div>
    <div class="abs dot"></div>
    <div class="abs rule"></div>
    <div class="abs frame">Frame</div>
    <div class="abs faded">Faded</div>
    <div class="abs veil">Veil</div>
    <div class="abs gradient">Gradient</div>
    <div class="abs dashed">Dashed</div>
    <div class="abs glow">Glow</div>
    <div class="abs tilted">Tilted</div>
    <div class="abs spin"></div>
    <a class="abs chip" href="https://example.test/go" aria-label="Open the guide"></a>
  </section>
</div>${STAGE_SCRIPT}</body></html>`;

interface Native {
  name: string;
  geometry: string;
  adj?: number;
  fill?: string;
  fillAlpha?: number;
  lineWidth?: number;
  lineColor?: string;
  noLine: boolean;
  frame: { x: number; y: number; w: number; h: number };
  xml: string;
}

/** The shapes of a slide that carry no text, in document order, as PowerPoint would read them. */
function nativesOf(xml: string): Native[] {
  return [...xml.matchAll(/<p:sp>[\s\S]*?<\/p:sp>/g)]
    .map((match) => match[0])
    .filter((shape) => !shape.includes("<a:t>"))
    .map((shape) => {
      const [, x, y, w, h] =
        /<a:off x="(-?\d+)" y="(-?\d+)"\s*\/>\s*<a:ext cx="(\d+)" cy="(\d+)"/.exec(shape)!;
      const fill =
        /<\/a:prstGeom><a:solidFill><a:srgbClr val="([0-9A-F]{6})"(?:\/>|>([\s\S]*?)<\/a:srgbClr>)/.exec(
          shape
        );
      const line = /<a:ln w="(\d+)">[\s\S]*?<a:srgbClr val="([0-9A-F]{6})"/.exec(shape);
      const alpha = fill?.[2] ? /<a:alpha val="(\d+)"/.exec(fill[2])?.[1] : undefined;
      return {
        name: /name="([^"]*)"/.exec(shape)![1]!,
        geometry: /prst="(\w+)"/.exec(shape)![1]!,
        ...(/fmla="val (\d+)"/.exec(shape)
          ? { adj: Number(/fmla="val (\d+)"/.exec(shape)![1]) }
          : {}),
        ...(fill ? { fill: fill[1]! } : {}),
        ...(alpha ? { fillAlpha: Number(alpha) } : {}),
        ...(line ? { lineWidth: Number(line[1]), lineColor: line[2]! } : {}),
        noLine: shape.includes("<a:ln><a:noFill/></a:ln>"),
        frame: {
          x: Number(x) / EMU_PER_PX,
          y: Number(y) / EMU_PER_PX,
          w: Number(w) / EMU_PER_PX,
          h: Number(h) / EMU_PER_PX
        },
        xml: shape
      };
    });
}

const near = (actual: number, expected: number, tolerance = 0.05) =>
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(tolerance);

/** A fragment on a transparent page, cut to `unit`, at the capture scale. */
async function shoot(
  fragment: string,
  unit: { x: number; y: number; w: number; h: number }
): Promise<Buffer> {
  const png = await withRenderPage(
    { deviceScaleFactor: 2, width: 1920, height: 1080 },
    async (page) => {
      await page.setContent(
        `<!doctype html><body style="margin:0;background:transparent">${fragment}</body>`
      );
      return page.screenshot({
        type: "png",
        omitBackground: true,
        clip: { x: unit.x, y: unit.y, width: unit.w, height: unit.h }
      });
    }
  );
  return png!;
}

describe.skipIf(!chromiumAvailable())("native shapes for CSS boxes (Chromium)", () => {
  let xml: string;
  let files: Record<string, Uint8Array>;
  let deckBoxes: { native: number; kept: Record<string, number> };
  let natives: Native[];

  const exported = async () => {
    if (xml !== undefined) return;
    const deck = await exportEditableDeck(DECK, { title: "orchard" });
    files = unzipSync(new Uint8Array(deck!.body));
    xml = strFromU8(files["ppt/slides/slide1.xml"]!);
    deckBoxes = deck!.boxShapes;
    natives = nativesOf(xml);
  };

  it("writes the card, pill, dot, rule, bordered, faded and veiled cards and the chip as native shapes and keeps the rest pictures", async () => {
    await exported();
    expect(deckBoxes.native).toBe(8);
    expect(deckBoxes.kept).toEqual({
      "background-image": 1,
      "border-style": 1,
      content: 1,
      transform: 1,
      differs: 1
    });
    expect(natives.map((shape) => [shape.name, shape.geometry])).toEqual([
      ["Shape 1", "roundRect"],
      ["Shape 2", "roundRect"],
      ["Shape 3", "ellipse"],
      ["Shape 4", "rect"],
      ["Shape 5", "roundRect"],
      ["Shape 6", "roundRect"],
      ["Shape 7", "roundRect"],
      ["Shape 8", "roundRect"]
    ]);
  }, 120_000);

  it("maps the white card to a recolourable roundRect without an outline", async () => {
    await exported();
    const [card] = natives;
    expect(card).toMatchObject({ fill: "FFFFFF", noLine: true });
    expect(card!.adj).toBeGreaterThanOrEqual(Math.round((28 / 260) * 100_000) - 5);
    expect(card!.adj).toBeLessThanOrEqual(Math.round((28 / 260) * 100_000) + 5);
    near(card!.frame.x, 100, 0.01);
    near(card!.frame.w, 520, 0.01);
    near(card!.frame.h, 260, 0.01);
  });

  it("puts the card's shadow picture directly below its shape inside the card's group, text above", async () => {
    await exported();
    const group = /<p:grpSp>[\s\S]*?<\/p:grpSp>/.exec(xml)![0];
    const order = [...group.matchAll(/<p:(pic|sp)>[\s\S]*?name="([^"]*)"/g)].map((m) => m[2]);
    expect(order).toEqual(["Picture 1", "Shape 1", "Text 1"]);
    const shadow = /<p:pic>[\s\S]*?<\/p:pic>/.exec(group)![0];
    expect(shadow).toContain("adec:decorative");
    // the picture reaches past the shape on every side: the blur and the offset
    const frame = (part: string) =>
      /<a:off x="(-?\d+)" y="(-?\d+)"\s*\/>\s*<a:ext cx="(\d+)" cy="(\d+)"/
        .exec(part)!
        .slice(1)
        .map(Number);
    const [px, py, pw, ph] = frame(shadow);
    const [sx, sy, sw, sh] = frame(natives[0]!.xml);
    expect(px!).toBeLessThan(sx!);
    expect(py!).toBeLessThan(sy!);
    expect(px! + pw!).toBeGreaterThan(sx! + sw!);
    expect(py! + ph!).toBeGreaterThan(sy! + sh!);
  });

  it("writes the pill at the largest corner, the dot as an ellipse and the 1 px rule at its height", async () => {
    await exported();
    const [, pill, dot, rule] = natives;
    expect(pill).toMatchObject({ fill: "2F5A50", adj: 50000 });
    expect(dot).toMatchObject({ fill: "C1512F" });
    near(dot!.frame.w, 48, 0.01);
    near(dot!.frame.h, 48, 0.01);
    expect(rule).toMatchObject({ fill: "8A8A8A" });
    near(rule!.frame.h, 1, 0.01);
    near(rule!.frame.w, 700, 0.01);
  });

  it("insets the path by half the border and keeps the fill's alpha and the line in points", async () => {
    await exported();
    const frame = natives[4]!;
    near(frame.frame.x, 102, 0.01);
    near(frame.frame.w, 336, 0.01);
    near(frame.frame.h, 166, 0.01);
    expect(frame.lineColor).toBe("2F5A50");
    // 4 px at 2 pt per 4 px
    expect(frame.lineWidth).toBe(25_400);
    expect(frame.fill).toBe("2F5A50");
    near(frame.fillAlpha!, 15_000, 400);
    expect(frame.xml).toContain('<a:miter lim="800000"/>');
    expect(frame.adj).toBeGreaterThanOrEqual(Math.round((18 / 166) * 100_000) - 5);
    expect(frame.adj).toBeLessThanOrEqual(Math.round((18 / 166) * 100_000) + 5);
  });

  it("turns element opacity into transparency", async () => {
    await exported();
    const veil = natives[6]!;
    expect(veil.fill).toBe("C1512F");
    near(veil.fillAlpha!, 50_000, 400);
  });

  it("decides each card where fill and border overlap by the pixels: the shape stays where it matches the page", async () => {
    await exported();
    const cards = [
      {
        look: CARD_LOOK,
        paint: paint({
          box: { x: 500, y: 480, w: 340, h: 170 },
          radius: { rx: 20, ry: 20 },
          fill: { hex: "C1512F", alpha: 1 },
          border: { width: 14, hex: "2F5A50", alpha: 1 },
          opacity: 0.5
        })
      },
      {
        look: `left:1300px;top:720px;width:340px;height:170px;box-sizing:border-box;border-radius:20px;background:#102a43;border:14px solid rgba(255,255,255,.5)`,
        paint: paint({
          box: { x: 1300, y: 720, w: 340, h: 170 },
          radius: { rx: 20, ry: 20 },
          fill: { hex: "102A43", alpha: 1 },
          border: { width: 14, hex: "FFFFFF", alpha: 0.5 }
        })
      }
    ];
    const decisions: boolean[] = [];
    const written: boolean[] = [];
    for (const { look, paint: box } of cards) {
      const unit = { x: box.box.x - 40, y: box.box.y - 40, w: 420, h: 250 };
      const capture = await shoot(`<div style="position:absolute;${look}"></div>`, unit);
      const drawn = await shoot(
        `<div style="position:absolute;left:${unit.x}px;top:${unit.y}px">${boxShapeSvg(shapeOf(box), unit)}</div>`,
        unit
      );
      decisions.push((await differingShare(capture, drawn)) <= MAX_DIFFERING_SHARE);
      written.push(natives.some((shape) => Math.abs(shape.frame.x - (box.box.x + 7)) < 0.01));
    }
    expect(written).toEqual(decisions);
    // a translucent border over a dark fill is far from what PowerPoint would draw; opacity over an opaque border is within the step
    expect(decisions).toEqual([true, false]);
  });

  it("keeps the gradient, dashed, rotated and refused cards pictures and carries the link on the chip", async () => {
    await exported();
    const pictures = [...xml.matchAll(/<p:pic>[\s\S]*?<\/p:pic>/g)].map((match) => match[0]);
    // shadow, gradient card, dashed card, glow card, rotated card (its text is not native: a picture of both), rotated box
    expect(pictures).toHaveLength(6);
    const chip = natives[7]!;
    expect(chip.fill).toBe("1D6FB8");
    expect(chip.xml).toContain("<a:hlinkClick");
    expect(chip.xml).toContain('descr="Open the guide"');
    expect(chip.xml).not.toContain("adec:decorative");
  });
});

describe.skipIf(!chromiumAvailable())("native shapes in layouts (Chromium)", () => {
  it("moves a plain repeated bar into the layout as a shape and keeps it off the slides", async () => {
    const slide = (title: string) =>
      `<section data-slide><div class="band"></div><h2>${title}</h2></section>`;
    const html = `<!doctype html><html><head><title>Bars</title>${STAGE_STYLE}
<style>
  body { margin: 0; font-family: Arial, sans-serif; }
  [data-slide] { background: #f4efe6; }
  .band { position: absolute; left: 80px; top: 40px; width: 600px; height: 24px; background: #2f5a50;
    border-radius: 12px; }
  h2 { position: absolute; left: 160px; top: 400px; margin: 0; font: 700 64px Arial; }
</style></head><body>
<div data-deck>${slide("One")}${slide("Two")}${slide("Three")}</div>${STAGE_SCRIPT}</body></html>`;
    const deck = await exportEditableDeck(html, { title: "bars" });
    const files = unzipSync(new Uint8Array(deck!.body));
    const layout = Object.keys(files).find(
      (name) =>
        /^ppt\/slideLayouts\/slideLayout\d+\.xml$/.test(name) &&
        strFromU8(files[name]!).includes('name="Shape 1"')
    );
    expect(layout).toBeDefined();
    const part = strFromU8(files[layout!]!);
    expect(part).toContain('prst="roundRect"');
    expect(part).toContain('<a:srgbClr val="2F5A50"/>');
    expect(part).toContain("adec:decorative");
    for (const number of [1, 2, 3]) {
      const text = strFromU8(files[`ppt/slides/slide${number}.xml`]!);
      expect(text).not.toContain('name="Shape 1"');
      expect(text).toContain("<a:t>");
    }
  }, 120_000);
});
