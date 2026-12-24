import { createRequire } from "node:module";
import { existsSync, readFileSync } from "node:fs";

import { strFromU8, unzipSync } from "fflate";
import { afterAll, describe, expect, it } from "vitest";

import { buildEditableDeck, exportEditableDeck } from "./artifact-export-pptx-editable.js";
import { stackSlideParts, type SlideLayer } from "./artifact-export-pptx-layers.js";
import { CAPTURE_SCALE } from "./artifact-export-pptx-sources.js";
import { FINISH_ANIMATIONS_SCRIPT } from "../browser-verify/render-page.js";
import { withArtifactPage } from "../browser-verify/render-export.js";
import { disposeAllWarmBrowsers } from "../browser-verify/warm-session.js";
import {
  DECK_LAYER_CSS,
  DECK_SLIDE_LAYER_SCRIPT,
  type DeckSlideLayers
} from "../deck/deck-slide-layer-script.js";
import {
  DECK_SLIDE_TEXT_SCRIPT,
  DECK_TEXT_HIDE_CSS,
  type DeckTextBox
} from "../deck/deck-slide-text-script.js";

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

const DECK = `<!doctype html><html><head><title>Garden plan</title>${STAGE_STYLE}
<style>
  body { margin: 0; font-family: Arial, sans-serif; }
  [data-slide] { background: #f4efe6; color: #1d2b24; }
  .abs { position: absolute; margin: 0; }
  .card { left: 120px; top: 200px; width: 700px; height: 420px; border-radius: 32px;
    background: linear-gradient(#ffffff, #f0e6da); box-shadow: 0 24px 48px rgba(0, 0, 0, 0.25); }
  .card h2 { position: absolute; left: 48px; top: 40px; margin: 0; font: 700 56px/1.1 Arial, sans-serif; }
  .card svg { position: absolute; left: 48px; top: 220px; }
  .pill { left: 900px; top: 240px; padding: 18px 44px; border-radius: 999px; background: #2f5a50;
    color: #ffffff; font: 600 32px/1 Arial, sans-serif; }
  .blob { left: 1100px; top: 420px; }
  .badge { left: 1400px; top: 120px; padding: 16px 30px; background: #c1512f; color: #ffffff;
    font: 700 30px/1 Arial, sans-serif; transform: rotate(-8deg); }
  .lead { left: 900px; top: 130px; font: 400 36px/1.3 Arial, sans-serif; }
  .mark { background: #ffd166; }
  .rule { left: 120px; top: 700px; width: 700px; height: 1px; background: #8a8a8a; }
  .dot { left: 900px; top: 360px; width: 400px; height: 400px; border-radius: 50%; background: #d62828; }
  .glass { left: 1000px; top: 480px; width: 500px; height: 260px; border-radius: 40px;
    background: rgba(255, 255, 255, 0.15); backdrop-filter: blur(12px); }
  .glass p { position: absolute; left: 40px; top: 90px; margin: 0; font: 600 44px/1 Arial, sans-serif; }
</style></head><body>
<div data-deck>
  <section data-slide>
    <div class="abs card"><h2>Spring planting</h2>
      <svg width="64" height="64" viewBox="0 0 64 64"><circle cx="32" cy="32" r="28" fill="#2f5a50"/></svg></div>
    <p class="abs lead">Sow <span class="mark">early beds</span> first.</p>
    <div class="abs pill">Book a call</div>
    <svg class="abs blob" width="300" height="200" viewBox="0 0 300 200"><ellipse cx="150" cy="100" rx="140" ry="90" fill="#e6c9b5"/></svg>
    <div class="abs badge">NEW</div>
    <div class="abs rule"></div>
  </section>
  <section data-slide>
    <div class="abs dot"></div>
    <div class="abs glass"><p>Glass note</p></div>
  </section>
</div>${STAGE_SCRIPT}</body></html>`;

interface Planned {
  plan: DeckSlideLayers;
  boxes: DeckTextBox[];
}

/** The text read and the layer plan of one slide, as the export sees them. */
async function planSlide(html: string, index: number): Promise<Planned | null> {
  return withArtifactPage(html, { width: 1920, height: 1080, scale: 1 }, async (page, load) => {
    await load();
    await page.waitForTimeout(300);
    await page.evaluate(FINISH_ANIMATIONS_SCRIPT);
    await page.emulateMedia({ media: "print" });
    await page.evaluate(DECK_SLIDE_TEXT_SCRIPT);
    await page.addStyleTag({ content: DECK_TEXT_HIDE_CSS });
    await page.addStyleTag({ content: DECK_LAYER_CSS });
    await page.evaluate(DECK_SLIDE_LAYER_SCRIPT);
    const text = (await page.evaluate(`window.__mokunDeckText.slide(${index})`)) as {
      boxes: DeckTextBox[];
    };
    const plan = (await page.evaluate(
      `window.__mokunDeckLayers.slide(${index})`
    )) as DeckSlideLayers;
    return { plan, boxes: text.boxes };
  });
}

const EMU_PER_PX = 12_192_000 / 1920;

const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==",
  "base64"
);

interface Picture {
  png: Uint8Array;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The background and the picture layers (in stacking order) of one slide of an unzipped pptx. */
function slidePictures(
  files: Record<string, Uint8Array>,
  slide: number
): { background: Uint8Array | null; layers: Picture[]; order: string[] } {
  const xml = strFromU8(files[`ppt/slides/slide${slide}.xml`]!);
  const rels = strFromU8(files[`ppt/slides/_rels/slide${slide}.xml.rels`]!);
  const media = (id: string): Uint8Array => {
    const target = new RegExp(`Id="${id}"[^>]*Target="\\.\\./(media/[^"]+)"`).exec(rels)?.[1];
    return files[`ppt/${target}`]!;
  };
  const backgroundId = /<p:bg>[\s\S]*?r:embed="(rId\d+)"/.exec(xml)?.[1];
  const layers = [...xml.matchAll(/<p:pic>[\s\S]*?<\/p:pic>/g)].map((match) => {
    const [, x, y, w, h] = /<a:off x="(\d+)" y="(\d+)"\s*\/>\s*<a:ext cx="(\d+)" cy="(\d+)"/.exec(
      match[0]
    )!;
    return {
      png: media(/r:embed="(rId\d+)"/.exec(match[0])![1]!),
      x: Number(x) / EMU_PER_PX,
      y: Number(y) / EMU_PER_PX,
      w: Number(w) / EMU_PER_PX,
      h: Number(h) / EMU_PER_PX
    };
  });
  const order = [...xml.matchAll(/<p:pic>|<p:sp>[\s\S]*?<\/p:sp>/g)].map((match) =>
    match[0] === "<p:pic>" ? "pic" : (/<a:t>([^<]*)<\/a:t>/.exec(match[0])?.[1] ?? "shape")
  );
  return { background: backgroundId ? media(backgroundId) : null, layers, order };
}

/** RGBA of the pixel of a PNG at a point given in CSS px (the PNG holds CAPTURE_SCALE pixels per CSS px). */
async function pixel(png: Uint8Array, x: number, y: number): Promise<number[]> {
  const { default: sharp } = await import("sharp");
  const { data, info } = await sharp(Buffer.from(png))
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const at = (Math.floor(y * CAPTURE_SCALE) * info.width + Math.floor(x * CAPTURE_SCALE)) * 4;
  return [...data.subarray(at, at + 4)];
}

const near = (actual: number, expected: number, tolerance = 2) =>
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(tolerance);

const unitAt = (plan: DeckSlideLayers, x: number, y: number) =>
  plan.units.find((unit) => Math.abs(unit.x - x) <= 2 && Math.abs(unit.y - y) <= 2);

describe.skipIf(!chromiumAvailable())("layer plan (Chromium)", () => {
  it("makes each painting element a layer: atomic for native-text-free subtrees, own paint around text", async () => {
    const { plan, boxes } = (await planSlide(DECK, 0))!;
    expect(boxes.map((box) => box.paragraphs[0]!.runs.map((run) => run.text).join(""))).toEqual([
      "Spring planting",
      "Sow early beds first.",
      "Book a call"
    ]);
    // card: own paint, rect includes the 24px offset + 48px blur shadow ink
    const card = plan.units.find((unit) => unit.mode === "own" && unit.w > 800)!;
    expect(card.x).toBeLessThanOrEqual(120 - 48);
    expect(card.y).toBeLessThanOrEqual(200 - 24);
    expect(card.x + card.w).toBeGreaterThanOrEqual(820 + 48);
    expect(card.y + card.h).toBeGreaterThanOrEqual(620 + 24 + 48);
    // icon inside the card, inline highlight inside the lead, blob, rotated badge, hairline
    const icon = unitAt(plan, 168, 420)!;
    expect(icon).toMatchObject({ mode: "atomic", w: 64, h: 64 });
    expect(
      plan.units.some((unit) => unit.mode === "atomic" && unit.h === 1 && unit.w === 700)
    ).toBe(true);
    expect(unitAt(plan, 1100, 420)).toMatchObject({ mode: "atomic", w: 300, h: 200 });
    const badge = plan.units.find((unit) => unit.x > 1380 && unit.y < 200)!;
    expect(badge.mode).toBe("atomic");
    const pill = unitAt(plan, 900, 240)!;
    expect(pill.mode).toBe("own");
    const mark = plan.units.find(
      (unit) => unit.mode === "atomic" && unit.x >= 980 && unit.y < 200 && unit !== badge
    )!;
    expect(mark).toBeDefined();
    // paint order: card < its text < its icon; pill < its text
    const key = (index: number) => plan.textKeys[String(index)]!;
    expect(card.key).toBeLessThan(key(0));
    expect(key(0)).toBeLessThan(icon.key);
    expect(mark.key).toBeLessThan(key(1));
    expect(pill.key).toBeLessThan(key(2));
    // containment: the icon and the card's title sit in the card, the pill label in the pill, nothing else is nested
    expect(icon.parent).toBe(card.id);
    expect(plan.textParents).toEqual({ "0": card.id, "2": pill.id });
    expect(plan.units.filter((unit) => unit.parent !== undefined)).toEqual([icon]);
    expect(plan.units.map((unit) => unit.key)).toEqual(
      [...plan.units.map((unit) => unit.key)].sort((a, b) => a - b)
    );
  }, 60_000);

  it("bakes the backdrop into a unit that depends on it", async () => {
    const { plan } = (await planSlide(DECK, 1))!;
    expect(plan.units.map((unit) => [unit.mode, unit.bake])).toEqual([
      ["atomic", false],
      ["own", true]
    ]);
    expect(plan.units[0]!.key).toBeLessThan(plan.units[1]!.key);
    expect(plan.units[1]!.key).toBeLessThan(plan.textKeys["0"]!);
  }, 60_000);
});

describe.skipIf(!chromiumAvailable())("layered pptx (Chromium)", () => {
  it("stacks background, picture layers and text boxes in paint order", async () => {
    const deck = await exportEditableDeck(DECK, { title: "garden" });
    expect(deck?.pictureSlides).toEqual([]);
    const files = unzipSync(new Uint8Array(deck!.body));
    const first = slidePictures(files, 1);
    // card, its title, its icon, highlight (a shape), lead, pill (a shape), its label, blob, badge, hairline (a shape)
    expect(first.order).toEqual([
      "pic",
      "Spring planting",
      "pic",
      "shape",
      "Sow early beds first.",
      "shape",
      "Book a call",
      "pic",
      "pic",
      "shape"
    ]);
    // the background holds the slide's own paint only: no card, shadow, blob or hairline
    const bg = first.background!;
    for (const [x, y] of [
      [400, 400],
      [140, 640],
      [1200, 520],
      [300, 700]
    ] as const) {
      expect(await pixel(bg, x, y)).toEqual([0xf4, 0xef, 0xe6, 255]);
    }
    // the pill is a native capsule filled with the page's colour
    const slideXml = strFromU8(files["ppt/slides/slide1.xml"]!);
    const shapes = [...slideXml.matchAll(/<p:sp>[\s\S]*?<\/p:sp>/g)]
      .map((match) => match[0])
      .filter((shape) => !shape.includes("<a:t>"));
    const pill = shapes.find((shape) => shape.includes('fmla="val 50000"'))!;
    expect(pill).toContain('<a:srgbClr val="2F5A50"/>');
    // the card layer carries the gradient and a soft shadow, transparent far out
    const card = first.layers[0]!;
    expect((await pixel(card.png, 0, 0))[3]).toBe(0);
    const inside = await pixel(card.png, 48 + 20 + 350, 72 + 400);
    expect(inside.slice(0, 3)).not.toEqual([0xf4, 0xef, 0xe6]);
    expect(inside[3]).toBe(255);
    // the hairline keeps its 1px height
    expect(shapes[shapes.length - 1]).toContain('<a:ext cx="4445000" cy="6350"/>');
  }, 90_000);

  it("keeps a backdrop-filter card out of the background, with the backdrop baked into its layer", async () => {
    const deck = await exportEditableDeck(DECK, { title: "garden" });
    const files = unzipSync(new Uint8Array(deck!.body));
    const second = slidePictures(files, 2);
    expect(second.order).toEqual(["shape", "pic", "Glass note"]);
    const bg = second.background!;
    expect(await pixel(bg, 1100, 560)).toEqual([0xf4, 0xef, 0xe6, 255]);
    expect(await pixel(bg, 1200, 600)).toEqual([0xf4, 0xef, 0xe6, 255]);
    const glass = second.layers[0]!;
    near(glass.w, 500, 1);
    near(glass.h, 260, 1);
    // outside the rounded corner: nothing; inside over the red disc: red tinted, opaque
    expect((await pixel(glass.png, 2, 2))[3]).toBe(0);
    const [r, g, b, a] = await pixel(glass.png, 100, 80);
    expect(a).toBe(255);
    expect(r).toBeGreaterThan(190);
    expect(g).toBeLessThan(140);
    expect(b).toBeLessThan(140);
    // over bare slide paint the card is the page color, lightened by its own tint
    const [rr, gg] = await pixel(glass.png, 460, 130);
    expect(rr).toBeGreaterThan(235);
    expect(gg).toBeGreaterThan(230);
  }, 90_000);
});

describe("stackSlideParts", () => {
  const layer = (key: number): SlideLayer => ({
    id: key,
    mode: "atomic",
    image: TINY_PNG,
    x: 0,
    y: 0,
    w: 10,
    h: 10,
    key
  });
  const box = (paintKey?: number): DeckTextBox => ({
    x: 0,
    y: 0,
    w: 10,
    h: 10,
    wrap: false,
    rtl: false,
    indentPx: 0,
    paragraphs: [],
    ...(paintKey === undefined ? {} : { paintKey })
  });

  it("orders by key, puts an unkeyed text box on top and a layer first on a tie", () => {
    const [a, b, c] = [layer(5), layer(20), layer(7)];
    const keyed = box(7);
    const unkeyed = box();
    const parts = stackSlideParts([a, b, c], [unkeyed, keyed]);
    expect(parts).toEqual([
      { layer: a },
      { layer: c },
      { box: keyed },
      { layer: b },
      { box: unkeyed }
    ]);
  });

  it("writes the background as the slide background and the parts in that order", async () => {
    const body = await buildEditableDeck(
      [
        {
          image: TINY_PNG,
          text: { width: 1920, height: 1080, boxes: [box(10)] },
          layers: [layer(5), layer(20)],
          notes: ""
        }
      ],
      "fixture"
    );
    const files = unzipSync(new Uint8Array(body));
    const pictures = slidePictures(files, 1);
    expect(pictures.background).not.toBeNull();
    expect(pictures.layers).toHaveLength(2);
    expect(pictures.order).toEqual(["pic", "shape", "pic"]);
  });
});
