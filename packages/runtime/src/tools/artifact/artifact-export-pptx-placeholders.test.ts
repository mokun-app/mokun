import { createRequire } from "node:module";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { buildSampleTemplate } from "../../design/fixtures/office/build-template.js";
import { buildEditableDeck, exportEditableDeck } from "./artifact-export-pptx-editable.js";
import type { SlideLayer } from "./artifact-export-pptx-layers.js";
import { templateHideCss, loadDeckTemplate } from "./artifact-export-pptx-template.js";
import { withRenderPage } from "../browser-verify/render-page.js";
import { disposeAllWarmBrowsers } from "../browser-verify/warm-session.js";
import type {
  DeckPlaceholder,
  DeckSlideText,
  DeckTextBox
} from "../deck/deck-slide-text-script.js";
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

const TITLE_BOX = { x: 600_000, y: 400_000, cx: 10_000_000, cy: 900_000 };
const LAYOUTS = ["Opening", "Agenda", "Plain"];

/** "Harbor Light Sample" layouts: the opening one has a slide number, the agenda one a footer and a date, the plain one none. */
function harborTemplate(): Uint8Array {
  return buildSampleTemplate({
    masters: [
      {
        placeholders: [{ type: "title", name: "Master Title", box: TITLE_BOX }],
        layouts: [
          {
            name: "Opening",
            placeholders: [
              { type: "ctrTitle", name: "Title 1", box: TITLE_BOX },
              { type: "sldNum", idx: 12, name: "Slide Number Placeholder 3" }
            ]
          },
          {
            name: "Agenda",
            placeholders: [
              { type: "title", name: "Title 1" },
              { idx: 1, name: "Content 2" },
              { type: "dt", idx: 10, name: "Date Placeholder 3" },
              { type: "ftr", idx: 11, name: "Footer Placeholder 4" }
            ]
          },
          { name: "Plain", placeholders: [] }
        ]
      }
    ]
  });
}

async function harborSource() {
  const root = await makeTempDir("mokun-export-ph-");
  const file = path.join(root, "Harbor Light Sample.potx");
  writeFileSync(file, harborTemplate());
  return { file, catalog: { slideRatio: "16:9", layouts: LAYOUTS.map((name) => ({ name })) } };
}

const run = (text: string) => ({
  text,
  font: "Arial",
  sizePx: 40,
  bold: false,
  italic: false,
  underline: false,
  strike: false,
  color: "112233",
  alpha: 1,
  spacingPx: 0
});

const box = (
  text: string,
  ph?: DeckPlaceholder,
  extra: Partial<DeckTextBox> = {}
): DeckTextBox => ({
  x: 192,
  y: 108,
  w: 960,
  h: 120,
  wrap: true,
  rtl: false,
  indentPx: 0,
  paragraphs: [{ runs: [run(text)], align: "left", lineHeightPx: 48, spaceBeforePx: 0, level: 0 }],
  ...(ph ? { ph } : {}),
  ...extra
});

const slide = (boxes: DeckTextBox[], extra: object = {}) => ({
  image: TINY_PNG,
  text: { width: 1920, height: 1080, boxes } satisfies DeckSlideText,
  layers: [] as SlideLayer[],
  notes: "",
  ...extra
});

const slideXml = (pkg: OoxmlPackage, n: number): string => pkg.text(`ppt/slides/slide${n}.xml`)!;
const shapeOf = (xml: string, text: string): string =>
  [...xml.matchAll(/<p:sp>[\s\S]*?<\/p:sp>/g)].map((m) => m[0]).find((sp) => sp.includes(text))!;
const placeholders = (xml: string): string[] =>
  [...xml.matchAll(/<p:ph\b[^>]*\/>/g)].map((match) => match[0]);

describe("templateHideCss", () => {
  it("shows a declared placeholder again, whether it is chrome itself or inside chrome", () => {
    const css = templateHideCss(["Opening"]);
    const rule = '[data-deck] > [data-slide][data-layout="Opening"] [data-layout-part]';
    expect(css.indexOf(`${rule}, ${rule} *`)).toBe(0);
    expect(css).toContain(`${rule}[data-ph] *`);
    expect(css).toContain(`${rule} [data-ph] *`);
    expect(css).toMatch(/\{ visibility: visible !important; \}$/);
  });
});

describe("editable deck placeholders", () => {
  it("writes a declared box as the placeholder it is, keeping its text and position", async () => {
    const plain = await OoxmlPackage.open(
      await buildEditableDeck([slide([box("Harbor update")])], "plain")
    );
    const built = await OoxmlPackage.open(
      await buildEditableDeck(
        [
          slide([
            box("Harbor update", { type: "title" }),
            box("Docks reopened", { type: "body", idx: 1 }, { y: 400 }),
            box("Second headline", { type: "title" }, { y: 700 }),
            box("Pier chart", { type: "pic" }, { y: 800 })
          ])
        ],
        "ph"
      )
    );
    const xml = slideXml(built, 1);
    // a repeated type stays a text box, and a type that holds no text is not one
    expect(placeholders(xml)).toEqual(['<p:ph type="title"/>', '<p:ph type="body" idx="1"/>']);
    const title = shapeOf(xml, "Harbor update");
    expect(title).toContain('<p:cNvPr id="2" name="Text 1">');
    expect(title).toContain('<p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr>');
    const frame = (shape: string) => /<a:off [^>]*\/><a:ext [^>]*\/>/.exec(shape)![0];
    expect(frame(title)).toBe(frame(shapeOf(slideXml(plain, 1), "Harbor update")));
    expect(shapeOf(xml, "Second headline")).not.toContain("<p:ph");
    expect(shapeOf(xml, "Pier chart")).not.toContain("<p:ph");
  });

  it("keeps a placeholder on its slide when the same box repeats on every slide", async () => {
    const footer = () => box("Harbor Light", { type: "ftr", idx: 11 }, { y: 1000 });
    const built = await OoxmlPackage.open(
      await buildEditableDeck(
        [
          slide([footer(), box("One")]),
          slide([footer(), box("Two")]),
          slide([footer(), box("Three")])
        ],
        "repeat"
      )
    );
    for (const n of [1, 2, 3]) {
      expect(placeholders(slideXml(built, n))).toEqual(['<p:ph type="ftr" idx="11"/>']);
    }
    const layouts = built
      .names()
      .filter((name) => /^ppt\/slideLayouts\/slideLayout\d+\.xml$/.test(name));
    expect(layouts.map((name) => built.text(name)).join("")).not.toContain("Harbor Light");
  });

  it("writes a slide number as a slidenum field, around the words that go with it", async () => {
    const built = await OoxmlPackage.open(
      await buildEditableDeck(
        [slide([box("Opening")]), slide([box("Page 2 of 9", { type: "sldNum" }), box("Agenda")])],
        "number"
      )
    );
    const number = shapeOf(slideXml(built, 2), "Page ");
    expect(number).toContain('<p:ph type="sldNum"/>');
    expect(number).toMatch(/<a:t>Page <\/a:t><\/a:r><a:fld [^>]*type="slidenum"><a:rPr[^>]*>/);
    expect(number).toContain("<a:t>2</a:t></a:fld>");
    expect(number).toContain("<a:t> of 9</a:t>");
  });

  describe("around a group", () => {
    const card = (extra: Partial<SlideLayer> = {}): SlideLayer => ({
      id: 7,
      mode: "own",
      image: TINY_PNG,
      x: 100,
      y: 80,
      w: 1200,
      h: 700,
      key: 1,
      ...extra
    });
    const inCard = (text: string, key: number, y: number, ph?: DeckPlaceholder) =>
      box(text, ph, { parent: 7, paintKey: key, y, h: 60 });
    const build = async (boxes: DeckTextBox[]) =>
      slideXml(
        await OoxmlPackage.open(
          await buildEditableDeck([slide(boxes, { layers: [card()] })], "grouped")
        ),
        1
      );
    /** The group and loose shapes of the slide in document order, a group as `[names...]`. */
    const layout = (xml: string): Array<string | string[]> => {
      const out: Array<string | string[]> = [];
      for (const token of xml.matchAll(
        /<p:grpSp>([\s\S]*?)<\/p:grpSp>|<p:(?:sp|pic)>[\s\S]*?<\/p:(?:sp|pic)>/g
      )) {
        const names = (text: string) =>
          [...text.matchAll(/<p:cNvPr id="\d+" name="([^"]*)"/g)].map((m) => m[1]!);
        if (token[1] === undefined) out.push(names(token[0])[0]!);
        else out.push(names(token[1]).filter((name) => !name.startsWith("Group")));
      }
      return out;
    };

    it("groups a card's other members and leaves its title placeholder outside, above the group", async () => {
      const xml = await build([
        inCard("Quarter facts", 2, 108),
        inCard("Harbor update", 3, 300, { type: "title" })
      ]);
      expect(layout(xml)).toEqual([["Picture 1", "Text 1"], "Text 2"]);
      expect(/<p:grpSp>(?:(?!<\/p:grpSp>)[\s\S])*<p:ph/.test(xml)).toBe(false);
      expect(placeholders(xml)).toEqual(['<p:ph type="title"/>']);
    });

    it("leaves the placeholder below the group when it paints under the card's members", async () => {
      const xml = await build([
        inCard("Harbor update", 0.5, 300, { type: "title" }),
        inCard("Quarter facts", 2, 108)
      ]);
      expect(layout(xml)).toEqual(["Text 1", ["Picture 1", "Text 2"]]);
    });

    it("splits the group into the runs on either side of a placeholder the paint order forces into the middle", async () => {
      // the title overlaps the text under it and the two above it, so the browser's order is the only one
      const xml = await build([
        inCard("Under", 2, 108),
        inCard("Harbor update", 3, 150, { type: "title" }),
        inCard("Over one", 4, 170),
        inCard("Over two", 5, 200)
      ]);
      expect(layout(xml)).toEqual([["Picture 1", "Text 1"], "Text 2", ["Text 3", "Text 4"]]);
      expect(placeholders(xml)).toEqual(['<p:ph type="title"/>']);
    });
  });
});

describe("editable deck placeholders on a template", () => {
  const build = async (captures: ReturnType<typeof slide>[]) => {
    const template = await loadDeckTemplate(await harborSource(), 16 / 9);
    if (!template) throw new Error("template not loaded");
    return OoxmlPackage.open(await buildEditableDeck(captures, "harbor", [], template));
  };

  it("fills the layout's placeholders by their indexes and adds its slide number", async () => {
    const built = await build([
      slide([box("Harbor update", { type: "ctrTitle" })], { templateLayout: "Opening" }),
      slide(
        [
          box("Agenda", { type: "title" }),
          box("Northwind Sample", { type: "ftr" }, { y: 1000 }),
          box("23 Oct", { type: "dt" }, { y: 1000, x: 900 })
        ],
        { templateLayout: "Agenda" }
      ),
      slide([box("Closing")], { templateLayout: "Agenda" }),
      slide([box("Appendix", { type: "title" })], { templateLayout: "Plain" }),
      slide([box("Back matter")])
    ]);
    // the opening layout has a slide number the slide did not declare: it gets it, as a field
    expect(placeholders(slideXml(built, 1))).toEqual([
      '<p:ph type="ctrTitle"/>',
      '<p:ph type="sldNum" idx="12"/>'
    ]);
    expect(slideXml(built, 1)).toMatch(/<a:fld [^>]*type="slidenum"><a:rPr[^>]*\/><a:t>1<\/a:t>/);
    expect(shapeOf(slideXml(built, 1), "slidenum")).toContain("</p:nvSpPr><p:spPr/>"); // it sits where the layout puts it
    // declared footer and date take the layout's indexes; the layout has no number to add
    expect(placeholders(slideXml(built, 2))).toEqual([
      '<p:ph type="title"/>',
      '<p:ph type="ftr" idx="11"/>',
      '<p:ph type="dt" idx="10"/>'
    ]);
    expect(shapeOf(slideXml(built, 2), "Northwind Sample")).toContain(
      "<a:t>Northwind Sample</a:t>"
    );
    // layouts without a slide number, and slides that keep their picture, get none
    expect(placeholders(slideXml(built, 3))).toEqual([]);
    expect(placeholders(slideXml(built, 4))).toEqual(['<p:ph type="title"/>']);
    expect(placeholders(slideXml(built, 5))).toEqual([]);
  });
});

const STAGE = readFileSync(
  new URL("../../../design-pack/parts/deck-stage.html", import.meta.url),
  "utf8"
);
const STAGE_STYLE = /<style data-deck-stage>[\s\S]*?<\/style>/.exec(STAGE)![0];
const STAGE_SCRIPT = /<script data-deck-stage>[\s\S]*?<\/script>/.exec(STAGE)![0];

const DECK = `<!doctype html><html><head><title>Harbor</title>${STAGE_STYLE}
<style>
  body { margin: 0; font-family: Arial, sans-serif; }
  [data-slide] { background: #fdf6e3; color: #102a43; }
  h1 { position: absolute; left: 160px; top: 180px; width: 1200px; margin: 0; font: 700 72px/1.1 Arial; }
  .band { position: absolute; left: 0; bottom: 0; width: 1920px; height: 120px; background: #0b2545; }
  .foot { position: absolute; left: 160px; bottom: 40px; margin: 0; font: 400 24px Arial; color: #ffffff; }
  .note { position: absolute; right: 160px; bottom: 40px; margin: 0; font: 400 24px Arial; color: #ffffff; }
  .num { position: absolute; right: 60px; bottom: 40px; margin: 0; font: 400 24px Arial; color: #ffffff; }
</style></head><body>
<div data-deck>
  <section data-slide data-layout="Opening">
    <div class="band" data-layout-part><p class="foot" data-ph="ftr">Harbor Light Sample</p></div>
    <h1 data-ph="ctrTitle">Harbor update</h1>
    <p class="note" data-layout-part>Company confidential</p>
  </section>
  <section data-slide data-layout="Agenda">
    <div class="band" data-layout-part></div>
    <h1 data-ph="title">Agenda</h1>
    <p class="foot" data-layout-part data-ph="ftr">Harbor Light Sample</p>
    <p class="num" data-layout-part data-ph="sldNum">2</p>
  </section>
</div>${STAGE_SCRIPT}</body></html>`;

describe.skipIf(!chromiumAvailable())("placeholders through the editable export (Chromium)", () => {
  it("exports the declared elements as placeholders, shown even inside the chrome that is left out", async () => {
    const deck = await exportEditableDeck(DECK, {
      title: "harbor",
      template: await harborSource()
    });
    expect(deck).not.toBeNull();
    expect(deck!.pictureSlides).toEqual([]);
    const pkg = await OoxmlPackage.open(deck!.body);
    const first = slideXml(pkg, 1);
    const second = slideXml(pkg, 2);
    // slide 1: the title, the footer inside the hidden band, and the layout's number; the plain chrome stays out
    expect(placeholders(first)).toEqual([
      '<p:ph type="ftr"/>',
      '<p:ph type="ctrTitle"/>',
      '<p:ph type="sldNum" idx="12"/>'
    ]);
    expect(first).toContain("Harbor Light Sample");
    expect(first).not.toContain("Company confidential");
    expect(first).not.toContain("<p:pic>");
    expect(shapeOf(first, "Harbor update")).toContain("<a:t>Harbor update</a:t>");
    // slide 2: footer, number (a field) and title are placeholders; the number the page wrote is the field's text
    expect(placeholders(second)).toEqual([
      '<p:ph type="title"/>',
      '<p:ph type="ftr" idx="11"/>',
      '<p:ph type="sldNum"/>'
    ]);
    expect(shapeOf(second, "slidenum")).toContain("<a:t>2</a:t></a:fld>");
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
});
