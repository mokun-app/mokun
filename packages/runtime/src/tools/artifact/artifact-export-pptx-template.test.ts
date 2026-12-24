import { createRequire } from "node:module";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { makeTempDir, makeTempDirSync } from "@mokun/core/test-support";
import {
  NORTHWIND_LAYOUTS,
  northwindTemplate
} from "../../design/fixtures/office/northwind-template.js";
import { exportHtmlArtifact, exportNote } from "./artifact-export.js";
import { buildEditableDeck, exportEditableDeck } from "./artifact-export-pptx-editable.js";
import { embedFontsInPptx } from "./artifact-export-pptx-fonts.js";
import type { SlideLayer } from "./artifact-export-pptx-layers.js";
import {
  installTemplateHide,
  loadDeckTemplate,
  noMasterPlan,
  resolveSlideLayouts,
  templateHideCss,
  withLayoutPartsShown,
  type DeckTemplate,
  type DeckTemplateSource
} from "./artifact-export-pptx-template.js";
import { withRenderPage } from "../browser-verify/render-page.js";
import { disposeAllWarmBrowsers } from "../browser-verify/warm-session.js";
import type { DeckSlideText, DeckTextBox } from "../deck/deck-slide-text-script.js";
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

const CATALOG = {
  slideRatio: "16:9",
  layouts: [...NORTHWIND_LAYOUTS, "Not in the file"].map((name) => ({ name }))
};

async function templateSource(size?: { cx: number; cy: number }): Promise<DeckTemplateSource> {
  const root = await makeTempDir("mokun-export-template-");
  const file = path.join(root, "Northwind Sample.potx");
  writeFileSync(file, northwindTemplate(size));
  return { file, catalog: CATALOG };
}

async function loaded(size?: { cx: number; cy: number }): Promise<DeckTemplate> {
  const template = await loadDeckTemplate(await templateSource(size), 16 / 9);
  if (!template) throw new Error("template not loaded");
  return template;
}

describe("templateHideCss", () => {
  it("hides the layout parts of the slides that name a layout, and what is inside them", () => {
    const css = templateHideCss(["Title Slide", 'Say "hi" \\ now']);
    expect(css).toContain(
      '[data-deck] > [data-slide][data-layout="Title Slide"] [data-layout-part] *'
    );
    expect(css).toContain('[data-layout="Say \\"hi\\" \\\\ now"]');
    expect(css).toContain("{ visibility: hidden !important; }");
    expect(templateHideCss([])).toBe("");
  });
});

describe("loadDeckTemplate", () => {
  it("offers the catalog's layouts that the file has", async () => {
    const template = await loaded();
    expect([...template.layouts]).toEqual([...NORTHWIND_LAYOUTS]);
    expect(template).toMatchObject({
      name: "Northwind Sample.potx",
      ratio: "16:9",
      letterboxed: false
    });
    expect(
      resolveSlideLayouts(["Title Slide", "Not in the file", undefined, "Blank"], template)
    ).toEqual(["Title Slide", undefined, undefined, "Blank"]);
  });

  it("says when the template's slide has another shape than the deck's", async () => {
    expect((await loaded({ cx: 9_144_000, cy: 6_858_000 })).letterboxed).toBe(true);
    expect((await loaded({ cx: 9_144_000, cy: 5_143_500 })).letterboxed).toBe(false);
  });

  it("is null without a template or when its file is gone", async () => {
    expect(await loadDeckTemplate(undefined, 16 / 9)).toBeNull();
    const source = await templateSource();
    expect(
      await loadDeckTemplate({ ...source, file: `${source.file}.missing` }, 16 / 9)
    ).toBeNull();
  });

  it("plans no layouts of its own", () => {
    expect(noMasterPlan([[1, 2], [], [3]])).toEqual({
      layouts: [],
      slides: [{ moved: [false, false] }, { moved: [] }, { moved: [false] }]
    });
  });
});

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

const textBox = (runs: ReturnType<typeof run>[]): DeckTextBox => ({
  x: 192,
  y: 108,
  w: 960,
  h: 120,
  wrap: true,
  rtl: false,
  indentPx: 0,
  paragraphs: [{ runs, align: "left", lineHeightPx: 48, spaceBeforePx: 0, level: 0 }]
});

const slideText = (boxes: DeckTextBox[]): DeckSlideText => ({ width: 1920, height: 1080, boxes });

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><path d="M0 0h8v8z"/></svg>';

const mark = (id: number, extra: Partial<SlideLayer> = {}): SlideLayer => ({
  id,
  mode: "atomic",
  image: TINY_PNG,
  x: 1700,
  y: 40,
  w: 120,
  h: 60,
  key: id,
  ...extra
});

const slide = (index: number, extra: object = {}) => ({
  image: Buffer.concat([TINY_PNG, Buffer.from([index])]),
  text: slideText([textBox([run(`Slide ${index}`)])]),
  // the same mark on every slide: a plain export moves it into a layout
  layers: [mark(0)],
  notes: "",
  ...extra
});

const layoutNames = (pkg: OoxmlPackage): string[] =>
  pkg
    .names()
    .filter((n) => /^ppt\/slideLayouts\/slideLayout\d+\.xml$/.test(n))
    .map((n) => /<p:cSld name="([^"]*)"/.exec(pkg.text(n)!)![1]!);

const slideLayoutName = (pkg: OoxmlPackage, n: number): string => {
  const target = /Target="\.\.\/slideLayouts\/(slideLayout\d+\.xml)"/.exec(
    pkg.text(`ppt/slides/_rels/slide${n}.xml.rels`)!
  )![1]!;
  return /<p:cSld name="([^"]*)"/.exec(pkg.text(`ppt/slideLayouts/${target}`)!)![1]!;
};

describe("buildEditableDeck on a template", () => {
  const captures = (withTemplate: boolean) => [
    slide(1, {
      ...(withTemplate ? { templateLayout: "Title Slide" } : {}),
      text: slideText([textBox([run("Open "), run("next", { link: { slide: 2 } })])]),
      layers: [mark(0), mark(1, { source: { kind: "svg", svg: SVG, transparency: 0 } })],
      notes: "Welcome the guests."
    }),
    slide(2, { ...(withTemplate ? { templateLayout: "Agenda & Notes" } : {}) }),
    slide(3)
  ];

  it("keeps every part on its slide and defines no layouts of its own", async () => {
    const plain = await OoxmlPackage.open(await buildEditableDeck(captures(false), "plain"));
    expect(layoutNames(plain).length).toBeGreaterThan(0);
    const template = await loaded();
    const built = await OoxmlPackage.open(
      await buildEditableDeck(captures(true), "northwind", [], template)
    );
    // the template's own three layouts, none of ours
    expect(layoutNames(built)).toEqual(["Title Slide", "Agenda &amp; Notes", "Blank"]);
    for (const n of [1, 2, 3])
      expect(built.text(`ppt/slides/slide${n}.xml`)).toContain('name="Picture 1"');
    expect([1, 2, 3].map((n) => slideLayoutName(built, n))).toEqual([
      "Title Slide",
      "Agenda &amp; Notes",
      "Blank"
    ]);
  });

  it("paints no background on a slide with a layout and keeps the picture of one without", async () => {
    const built = await OoxmlPackage.open(
      await buildEditableDeck(captures(true), "northwind", [], await loaded())
    );
    expect(built.text("ppt/slides/slide1.xml")).not.toContain("<p:bg>");
    expect(built.text("ppt/slides/slide2.xml")).not.toContain("<p:bg>");
    expect(built.text("ppt/slides/slide3.xml")).toContain("<p:bg>");
    expect(built.text("ppt/slides/slide3.xml")).toMatch(/<p:bg><p:bgPr><a:blipFill\b/);
    // the master's logo is still the template's
    expect(built.has("ppt/media/logo.png")).toBe(true);
  });

  it("carries svg pictures with their png fallback, links to later slides and notes", async () => {
    const built = await OoxmlPackage.open(
      await buildEditableDeck(captures(true), "northwind", [], await loaded())
    );
    const xml = built.text("ppt/slides/slide1.xml")!;
    const rels = built.text("ppt/slides/_rels/slide1.xml.rels")!;
    const svgRid = /<asvg:svgBlip[^>]*r:embed="(rId\d+)"/.exec(xml)?.[1];
    expect(svgRid).toBeDefined();
    const svgTarget = new RegExp(`Id="${svgRid}"[^>]*Target="\\.\\./media/([^"]+)"`).exec(
      rels
    )?.[1];
    expect(svgTarget).toMatch(/\.svg$/);
    expect(built.text(`ppt/media/${svgTarget}`)).toContain("<svg");
    expect(built.text("[Content_Types].xml")).toMatch(/Extension="svg"/i);
    // the picture's own blip is the png fallback
    const pic = /<p:pic>(?:(?!<\/p:pic>)[\s\S])*asvg:svgBlip[\s\S]*?<\/p:pic>/.exec(xml)![0];
    const blip = /<a:blip r:embed="(rId\d+)"/.exec(pic)![1]!;
    expect(new RegExp(`Id="${blip}"[^>]*Target="\\.\\./media/[^"]+\\.png"`).test(rels)).toBe(true);
    // the link on slide 1 jumps to slide 2, which is written later
    expect(xml).toContain("hlinksldjump");
    expect(rels).toMatch(/Type="[^"]*\/slide" Target="slide2\.xml"/);
    expect(built.text("ppt/slides/slide2.xml")).toContain("Slide 2");
    const notes = built
      .names()
      .filter((n) => /^ppt\/notesSlides\/notesSlide\d+\.xml$/.test(n))
      .map((n) => built.text(n)!);
    expect(notes.filter((text) => text.includes("Welcome the guests."))).toHaveLength(1);
  });

  it("puts the deck's fonts into the template's presentation, once", async () => {
    const eot = (tag: string) => Buffer.from(`EOT-${tag}`);
    const body = await buildEditableDeck(
      captures(true),
      "northwind",
      [
        { family: "Brand Sans", bold: false, italic: false, eot: eot("r") },
        { family: "Brand Sans", bold: true, italic: false, eot: eot("b") }
      ],
      await loaded()
    );
    const built = await OoxmlPackage.open(body);
    const presentation = built.text("ppt/presentation.xml")!;
    expect(presentation.match(/embedTrueTypeFonts="1"/g)).toHaveLength(1);
    expect(presentation.match(/<p:embeddedFontLst>/g)).toHaveLength(1);
    expect(presentation).toContain('<p:font typeface="Brand Sans"/>');
    // the template's presentation had no notes size: the list needs one before it
    expect(presentation).toMatch(/<p:notesSz [^>]*\/><p:embeddedFontLst>/);
    expect(presentation.match(/<p:notesSz /g)).toHaveLength(1);
    expect(Buffer.from(built.bytes("ppt/fonts/font1.fntdata")!).toString()).toBe("EOT-r");
    expect(built.text("ppt/_rels/presentation.xml.rels")).toContain("fonts/font2.fntdata");
    expect(built.text("[Content_Types].xml")!.match(/Extension="fntdata"/g)).toHaveLength(1);
  });
});

describe("embedFontsInPptx on a package that embeds fonts already", () => {
  it("adds to its list, keeps its parts and skips a family it has", async () => {
    const pkg = await OoxmlPackage.open(northwindTemplate());
    const presentation = pkg.text("ppt/presentation.xml")!;
    pkg.setText(
      "ppt/presentation.xml",
      presentation
        .replace("<p:presentation ", '<p:presentation embedTrueTypeFonts="1" ')
        .replace(
          "</p:presentation>",
          '<p:notesSz cx="6858000" cy="9144000"/><p:embeddedFontLst><p:embeddedFont><p:font typeface="Brand Sans"/><p:regular r:id="rIdFont1"/></p:embeddedFont></p:embeddedFontLst></p:presentation>'
        )
    );
    pkg.setBytes("ppt/fonts/font1.fntdata", Buffer.from("EOT-own"));
    pkg.addRelationship(
      "ppt/presentation.xml",
      "http://schemas.openxmlformats.org/officeDocument/2006/relationships/font",
      "fonts/font1.fntdata"
    );
    pkg.setText(
      "[Content_Types].xml",
      pkg
        .text("[Content_Types].xml")!
        .replace(
          "<Override",
          '<Default Extension="fntdata" ContentType="application/x-fontdata"/><Override'
        )
    );
    const out = await OoxmlPackage.open(
      embedFontsInPptx(pkg.toBuffer(), [
        { family: "brand sans", bold: false, italic: false, eot: Buffer.from("EOT-dupe") },
        { family: "Other", bold: false, italic: false, eot: Buffer.from("EOT-other") }
      ])
    );
    const text = out.text("ppt/presentation.xml")!;
    expect(text.match(/embedTrueTypeFonts=/g)).toHaveLength(1);
    expect(text.match(/<p:embeddedFontLst>/g)).toHaveLength(1);
    expect(text.match(/typeface="Brand Sans"/g)).toHaveLength(1);
    expect(text).toContain('<p:font typeface="Other"/><p:regular r:id="rIdFont2"/>');
    expect(Buffer.from(out.bytes("ppt/fonts/font1.fntdata")!).toString()).toBe("EOT-own");
    expect(Buffer.from(out.bytes("ppt/fonts/font2.fntdata")!).toString()).toBe("EOT-other");
    expect(out.text("[Content_Types].xml")!.match(/Extension="fntdata"/g)).toHaveLength(1);
  });

  it("returns the file as it is when it has every family already", async () => {
    const pkg = await OoxmlPackage.open(northwindTemplate());
    pkg.setText(
      "ppt/presentation.xml",
      pkg
        .text("ppt/presentation.xml")!
        .replace(
          "</p:presentation>",
          '<p:embeddedFontLst><p:embeddedFont><p:font typeface="Brand Sans"/></p:embeddedFont></p:embeddedFontLst></p:presentation>'
        )
    );
    const bytes = pkg.toBuffer();
    expect(
      embedFontsInPptx(bytes, [
        { family: "Brand Sans", bold: false, italic: false, eot: Buffer.from("x") }
      ])
    ).toBe(bytes);
  });
});

describe("export note of a template deck", () => {
  it("names the template, the slides without a layout and the letterboxing", () => {
    const base = { name: "Northwind Sample.potx", layoutFallbacks: [2, 5], ratio: "4:3" };
    expect(exportNote([], [], [], [], { ...base, letterboxed: true })).toBe(
      "template=Northwind%20Sample.potx;template-layout-fallbacks=2,5;template-letterboxed=4:3"
    );
    expect(exportNote([3], [], [], [], { ...base, layoutFallbacks: [], letterboxed: false })).toBe(
      "image-only-slides=3;template=Northwind%20Sample.potx"
    );
  });
});

const STAGE = readFileSync(
  new URL("../../../design-pack/parts/deck-stage.html", import.meta.url),
  "utf8"
);
const STAGE_STYLE = /<style data-deck-stage>[\s\S]*?<\/style>/.exec(STAGE)![0];
const STAGE_SCRIPT = /<script data-deck-stage>[\s\S]*?<\/script>/.exec(STAGE)![0];

const BAR_DRAWING = `<svg viewBox="0 0 600 300" width="600" height="300"><rect x="40" y="40" width="80" height="220" fill="#2f6fed"/><rect x="160" y="100" width="80" height="160" fill="#2f6fed"/><text x="40" y="285" font-size="18">Nord</text><text x="160" y="285" font-size="18">Sued</text></svg>`;
const BAR_DECLARATION = JSON.stringify({
  kind: "bar",
  title: "Umsatz",
  categories: ["Nord", "Sued"],
  series: [{ name: "Umsatz", values: [4, 7] }]
});

/** A deck for the "Northwind Sample" template: slides on layouts, chrome marked, one slide with no layout. */
const DECK = `<!doctype html><html><head><title>Harbor</title>${STAGE_STYLE}
<style>
  body { margin: 0; font-family: Arial, sans-serif; }
  [data-slide] { background: #fdf6e3; color: #102a43; }
  h1 { position: absolute; left: 160px; top: 180px; width: 1200px; margin: 0; font: 700 72px/1.1 Arial; }
  .band { position: absolute; left: 0; top: 0; width: 1920px; height: 120px; background: #0b2545; }
  .mark { position: absolute; right: 100px; top: 30px; width: 160px; height: 60px; background: #ff9f1c; }
  .foot { position: absolute; left: 160px; bottom: 40px; font: 400 24px Arial; color: #555555; }
  .free { position: absolute; left: 160px; top: 400px; width: 600px; height: 300px; }
  table { position: absolute; left: 900px; top: 400px; border-collapse: collapse; font: 400 28px Arial; }
  td { border: 2px solid #102a43; padding: 8px 16px; }
</style></head><body>
<div data-deck>
  <section data-slide data-layout="Title Slide">
    <div class="band" data-layout-part></div>
    <div class="mark" data-layout-part></div>
    <h1>Harbor update</h1>
    <p class="foot" data-layout-part>Northwind Sample</p>
    <aside data-notes><p>Say hello.</p></aside>
  </section>
  <section data-slide data-layout="Agenda &amp; Notes">
    <div class="band" data-layout-part></div>
    <h1>Agenda</h1>
    <div class="free" data-mokun-chart>${BAR_DRAWING}
      <script type="application/json" data-mokun-chart-data>${BAR_DECLARATION}</script></div>
    <table><tr><td>Berth</td><td>Free</td></tr><tr><td>North</td><td>3</td></tr></table>
    <a href="https://example.test/agenda"><span style="position:absolute;left:160px;top:760px;font:400 28px Arial">Full agenda</span></a>
    <p class="foot" data-layout-part>Northwind Sample</p>
  </section>
  <section data-slide data-layout="No such layout">
    <div class="band" data-layout-part></div>
    <h1>Appendix</h1>
  </section>
  <section data-slide>
    <h1>Back matter</h1>
    <svg class="free" style="top:420px" width="120" height="120" viewBox="0 0 24 24"><path d="M12 2 L22 22 L2 22 Z" fill="#c1512f"/></svg>
  </section>
</div>${STAGE_SCRIPT}</body></html>`;

/** Names of the package's XML parts that do not parse. */
async function malformedParts(pkg: OoxmlPackage): Promise<string[]> {
  const parts = pkg
    .names()
    .filter((name) => /\.(?:xml|rels)$/.test(name))
    .map((name) => [name, pkg.text(name)]);
  return withRenderPage({ javaScript: true }, (page) =>
    page.evaluate(
      `(${JSON.stringify(parts)}).filter(([, text]) =>
        new DOMParser().parseFromString(text, "application/xml").querySelector("parsererror"))
        .map(([name]) => name)`
    )
  ) as Promise<string[]>;
}

describe.skipIf(!chromiumAvailable())("editable export on a template (Chromium)", () => {
  it("hides the layout parts of a slide that names a layout, and shows them for a picture", async () => {
    const template = await loaded();
    const visibility = (page: Parameters<typeof installTemplateHide>[0]) =>
      page.evaluate(
        `[...document.querySelectorAll("[data-layout-part]")].map((el) => getComputedStyle(el).visibility)`
      );
    const html = `<!doctype html><body><div data-deck>
      <section data-slide data-layout="Title Slide"><p data-layout-part>Chrome <b>bold</b></p></section>
      <section data-slide data-layout="Unknown"><p data-layout-part>Chrome</p></section>
    </div></body>`;
    const seen = await withRenderPage({ javaScript: true }, async (page) => {
      await page.setContent(html);
      await installTemplateHide(page, template);
      const hidden = await visibility(page);
      const shown = await withLayoutPartsShown(page, () => visibility(page));
      return { hidden, shown, after: await visibility(page) };
    });
    expect(seen).toEqual({
      hidden: ["hidden", "visible"],
      shown: ["visible", "visible"],
      after: ["hidden", "visible"]
    });
  }, 60_000);

  it("hides the layout parts, puts slides on their layouts and falls back to the blank one", async () => {
    const source = await templateSource();
    const deck = await exportEditableDeck(DECK, { title: "harbor", template: source });
    expect(deck).not.toBeNull();
    expect(deck!.template).toEqual({
      name: "Northwind Sample.potx",
      layoutFallbacks: [3, 4],
      ratio: "16:9",
      letterboxed: false
    });
    expect(deck!.pictureSlides).toEqual([]);
    const pkg = await OoxmlPackage.open(deck!.body);
    const slideXml = (n: number) => pkg.text(`ppt/slides/slide${n}.xml`)!;
    expect([1, 2, 3, 4].map((n) => slideLayoutName(pkg, n))).toEqual([
      "Title Slide",
      "Agenda &amp; Notes",
      "Blank",
      "Blank"
    ]);
    // the chrome the slide declared is not on the slide: no text, no picture of the band or mark
    expect(slideXml(1)).toContain("Harbor update");
    expect(slideXml(1)).not.toContain("Northwind Sample");
    expect(slideXml(2)).not.toContain("Northwind Sample");
    expect(slideXml(1)).not.toContain("<p:pic>");
    expect(slideXml(1)).not.toContain('name="Shape');
    // resolved slides have no background of their own; the others keep theirs
    expect(slideXml(1)).not.toContain("<p:bg>");
    expect(slideXml(2)).not.toContain("<p:bg>");
    expect(slideXml(3)).toContain("<p:bg>");
    expect(slideXml(4)).toContain("<p:bg>");
    // an unknown layout keeps its chrome as the slide painted it
    expect(slideXml(3)).toContain("<p:bg>");
    // charts, tables, links, svg and notes travel into the template package
    expect(pkg.names().some((n) => /^ppt\/charts\/chart\d+\.xml$/.test(n))).toBe(true);
    expect(pkg.names().some((n) => /^ppt\/embeddings\/.+\.xlsx$/.test(n))).toBe(true);
    expect(slideXml(2)).toContain("<a:tbl>");
    expect(pkg.text("ppt/slides/_rels/slide2.xml.rels")).toContain(
      'Target="https://example.test/agenda"'
    );
    expect(pkg.names().some((n) => n.startsWith("ppt/media/") && n.endsWith(".svg"))).toBe(true);
    expect(
      pkg
        .names()
        .filter((n) => /^ppt\/notesSlides\//.test(n))
        .some((n) => pkg.text(n)!.includes("Say hello."))
    ).toBe(true);
    expect(pkg.has("ppt/media/logo.png")).toBe(true);
    expect(await malformedParts(pkg)).toEqual([]);
  }, 120_000);

  it("exports through the artifact export with the template's note", async () => {
    const root = makeTempDirSync("mokun-template-deck-");
    const page = path.join(root, "harbor.html");
    writeFileSync(page, DECK);
    const source = await templateSource();
    const exported = await exportHtmlArtifact(page, "pptx", root, {}, source);
    if (!exported.ok) throw new Error("export failed");
    expect(exported.note).toBe("template=Northwind%20Sample.potx;template-layout-fallbacks=3,4");
  }, 120_000);

  it("fits the slides into a template of another ratio and says so", async () => {
    const root = makeTempDirSync("mokun-template-deck-");
    const page = path.join(root, "harbor.html");
    writeFileSync(page, DECK);
    const frame = { cx: 9_144_000, cy: 6_858_000 };
    const source = { ...(await templateSource(frame)), catalog: { ...CATALOG, slideRatio: "4:3" } };
    const exported = await exportHtmlArtifact(page, "pptx", root, {}, source);
    if (!exported.ok) throw new Error("export failed");
    expect(exported.note).toBe(
      "template=Northwind%20Sample.potx;template-layout-fallbacks=3,4;template-letterboxed=4:3"
    );
    const pkg = await OoxmlPackage.open(exported.body);
    expect(pkg.text("ppt/presentation.xml")).toContain(
      `<p:sldSz cx="${frame.cx}" cy="${frame.cy}"`
    );
    // every shape of the first slide lies inside the 4:3 frame
    for (const m of pkg
      .text("ppt/slides/slide1.xml")!
      .matchAll(/<a:off x="(-?\d+)" y="(-?\d+)"\/>\s*<a:ext cx="(\d+)" cy="(\d+)"/g)) {
      const [x, y, cx, cy] = m.slice(1).map(Number) as [number, number, number, number];
      expect(x).toBeGreaterThanOrEqual(0);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(x + cx).toBeLessThanOrEqual(frame.cx + 1);
      expect(y + cy).toBeLessThanOrEqual(frame.cy + 1);
    }
  }, 120_000);
});
