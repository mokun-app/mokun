import { createRequire } from "node:module";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { strFromU8, unzipSync } from "fflate";
import { afterAll, describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { exportHtmlArtifact } from "./artifact-export.js";
import { buildEditableDeck, exportEditableDeck } from "./artifact-export-pptx-editable.js";
import { withRenderPage } from "../browser-verify/render-page.js";
import type { DeckSlideText, DeckTextBox } from "../deck/deck-slide-text-script.js";
import { disposeAllWarmBrowsers } from "../browser-verify/warm-session.js";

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

const DECK = `<!doctype html><html><head><title>Harbor update</title>${STAGE_STYLE}
<style>
  body { margin: 0; font-family: Georgia, serif; }
  [data-slide] { background: #102a43; color: #f0f4f8; }
  h1 { position: absolute; left: 160px; top: 120px; width: 1200px; margin: 0;
       font: 700 72px/1.1 Georgia, serif; color: #ffd166; }
  p.lead { position: absolute; left: 160px; top: 300px; width: 900px; margin: 0;
       font: 400 36px/1.4 Arial, sans-serif; }
  ul { position: absolute; left: 160px; top: 300px; width: 900px; margin: 0; padding-left: 48px;
       font: 400 40px/1.3 Arial, sans-serif; }
  li { margin-bottom: 16px; }
  .bar { position: absolute; left: 160px; top: 700px; width: 600px; height: 24px; background: #ef476f; }
  .tag { position: absolute; right: 160px; bottom: 80px; font: 600 28px/1 Arial, sans-serif;
         letter-spacing: 2px; text-transform: uppercase; text-align: right; }
</style></head><body>
<div data-deck>
  <section data-slide>
    <h1>Harbor quarterly update</h1>
    <p class="lead">Shipments grew <b>twelve percent</b> while delays fell.</p>
    <div class="bar"></div>
    <aside data-notes><p>Welcome everyone.</p><p>Mention the new crane.</p></aside>
  </section>
  <section data-slide>
    <h1>Priorities</h1>
    <ul><li>Finish the east quay</li><li>Hire two pilots</li><li>Review tariffs</li></ul>
    <span class="tag">Draft only</span>
  </section>
  <section data-slide>
    <h1 style="transform: rotate(-4deg)">Tilted headline</h1>
  </section>
</div>${STAGE_SCRIPT}</body></html>`;

interface Placed {
  strings: string[];
  x: number;
  y: number;
  w: number;
}

const EMU_PER_PX = 12_192_000 / 1920;

function textBoxes(xml: string): Placed[] {
  return [...xml.matchAll(/<p:sp>[\s\S]*?<\/p:sp>/g)].flatMap((match) => {
    const shape = match[0];
    const off = /<a:off x="(\d+)" y="(\d+)"\/><a:ext cx="(\d+)"/.exec(shape);
    const strings = [...shape.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => m[1]!);
    if (!off || strings.length === 0) return [];
    return [
      {
        strings,
        x: Number(off[1]) / EMU_PER_PX,
        y: Number(off[2]) / EMU_PER_PX,
        w: Number(off[3]) / EMU_PER_PX
      }
    ];
  });
}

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
): { background: Uint8Array | null; layers: Picture[] } {
  const xml = strFromU8(files[`ppt/slides/slide${slide}.xml`]!);
  const rels = strFromU8(files[`ppt/slides/_rels/slide${slide}.xml.rels`]!);
  const media = (id: string): Uint8Array => {
    const target = new RegExp(`Id="${id}"[^>]*Target="\\.\\./(media/[^"]+)"`).exec(rels)?.[1];
    return files[`ppt/${target}`]!;
  };
  const backgroundId = /<p:bg>[\s\S]*?r:embed="(rId\d+)"/.exec(xml)?.[1];
  // a background the slides share lives in their layout
  const layout = /slideLayouts\/(slideLayout\d+\.xml)/.exec(rels)?.[1];
  const layoutBackground = (): Uint8Array | null => {
    const layoutRels = strFromU8(files[`ppt/slideLayouts/_rels/${layout}.rels`]!);
    const id = /<p:bg>[\s\S]*?r:embed="(rId\d+)"/.exec(
      strFromU8(files[`ppt/slideLayouts/${layout}`]!)
    )?.[1];
    const target = new RegExp(`Id="${id}"[^>]*Target="\\.\\./(media/[^"]+)"`).exec(layoutRels)?.[1];
    return id && target ? files[`ppt/${target}`]! : null;
  };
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
  const background = backgroundId ? media(backgroundId) : layout ? layoutBackground() : null;
  return { background, layers };
}

const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==",
  "base64"
);

const run = (text: string, extra: object = {}) => ({
  text,
  font: "Arial",
  sizePx: 40,
  bold: false,
  italic: false,
  underline: false,
  strike: false,
  color: "112233",
  alpha: 1,
  spacingPx: 0,
  ...extra
});

const box = (paragraphs: DeckTextBox["paragraphs"]): DeckTextBox => ({
  x: 192,
  y: 108,
  w: 960,
  h: 120,
  wrap: true,
  rtl: false,
  indentPx: 0,
  paragraphs
});

const slideText = (boxes: DeckTextBox[], failed?: string): DeckSlideText => ({
  width: 1920,
  height: 1080,
  boxes,
  ...(failed ? { failed } : {})
});

describe("buildEditableDeck", () => {
  it("lays boxes out in slide inches, one paragraph element per paragraph, and a picture-only slide stays a picture", async () => {
    const paragraph = {
      runs: [run("Quarter "), run("two", { bold: true, alpha: 0.5 })],
      align: "left" as const,
      lineHeightPx: 48,
      spaceBeforePx: 0,
      level: 0
    };
    const body = await buildEditableDeck(
      [
        { image: TINY_PNG, text: slideText([box([paragraph])]), notes: "Say hello.\nThen pause." },
        { image: TINY_PNG, text: slideText([box([paragraph])], "page script threw"), notes: "" }
      ],
      "fixture"
    );
    const files = unzipSync(new Uint8Array(body));
    const first = strFromU8(files["ppt/slides/slide1.xml"]!);
    expect(first.match(/<a:pPr\b/g)).toHaveLength(1);
    expect(first).toContain('<a:off x="1219200" y="685800"/>');
    expect(first).toContain('sz="2000"');
    expect(first).toMatch(/<a:alpha val="50000"\/>/);
    expect(strFromU8(files["ppt/slides/slide2.xml"]!)).not.toContain("<a:t>");
    expect(strFromU8(files["ppt/notesSlides/notesSlide1.xml"]!)).toContain("Then pause.");
    expect(strFromU8(files["ppt/notesSlides/notesSlide2.xml"]!)).not.toContain("Say hello");
    expect(strFromU8(files["ppt/presentation.xml"]!)).toContain('cx="12192000" cy="6858000"');
  });
});

describe("buildEditableDeck text hygiene", () => {
  it("drops characters XML 1.0 cannot carry from runs, notes and the title", async () => {
    const dirty = "Fleet\u0000 \u0008report\u001F\uFFFE ok\ttab \ud800end";
    const paragraph = {
      runs: [run(dirty)],
      align: "left" as const,
      lineHeightPx: 48,
      spaceBeforePx: 0,
      level: 0
    };
    const body = await buildEditableDeck(
      [{ image: TINY_PNG, text: slideText([box([paragraph])]), notes: `Notes\u000B${dirty}` }],
      "Title\u0001 here"
    );
    const files = unzipSync(new Uint8Array(body));
    const slide = strFromU8(files["ppt/slides/slide1.xml"]!);
    const notes = strFromU8(files["ppt/notesSlides/notesSlide1.xml"]!);
    const everything = Object.entries(files)
      .filter(([name]) => /\.(?:xml|rels)$/.test(name))
      .map(([, bytes]) => strFromU8(bytes))
      .join("");
    expect(everything).not.toMatch(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/);
    expect(slide).toContain("<a:t>Fleet report ok\ttab \uFFFDend</a:t>");
    expect(notes).toContain("Notes");
    expect(strFromU8(files["docProps/core.xml"]!)).toContain("Title here");
  });
});

/** Distinct colors (RRGGBB) inside a rectangle of a PNG, decoded in the render page. */
async function colorsIn(
  png: Uint8Array,
  region: { x: number; y: number; w: number; h: number }
): Promise<string[]> {
  const base64 = Buffer.from(png).toString("base64");
  const found = await withRenderPage({ javaScript: true }, (page) =>
    page.evaluate(
      `(async () => {
        const image = new Image();
        image.src = "data:image/png;base64,${base64}";
        await image.decode();
        const canvas = document.createElement("canvas");
        canvas.width = image.width;
        canvas.height = image.height;
        const context = canvas.getContext("2d");
        context.drawImage(image, 0, 0);
        const r = ${JSON.stringify(region)};
        const data = context.getImageData(r.x, r.y, r.w, r.h).data;
        const seen = new Set();
        for (let i = 0; i < data.length; i += 4) {
          seen.add([data[i], data[i + 1], data[i + 2]].map((n) => n.toString(16).padStart(2, "0")).join(""));
        }
        return [...seen];
      })()`
    )
  );
  return (found as string[] | null) ?? [];
}

describe.skipIf(!chromiumAvailable())("editable deck export (Chromium)", () => {
  it("keeps each slide's text as native text boxes over a text-free picture, with notes", async () => {
    const deck = await exportEditableDeck(DECK, { title: "harbor" });
    expect(deck).not.toBeNull();
    expect(deck!.slideCount).toBe(3);
    expect(deck!.pictureSlides).toEqual([]);
    const files = unzipSync(new Uint8Array(deck!.body));
    const slide = (n: number) => strFromU8(files[`ppt/slides/slide${n}.xml`]!);
    const near = (actual: number, expected: number, tolerance = 6) =>
      expect(Math.abs(actual - expected)).toBeLessThanOrEqual(tolerance);

    const first = textBoxes(slide(1));
    expect(first.map((b) => b.strings.join(""))).toEqual([
      "Harbor quarterly update",
      "Shipments grew twelve percent while delays fell."
    ]);
    near(first[0]!.x, 160);
    near(first[0]!.y, 120, 10);
    near(first[1]!.x, 160);
    near(first[1]!.y, 300, 12);
    expect(slide(1).match(/<a:pPr\b/g)).toHaveLength(2);
    expect(slide(1)).toContain('b="1"');
    expect(slide(1)).toContain('typeface="Georgia"');
    expect(slide(1)).toContain('val="FFD166"');

    const second = textBoxes(slide(2));
    expect(second.map((b) => b.strings)).toEqual([
      ["Priorities"],
      ["Finish the east quay", "Hire two pilots", "Review tariffs"],
      ["DRAFT ONLY"]
    ]);
    expect(slide(2).match(/<a:buChar\b/g)).toHaveLength(3);
    near(second[1]!.x, 160);
    near(second[2]!.x + second[2]!.w, 1760, 8);

    expect(textBoxes(slide(3))).toEqual([]);

    expect(strFromU8(files["ppt/notesSlides/notesSlide1.xml"]!)).toMatch(
      /Welcome everyone\.[\s\S]*Mention the new crane\./
    );
    expect(strFromU8(files["ppt/notesSlides/notesSlide2.xml"]!)).not.toContain("Welcome");

    const background = (n: number) => slidePictures(files, n).background!;
    expect(await colorsIn(background(1), { x: 150, y: 110, w: 1200, h: 100 })).toEqual(["102a43"]);
    // the bar is a native shape of its own, so the background is the slide's paint only
    expect(await colorsIn(background(1), { x: 170, y: 705, w: 100, h: 10 })).toEqual(["102a43"]);
    expect(slidePictures(files, 1).layers).toHaveLength(0);
    const bar = /<p:sp>(?:(?!<\/p:sp>)[\s\S])*name="Shape 1"[\s\S]*?<\/p:sp>/.exec(slide(1))![0];
    expect(bar).toContain('prst="rect"');
    expect(bar).toContain('<a:srgbClr val="EF476F"/>');
    expect(bar).toContain(
      `<a:off x="${Math.round(160 * EMU_PER_PX)}" y="${Math.round(700 * EMU_PER_PX)}"/>`
    );
    // a slide with no readable text box is layered too: the tilted headline is one picture
    const [tilted] = slidePictures(files, 3).layers;
    expect(slidePictures(files, 3).layers).toHaveLength(1);
    expect(await colorsIn(background(3), { x: 150, y: 100, w: 1200, h: 160 })).toEqual(["102a43"]);
    expect(
      (await colorsIn(tilted!.png, { x: 0, y: 0, w: tilted!.w, h: tilted!.h })).length
    ).toBeGreaterThan(1);
  }, 90_000);

  it("stops on a cancelled export instead of rendering the picture deck", async () => {
    const root = makeTempDirSync("mokun-editable-deck-");
    const page = path.join(root, "harbor.html");
    writeFileSync(page, DECK);
    const controller = new AbortController();
    controller.abort();
    const started = Date.now();
    const result = await exportHtmlArtifact(page, "pptx", root, { signal: controller.signal });
    expect(result).toMatchObject({ ok: false, status: 499 });
    expect(Date.now() - started).toBeLessThan(20_000);
  }, 60_000);

  it("exports a stage deck as pptx (editable) and pptx_image (pictures only)", async () => {
    const root = makeTempDirSync("mokun-editable-deck-");
    const page = path.join(root, "harbor.html");
    writeFileSync(page, DECK);
    const editable = await exportHtmlArtifact(page, "pptx", root);
    const pictures = await exportHtmlArtifact(page, "pptx_image", root);
    if (!editable.ok || !pictures.ok) throw new Error("export failed");
    expect(editable.filename).toBe("harbor.pptx");
    expect(editable.note).toBeUndefined();
    const text = (body: Buffer) =>
      Object.entries(unzipSync(new Uint8Array(body)))
        .filter(([name]) => /^ppt\/slides\/slide\d+\.xml$/.test(name))
        .map(([, bytes]) => strFromU8(bytes))
        .join("");
    expect(text(editable.body)).toContain("<a:t>Harbor quarterly update</a:t>");
    expect(text(pictures.body)).not.toContain("<a:t>");
    expect(pictures.filename).toBe("harbor.pptx");
  }, 120_000);
});
