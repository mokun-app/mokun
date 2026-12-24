import { createRequire } from "node:module";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { buildSampleTemplate } from "../../design/fixtures/office/build-template.js";
import { buildEditableDeck, exportEditableDeck } from "./artifact-export-pptx-editable.js";
import type { SlideLayer } from "./artifact-export-pptx-layers.js";
import { loadDeckTemplate } from "./artifact-export-pptx-template.js";
import { withRenderPage } from "../browser-verify/render-page.js";
import { disposeAllWarmBrowsers } from "../browser-verify/warm-session.js";
import { OoxmlPackage } from "../office-edit/ooxml-package.js";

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

const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==",
  "base64"
);
const TINY_PNG_URI = `data:image/png;base64,${TINY_PNG.toString("base64")}`;

const FRAME = { x: 600_000, y: 400_000, cx: 4_000_000, cy: 3_000_000 };
const LAYOUTS = ["Gallery", "Content", "Plain"];

/** "Dockside Sample" layouts: a gallery with two picture placeholders, a content layout whose body holds anything, a plain one. */
function docksideTemplate(): Uint8Array {
  return buildSampleTemplate({
    masters: [
      {
        placeholders: [{ type: "title", name: "Master Title", box: FRAME }],
        layouts: [
          {
            name: "Gallery",
            placeholders: [
              { type: "title", name: "Title 1" },
              { type: "pic", idx: 13, name: "Picture Placeholder 2", box: FRAME },
              { type: "pic", idx: 14, name: "Picture Placeholder 3", box: FRAME }
            ]
          },
          {
            name: "Content",
            placeholders: [
              { type: "title", name: "Title 1" },
              { idx: 1, name: "Content Placeholder 2" }
            ]
          },
          { name: "Plain", placeholders: [] }
        ]
      }
    ]
  });
}

async function docksideSource() {
  const root = await makeTempDir("mokun-export-picph-");
  const file = path.join(root, "Dockside Sample.potx");
  writeFileSync(file, docksideTemplate());
  return { file, catalog: { slideRatio: "16:9", layouts: LAYOUTS.map((name) => ({ name })) } };
}

const photo = (ph: SlideLayer["ph"], extra: Partial<SlideLayer> = {}): SlideLayer => ({
  id: 3,
  mode: "atomic",
  image: TINY_PNG,
  x: 200,
  y: 300,
  w: 600,
  h: 400,
  key: 1,
  ...(ph ? { ph } : {}),
  ...extra
});

/** A picture placeholder with no picture in it. */
const slot = (ph: SlideLayer["ph"], extra: Partial<SlideLayer> = {}): SlideLayer =>
  photo(ph, { image: Buffer.alloc(0), empty: true, ...extra });

const slide = (layers: SlideLayer[], templateLayout?: string) => ({
  image: TINY_PNG,
  text: { width: 1920, height: 1080, boxes: [] },
  layers,
  notes: "",
  ...(templateLayout ? { templateLayout } : {})
});

async function exportOnTemplate(captures: ReturnType<typeof slide>[]) {
  const template = await loadDeckTemplate(await docksideSource(), 16 / 9);
  if (!template) throw new Error("template not loaded");
  return OoxmlPackage.open(await buildEditableDeck(captures, "dockside", [], template));
}

const slideXml = (pkg: OoxmlPackage, n: number): string => pkg.text(`ppt/slides/slide${n}.xml`)!;
const placeholders = (xml: string): string[] =>
  [...xml.matchAll(/<p:ph\b[^>]*\/>/g)].map((match) => match[0]);
const pictures = (xml: string): string[] =>
  [...xml.matchAll(/<p:pic>[\s\S]*?<\/p:pic>/g)].map((m) => m[0]);
const frames = (xml: string): string[] =>
  [...xml.matchAll(/<p:sp>[\s\S]*?<\/p:sp>/g)]
    .map((m) => m[0])
    .filter((shape) => shape.includes('<p:ph type="pic"'));
const frameOf = (shape: string): string => /<a:xfrm[\s\S]*?<\/a:xfrm>/.exec(shape)![0];

describe("picture placeholders in an editable deck", () => {
  it("writes a picture that declared one as the layout's picture placeholder, keeping the picture and its frame", async () => {
    const plain = await exportOnTemplate([slide([photo(undefined)], "Plain")]);
    const built = await exportOnTemplate([slide([photo({ type: "pic", idx: 13 })], "Gallery")]);
    const xml = slideXml(built, 1);
    expect(placeholders(xml)).toEqual(['<p:ph type="pic" idx="13"/>']);
    const [picture] = pictures(xml);
    expect(picture).toMatch(/<p:nvPr>\s*<p:ph type="pic" idx="13"\/>\s*<\/p:nvPr>\s*<\/p:nvPicPr>/);
    expect(picture).toContain('<a:picLocks noGrp="1"');
    expect(picture).toContain("<p:blipFill>");
    expect(frameOf(picture!)).toBe(frameOf(pictures(slideXml(plain, 1))[0]!));
    // it is not also left in the slide as a second picture
    expect(pictures(xml)).toHaveLength(1);
  });

  it("writes a placeholder with no picture as an empty picture placeholder at its frame", async () => {
    const built = await exportOnTemplate([slide([slot({ type: "pic", idx: 14 })], "Gallery")]);
    const xml = slideXml(built, 1);
    expect(placeholders(xml)).toEqual(['<p:ph type="pic" idx="14"/>']);
    expect(pictures(xml)).toEqual([]);
    const [shape] = frames(xml);
    expect(shape).toContain('name="Picture Placeholder 1"');
    expect(shape).toContain('<p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr>');
    // the frame the page gave it (200, 300, 600 x 400 px), and no paint of its own
    expect(frameOf(shape!)).toMatch(/<a:off x="\d+" y="\d+"\/><a:ext cx="\d+" cy="\d+"\/>/);
    expect(shape).not.toMatch(/<a:(?:solidFill|noFill|ln|prstGeom)\b/);
    expect(shape).toContain("<p:txBody>");
  });

  it("takes the layout's index where the page names none, and a second one the layout's next", async () => {
    const built = await exportOnTemplate([
      slide([photo({ type: "pic" }), slot({ type: "pic" }, { id: 4, key: 2, x: 900 })], "Gallery")
    ]);
    expect(placeholders(slideXml(built, 1))).toEqual([
      '<p:ph type="pic" idx="13"/>',
      '<p:ph type="pic" idx="14"/>'
    ]);
  });

  it("fills a layout's content placeholder when the page names its index, in the form PowerPoint writes it", async () => {
    const built = await exportOnTemplate([slide([photo({ type: "pic", idx: 1 })], "Content")]);
    expect(placeholders(slideXml(built, 1))).toEqual(['<p:ph idx="1"/>']);
    expect(pictures(slideXml(built, 1))[0]).toContain('<p:nvPr><p:ph idx="1"/></p:nvPr>');
  });

  it("leaves a picture plain and drops an empty placeholder where the layout has no picture placeholder to fill", async () => {
    const built = await exportOnTemplate([
      slide(
        [photo({ type: "pic", idx: 13 }), slot({ type: "pic", idx: 14 }, { id: 4, key: 2 })],
        "Plain"
      ),
      slide([photo({ type: "pic" })], "Content")
    ]);
    for (const n of [1, 2]) {
      const xml = slideXml(built, n);
      expect(placeholders(xml)).toEqual([]);
      expect(pictures(xml)).toHaveLength(1);
      expect(pictures(xml)[0]).not.toContain("noGrp");
      expect(frames(xml)).toEqual([]);
      expect(xml).not.toContain("Picture Placeholder");
    }
  });

  it("gives a layout's placeholder to one picture only", async () => {
    const built = await exportOnTemplate([
      slide(
        [
          photo({ type: "pic", idx: 13 }),
          photo({ type: "pic", idx: 13 }, { id: 4, key: 2, x: 900 }),
          photo({ type: "pic", idx: 14 }, { id: 5, key: 3, x: 1300 }),
          photo({ type: "pic" }, { id: 6, key: 4, x: 1600 })
        ],
        "Gallery"
      )
    ]);
    const xml = slideXml(built, 1);
    expect(placeholders(xml)).toEqual([
      '<p:ph type="pic" idx="13"/>',
      '<p:ph type="pic" idx="14"/>'
    ]);
    expect(pictures(xml)).toHaveLength(4);
  });

  it("writes no picture placeholder on a slide that is on none of the template's layouts, or without a template", async () => {
    const template = await loadDeckTemplate(await docksideSource(), 16 / 9);
    const layers = () => [
      photo({ type: "pic", idx: 13 }),
      slot({ type: "pic", idx: 14 }, { id: 4, key: 2 })
    ];
    const onTemplate = await OoxmlPackage.open(
      await buildEditableDeck([slide(layers())], "dockside", [], template!)
    );
    const free = await OoxmlPackage.open(await buildEditableDeck([slide(layers())], "free"));
    for (const built of [onTemplate, free]) {
      const xml = slideXml(built, 1);
      expect(placeholders(xml)).toEqual([]);
      expect(pictures(xml)).toHaveLength(1);
      expect(frames(xml)).toEqual([]);
      expect(xml).not.toContain("Picture Placeholder");
    }
  });

  it("never puts a picture placeholder inside a group, and groups the card's other members", async () => {
    const card: SlideLayer = {
      id: 7,
      mode: "own",
      image: TINY_PNG,
      x: 100,
      y: 80,
      w: 1400,
      h: 800,
      key: 1
    };
    const built = await exportOnTemplate([
      slide(
        [
          card,
          photo({ type: "pic", idx: 13 }, { id: 8, parent: 7, key: 2 }),
          photo(undefined, { id: 9, parent: 7, key: 3, x: 900, y: 120, w: 100, h: 100 })
        ],
        "Gallery"
      )
    ]);
    const xml = slideXml(built, 1);
    expect(xml).toContain("<p:grpSp>");
    expect(/<p:grpSp>(?:(?!<\/p:grpSp>)[\s\S])*<p:ph/.test(xml)).toBe(false);
    expect(placeholders(xml)).toEqual(['<p:ph type="pic" idx="13"/>']);
  });
});

const STAGE = readFileSync(
  new URL("../../../design-pack/parts/deck-stage.html", import.meta.url),
  "utf8"
);
const STAGE_STYLE = /<style data-deck-stage>[\s\S]*?<\/style>/.exec(STAGE)![0];
const STAGE_SCRIPT = /<script data-deck-stage>[\s\S]*?<\/script>/.exec(STAGE)![0];

const DECK = `<!doctype html><html><head><title>Dockside</title>${STAGE_STYLE}
<style>
  body { margin: 0; font-family: Arial, sans-serif; }
  [data-slide] { background: #fdf6e3; color: #102a43; }
  h1 { position: absolute; left: 160px; top: 80px; width: 1200px; margin: 0; font: 700 64px/1.1 Arial; }
  .photo { position: absolute; left: 160px; top: 260px; width: 640px; height: 480px; object-fit: cover; }
  .slot { position: absolute; left: 900px; top: 260px; width: 640px; height: 480px; }
  .card { position: absolute; left: 100px; top: 780px; width: 1000px; height: 240px; background: #0b2545; border-radius: 24px; }
  .card h2 { margin: 0; padding: 24px; color: #fff; font: 700 40px Arial; }
  .card p { margin: 0; padding: 0 24px; color: #fff; font: 400 28px Arial; }
</style></head><body>
<div data-deck>
  <section data-slide data-layout="Gallery">
    <h1 data-ph="title">Dockside gallery</h1>
    <img class="photo" data-ph="pic" data-ph-idx="13" alt="The north pier" src="${TINY_PNG_URI}">
    <div class="slot" data-image-slot data-ph="pic" data-ph-idx="14" role="img" aria-label="Photo of the south pier"></div>
    <div class="card"><h2 data-ph="ftr">Quay notes</h2><p>Berths reopen in May.</p></div>
  </section>
  <section data-slide data-layout="Plain">
    <h1>No picture holder here</h1>
    <img class="photo" data-ph="pic" data-ph-idx="13" alt="The north pier" src="${TINY_PNG_URI}">
    <div class="slot" data-image-slot data-ph="pic" data-ph-idx="14"></div>
  </section>
</div>${STAGE_SCRIPT}</body></html>`;

describe.skipIf(!chromiumAvailable())(
  "picture placeholders through the editable export (Chromium)",
  () => {
    it("exports a declared image and an empty slot as the layout's picture placeholders, and as plain on a layout without any", async () => {
      const deck = await exportEditableDeck(DECK, {
        title: "dockside",
        template: await docksideSource()
      });
      expect(deck).not.toBeNull();
      expect(deck!.pictureSlides).toEqual([]);
      const pkg = await OoxmlPackage.open(deck!.body);
      const first = slideXml(pkg, 1);
      expect(placeholders(first)).toEqual(
        expect.arrayContaining([
          '<p:ph type="title"/>',
          '<p:ph type="pic" idx="13"/>',
          '<p:ph type="pic" idx="14"/>'
        ])
      );
      const picture = pictures(first).find((p) => p.includes('<p:ph type="pic" idx="13"/>'))!;
      expect(picture).toContain('descr="The north pier"');
      expect(frames(first)).toHaveLength(1);
      expect(frames(first)[0]).toContain('<p:ph type="pic" idx="14"/>');
      // the card's text is a group member, the placeholder text of the same card is not
      expect(first).toContain("<p:grpSp>");
      expect(/<p:grpSp>(?:(?!<\/p:grpSp>)[\s\S])*<p:ph/.test(first)).toBe(false);
      const second = slideXml(pkg, 2);
      expect(placeholders(second)).toEqual([]);
      expect(pictures(second)).toHaveLength(1);
      expect(frames(second)).toEqual([]);
      const parts = pkg
        .names()
        .filter((name) => /\.(?:xml|rels)$/.test(name))
        .map((name) => [name, pkg.text(name)]);
      const malformed = await withRenderPage({ javaScript: true }, (page) =>
        page.evaluate(
          `(${JSON.stringify(parts)}).filter(([, text]) =>
            new DOMParser().parseFromString(text, "application/xml").querySelector("parsererror"))
            .map(([name]) => name)`
        )
      );
      expect(malformed).toEqual([]);
    }, 120_000);

    it("exports an icon shown through a mask, bare or inside a frame, as the picture in its placeholder", async () => {
      const root = await makeTempDir("mokun-export-picph-mask-");
      writeFileSync(
        path.join(root, "anchor.svg"),
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M12 2 L22 22 L12 17 L2 22 Z"/></svg>'
      );
      const mask = "url(anchor.svg) center/contain no-repeat";
      const icon = (place: string) =>
        `${place};color:#0b2545;background:currentColor;-webkit-mask:${mask};mask:${mask}`;
      const deck = `<!doctype html><html><head><title>Dockside</title>${STAGE_STYLE}
<style>body { margin: 0; } [data-slide] { background: #fdf6e3; }</style></head><body>
<div data-deck>
  <section data-slide data-layout="Gallery">
    <div data-icon="anchor" data-ph="pic" data-ph-idx="13" role="img" aria-label="Anchor" style="${icon("position:absolute;left:160px;top:260px;width:120px;height:120px")}"></div>
    <div data-ph="pic" data-ph-idx="14" style="position:absolute;left:900px;top:260px;width:120px;height:120px;border:4px solid #d9480f;border-radius:50%">
      <div data-icon="anchor" role="img" aria-label="Anchor" style="${icon("position:absolute;inset:0")}"></div>
    </div>
  </section>
</div>${STAGE_SCRIPT}</body></html>`;
      const exported = await exportEditableDeck(deck, {
        title: "dockside",
        baseDir: root,
        template: await docksideSource()
      });
      const xml = slideXml(await OoxmlPackage.open(exported!.body), 1);
      expect(frames(xml)).toEqual([]);
      const held = pictures(xml).filter((p) => p.includes('<p:ph type="pic"'));
      expect(held).toHaveLength(2);
      expect(held.find((p) => p.includes('idx="13"'))).toContain("svgBlip");
      expect(held.find((p) => p.includes('idx="14"'))).toBeDefined();
    }, 120_000);
  }
);
