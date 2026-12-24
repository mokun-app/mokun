import { createRequire } from "node:module";
import { existsSync, readFileSync } from "node:fs";

import { afterAll, describe, expect, it } from "vitest";

import { buildEditableDeck, exportEditableDeck } from "./artifact-export-pptx-editable.js";
import {
  applyGradientTextPatches,
  gradientFillXml,
  type GradientTextPatches
} from "./artifact-export-pptx-gradient-text.js";
import { disposeAllWarmBrowsers } from "../browser-verify/warm-session.js";
import type { DeckPlaceholder, DeckTextBox, DeckTextRun } from "../deck/deck-slide-text-script.js";
import type { DeckTextGradient } from "../deck/deck-text-gradient.js";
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

const CORAL_TO_AMBER: DeckTextGradient = {
  angle: 135,
  stops: [
    { pos: 0, color: "FF6B6B", alpha: 1 },
    { pos: 100, color: "FF9F1C", alpha: 1 }
  ]
};

const run = (text: string, extra: Partial<DeckTextRun> = {}): DeckTextRun => ({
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

const gradientRun = (text: string, gradient = CORAL_TO_AMBER, alpha = 1): DeckTextRun =>
  run(text, { color: gradient.stops[0]!.color, alpha, gradient });

const box = (
  runs: DeckTextRun[],
  extra: Partial<DeckTextBox> = {},
  ph?: DeckPlaceholder
): DeckTextBox => ({
  x: 192,
  y: 108,
  w: 960,
  h: 120,
  wrap: true,
  rtl: false,
  indentPx: 0,
  paragraphs: [{ runs, align: "left", lineHeightPx: 48, spaceBeforePx: 0, level: 0 }],
  ...(ph ? { ph } : {}),
  ...extra
});

const slide = (boxes: DeckTextBox[]) => ({
  image: TINY_PNG,
  text: { width: 1920, height: 1080, boxes },
  layers: [],
  notes: ""
});

const slideXml = (pkg: OoxmlPackage, n: number): string => pkg.text(`ppt/slides/slide${n}.xml`)!;
const shapeOf = (xml: string, text: string): string =>
  [...xml.matchAll(/<p:sp>[\s\S]*?<\/p:sp>/g)].map((m) => m[0]).find((sp) => sp.includes(text))!;
/** The run properties of the run that says `text`. */
const runOf = (xml: string, text: string): string =>
  new RegExp(`<a:r>(<a:rPr(?:(?!<a:r>)[\\s\\S])*?</a:rPr>)<a:t>${text}</a:t>`).exec(xml)![1]!;

describe("gradientFillXml", () => {
  it("writes stops in 1/1000 percent with their alpha and the angle in OOXML terms", () => {
    expect(gradientFillXml(CORAL_TO_AMBER, 1)).toBe(
      '<a:gradFill rotWithShape="1"><a:gsLst>' +
        '<a:gs pos="0"><a:srgbClr val="FF6B6B"/></a:gs>' +
        '<a:gs pos="100000"><a:srgbClr val="FF9F1C"/></a:gs>' +
        '</a:gsLst><a:lin ang="2700000" scaled="0"/></a:gradFill>'
    );
    const faded = gradientFillXml(
      {
        angle: 90,
        stops: [
          { pos: 12.5, color: "0B2545", alpha: 0.5 },
          { pos: 100, color: "FFFFFF", alpha: 1 }
        ]
      },
      0.5
    );
    expect(faded).toContain('<a:gs pos="12500"><a:srgbClr val="0B2545"><a:alpha val="25000"/>');
    expect(faded).toContain('<a:gs pos="100000"><a:srgbClr val="FFFFFF"><a:alpha val="50000"/>');
    expect(faded).toContain('<a:lin ang="0" scaled="0"/>');
    expect(gradientFillXml({ ...CORAL_TO_AMBER, angle: 0 }, 1)).toContain('ang="16200000"');
  });
});

describe("applyGradientTextPatches", () => {
  const shape = (name: string, runs: string) =>
    `<p:sp><p:nvSpPr><p:cNvPr id="2" name="${name}"></p:cNvPr><p:cNvSpPr/><p:nvPr></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:p>${runs}</a:p></p:txBody></p:sp>`;
  const solid = (text: string) =>
    `<a:r><a:rPr lang="en-US" sz="2000"><a:solidFill><a:srgbClr val="112233"/></a:solidFill></a:rPr><a:t>${text}</a:t></a:r>`;
  const xml = `<p:spTree>${shape("Text 1", solid("One") + solid("Two"))}${shape("Text 10", solid("Ten"))}</p:spTree>`;
  const fill = { gradient: CORAL_TO_AMBER, alpha: 1 };

  it("fills the noted run of the named shape only", () => {
    const patches: GradientTextPatches = new Map([["slide:1|Text 1", [undefined, fill]]]);
    const out = applyGradientTextPatches(xml, "slide:1", patches);
    expect(out.match(/<a:gradFill/g)).toHaveLength(1);
    expect(runOf(out, "Two")).toContain("<a:gradFill");
    expect(runOf(out, "One")).toContain('<a:srgbClr val="112233"/>');
    expect(runOf(out, "Ten")).not.toContain("<a:gradFill");
  });

  it("leaves a shape alone when the runs written are not the ones noted, or another scope's", () => {
    const wrongCount: GradientTextPatches = new Map([["slide:1|Text 1", [fill]]]);
    expect(applyGradientTextPatches(xml, "slide:1", wrongCount)).toBe(xml);
    const other: GradientTextPatches = new Map([["slide:2|Text 1", [undefined, fill]]]);
    expect(applyGradientTextPatches(xml, "slide:1", other)).toBe(xml);
  });
});

describe("editable deck gradient text", () => {
  it("writes a gradient run with a gradFill beside solid runs, and the first stop's color nowhere else", async () => {
    const built = await OoxmlPackage.open(
      await buildEditableDeck(
        [
          slide([
            box([run("Revenue "), gradientRun("42%"), run(" up")]),
            box([gradientRun("Second", CORAL_TO_AMBER, 0.5)], { y: 400 })
          ])
        ],
        "gradient"
      )
    );
    const xml = slideXml(built, 1);
    expect(runOf(xml, "Revenue ")).toContain('<a:solidFill><a:srgbClr val="112233"/>');
    expect(runOf(xml, " up")).not.toContain("gradFill");
    const gradient = runOf(xml, "42%");
    expect(gradient).not.toContain("solidFill");
    expect(gradient).toContain(
      '<a:gradFill rotWithShape="1"><a:gsLst><a:gs pos="0"><a:srgbClr val="FF6B6B"/></a:gs><a:gs pos="100000"><a:srgbClr val="FF9F1C"/></a:gs></a:gsLst><a:lin ang="2700000" scaled="0"/></a:gradFill>'
    );
    expect(runOf(xml, "Second")).toContain('<a:alpha val="50000"/>');
  });

  it("keeps a gradient run in a placeholder, in a slide number field, and in a layout the slides share", async () => {
    const chrome = () => box([gradientRun("Harbor Light")], { y: 1000 });
    const built = await OoxmlPackage.open(
      await buildEditableDeck(
        [
          slide([
            box([gradientRun("Agenda")], {}, { type: "title" }),
            box([run("Docks "), gradientRun("reopened")], { y: 400 }, { type: "body", idx: 1 }),
            box([gradientRun("Page 1")], { y: 800, x: 1500 }, { type: "sldNum" }),
            chrome()
          ]),
          slide([chrome(), box([run("Second slide")])])
        ],
        "placeholders"
      )
    );
    const xml = slideXml(built, 1);
    const title = shapeOf(xml, "Agenda");
    expect(title).toContain('<p:ph type="title"/>');
    expect(runOf(title, "Agenda")).toContain("<a:gradFill");
    const body = shapeOf(xml, "reopened");
    expect(body).toContain('<p:ph type="body" idx="1"/>');
    expect(runOf(body, "Docks ")).not.toContain("gradFill");
    expect(runOf(body, "reopened")).toContain("<a:gradFill");
    const number = shapeOf(xml, "Page ");
    expect(number).toContain('<p:ph type="sldNum"/>');
    expect(number).toMatch(/<a:fld [^>]*type="slidenum"><a:rPr[^>]*><a:gradFill/);
    // the footer repeats on both slides and lives in the layout, still gradient
    expect(xml).not.toContain("Harbor Light");
    const layouts = built
      .names()
      .filter((name) => /^ppt\/slideLayouts\/slideLayout\d+\.xml$/.test(name))
      .map((name) => built.text(name)!);
    const footer = layouts.find((layout) => layout.includes("Harbor Light"))!;
    expect(runOf(footer, "Harbor Light")).toContain("<a:gradFill");
  });
});

const STAGE = readFileSync(
  new URL("../../../design-pack/parts/deck-stage.html", import.meta.url),
  "utf8"
);
const STAGE_STYLE = /<style data-deck-stage>[\s\S]*?<\/style>/.exec(STAGE)![0];
const STAGE_SCRIPT = /<script data-deck-stage>[\s\S]*?<\/script>/.exec(STAGE)![0];

const GRADIENT_TEXT =
  "background-image: linear-gradient(135deg, #ff6b6b 0%, #ff9f1c 100%); -webkit-background-clip: text; background-clip: text; -webkit-text-fill-color: transparent; color: #ff6b6b;";

const DECK = `<!doctype html><html><head><title>Harbor</title>${STAGE_STYLE}
<style>
  body { margin: 0; font-family: Arial, sans-serif; }
  [data-slide] { background: #fdf6e3; color: #102a43; }
  p { position: absolute; margin: 0; left: 160px; width: 1000px; font: 700 64px/1.2 Arial; }
  .stat { top: 120px; }
  .plain { top: 320px; }
  .mixed { top: 480px; }
  .inherit { top: 640px; }
  .radial { top: 800px; }
  .body { top: 120px; font-weight: 400; }
  .grad { ${GRADIENT_TEXT} }
</style></head><body>
<div data-deck>
  <section data-slide>
    <p class="stat"><span class="grad">42%</span></p>
    <p class="plain">Plain solid text</p>
    <p class="mixed">Growth <span class="grad" style="background-image: linear-gradient(to right, rgba(11, 37, 69, 0.5) 20%, #ff9f1c 90%)">doubled</span> again</p>
    <p class="inherit grad"><b>Whole</b> line</p>
    <p class="radial"><span class="grad" style="background-image: radial-gradient(#ff6b6b, #ff9f1c)">Radial</span></p>
  </section>
  <section data-slide>
    <p class="body" data-ph="body">Docks <span class="grad">reopened</span> early</p>
  </section>
</div>${STAGE_SCRIPT}</body></html>`;

describe.skipIf(!chromiumAvailable())(
  "gradient text through the editable export (Chromium)",
  () => {
    it("writes clipped gradient text as gradFill runs and leaves solid runs alone", async () => {
      const deck = await exportEditableDeck(DECK, { title: "gradient" });
      expect(deck).not.toBeNull();
      expect(deck!.pictureSlides).toEqual([]);
      const pkg = await OoxmlPackage.open(deck!.body);
      const first = slideXml(pkg, 1);

      const stat = runOf(first, "42%");
      expect(stat).toContain(
        '<a:gs pos="0"><a:srgbClr val="FF6B6B"/></a:gs><a:gs pos="100000"><a:srgbClr val="FF9F1C"/></a:gs>'
      );
      expect(stat).toContain('<a:lin ang="2700000" scaled="0"/>'); // CSS 135deg = OOXML 45deg

      expect(runOf(first, "Plain solid text")).not.toContain("gradFill");

      const mixedBox = shapeOf(first, "doubled");
      expect(runOf(mixedBox, "Growth ")).not.toContain("gradFill");
      const doubled = runOf(mixedBox, "doubled");
      expect(doubled).toContain('<a:gs pos="20000"><a:srgbClr val="0B2545"><a:alpha val="50000"/>');
      expect(doubled).toContain('<a:gs pos="90000"><a:srgbClr val="FF9F1C"/>');
      expect(doubled).toContain('<a:lin ang="0" scaled="0"/>'); // to right
      expect(runOf(mixedBox, " again")).not.toContain("gradFill");

      // the gradient is on the paragraph's own element: a nested run takes it too
      expect(runOf(first, "Whole")).toContain("<a:gradFill");
      expect(runOf(first, " line")).toContain("<a:gradFill");

      // a radial gradient is not a linear fill: the run keeps its first color
      const radial = runOf(first, "Radial");
      expect(radial).not.toContain("gradFill");
      expect(radial).toContain('<a:srgbClr val="FF6B6B"/>');

      // the clipped background is not painted into the slide's picture behind the text
      expect(first).not.toContain("<p:pic>");
    }, 120_000);

    it("writes a gradient run inside a declared placeholder", async () => {
      const deck = await exportEditableDeck(DECK, { title: "gradient" });
      const pkg = await OoxmlPackage.open(deck!.body);
      const second = slideXml(pkg, 2);
      const body = shapeOf(second, "reopened");
      expect(body).toContain('<p:ph type="body"/>');
      expect(runOf(body, "Docks ")).not.toContain("gradFill");
      expect(runOf(body, "reopened")).toContain('<a:lin ang="2700000" scaled="0"/>');
      expect(runOf(body, " early")).not.toContain("gradFill");
    }, 120_000);
  }
);
