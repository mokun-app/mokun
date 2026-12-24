import { createRequire } from "node:module";
import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { strFromU8, unzipSync } from "fflate";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { exportHtmlArtifact } from "./artifact-export.js";
import { exportEditableDeck, type EditableDeck } from "./artifact-export-pptx-editable.js";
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

const PIXEL = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==";

const DECK = `<!doctype html><html><head><title>Table test</title>${STAGE_STYLE}
<style>
  body { margin: 0; font-family: Georgia, serif; }
  [data-slide] { background: #f8fafc; color: #0f172a; }
  .card { position: absolute; left: 160px; top: 140px; width: 1400px; padding: 32px;
          box-sizing: border-box; background: #ffffff; border: 2px solid #94a3b8; border-radius: 24px; }
  .card h2 { margin: 0 0 20px; font: 700 44px/1.2 Georgia, serif; }
  .free { position: absolute; left: 160px; top: 200px; width: 900px; }
  table { font: 26px Verdana, sans-serif; }
  table.sales { width: 100%; border-collapse: collapse; }
  table.sales th { background: #1e3a8a; color: #ffffff; text-align: left; padding: 14px 20px;
                   border-bottom: 3px solid #0f172a; }
  table.sales td { padding: 12px 20px; border-bottom: 1px solid #cbd5e1; }
  table.sales tbody tr:nth-child(even) td { background: #f1f5f9; }
  table.sales td.num { text-align: right; }
  table.sales td:first-child { border-left: 4px solid #1e3a8a; }
  table.sales a { color: #2563eb; }
  table.plain td, table.plain th { padding: 10px 18px; }
</style></head><body>
<div data-deck>
  <section data-slide>
    <div class="card"><h2>Quarterly sales</h2>
      <table class="sales">
        <thead><tr><th colspan="2">Region</th><th>Q1</th><th>Q2</th></tr></thead>
        <tbody>
          <tr><td rowspan="2">North</td><td>Alpha</td><td class="num">12.5</td><td class="num">14.0</td></tr>
          <tr><td>Beta</td><td class="num">8.1</td><td class="num"><a href="https://example.com/beta">9.9</a></td></tr>
          <tr><td>South</td><td>Gamma</td><td class="num">3.2</td><td class="num">4.4</td></tr>
        </tbody>
      </table>
    </div>
  </section>
  <section data-slide>
    <div class="free"><table class="plain" style="border-collapse: collapse">
      <tr><th>Item</th><th>Look</th></tr>
      <tr><td>Marble</td><td><img src="${PIXEL}" width="40" height="40" alt=""></td></tr>
    </table></div>
  </section>
  <section data-slide>
    <div class="free"><table class="plain" style="border-collapse: separate; border-spacing: 8px">
      <tr><th>Item</th><th>Count</th></tr>
      <tr><td>Marble</td><td>4</td></tr>
    </table></div>
  </section>
  <section data-slide>
    <div class="free" role="table">
      <div role="row" style="display: grid; grid-template-columns: 300px 200px">
        <div role="columnheader" style="background: #dbeafe; padding: 10px 18px; font: 700 26px Verdana">Tool</div>
        <div role="columnheader" style="background: #dbeafe; padding: 10px 18px; font: 700 26px Verdana">Uses</div>
      </div>
      <div role="row" style="display: grid; grid-template-columns: 300px 200px">
        <div role="cell" style="padding: 10px 18px; font: 26px Verdana">Hammer</div>
        <div role="cell" style="padding: 10px 18px; font: 26px Verdana">7</div>
      </div>
    </div>
  </section>
  <section data-slide>
    <div class="free" role="table">
      <div role="row" style="display: grid; gap: 12px; grid-template-columns: 300px 200px">
        <div role="cell" style="background: #dbeafe; padding: 10px 18px; font: 26px Verdana">Tool</div>
        <div role="cell" style="background: #dbeafe; padding: 10px 18px; font: 26px Verdana">Uses</div>
      </div>
    </div>
  </section>
  <section data-slide>
    <div class="free" style="isolation: isolate">
      <div style="position: absolute; z-index: -1; left: -20px; top: -20px; width: 420px; height: 200px; background: #fde68a"></div>
      <table class="plain" style="border-collapse: collapse">
        <tr><th>Item</th><th>Count</th></tr>
        <tr><td>Marble</td><td>4</td></tr>
      </table>
      <div style="position: absolute; z-index: 2; left: 300px; top: 0; background: #be123c; color: #ffffff; padding: 4px 10px; font: 700 22px Verdana">NEW</div>
    </div>
  </section>
</div>${STAGE_SCRIPT}</body></html>`;

const slideXml = (files: Record<string, Uint8Array>, n: number): string =>
  strFromU8(files[`ppt/slides/slide${n}.xml`]!);

const frameOf = (xml: string): string => /<p:graphicFrame>[\s\S]*?<\/p:graphicFrame>/.exec(xml)![0];

describe.skipIf(!chromiumAvailable())("tables in the editable deck (Chromium)", () => {
  let deck: EditableDeck;
  let files: Record<string, Uint8Array>;

  beforeAll(async () => {
    const result = await exportEditableDeck(DECK, { title: "tables" });
    if (!result) throw new Error("no editable deck");
    deck = result;
    files = unzipSync(new Uint8Array(deck.body));
    if (process.env.MOKUN_KEEP_TABLE_DECK)
      writeFileSync(process.env.MOKUN_KEEP_TABLE_DECK, deck.body);
  }, 120_000);

  it("takes the styled table and the ARIA table, and keeps the others as they were", () => {
    expect(deck.slideCount).toBe(6);
    expect(deck.pictureSlides).toEqual([]);
    expect(deck.tableFallbacks).toEqual([
      { slide: 2, reason: "content" },
      { slide: 3, reason: "spacing" },
      { slide: 5, reason: "layout" }
    ]);
    for (const n of [1, 4]) expect(slideXml(files, n)).toContain("<a:tbl>");
    for (const n of [2, 3, 5]) expect(slideXml(files, n)).not.toContain("<a:tbl>");
  });

  it("writes the grid, spans, fills, borders, padding and anchors the page shows", () => {
    const frame = frameOf(slideXml(files, 1));
    const widths = [...frame.matchAll(/<a:gridCol w="(\d+)"/g)].map((m) => Number(m[1]));
    expect(widths).toHaveLength(4);
    const cx = Number(/<p:xfrm><a:off [^>]*\/><a:ext cx="(\d+)"/.exec(frame)![1]);
    expect(Math.abs(widths.reduce((a, b) => a + b, 0) - cx)).toBeLessThanOrEqual(4);
    expect([...frame.matchAll(/<a:tr h="(\d+)"/g)]).toHaveLength(4);

    expect(frame).toMatch(/<a:tc gridSpan="2">/);
    expect(frame).toMatch(/<a:tc hMerge="1">/);
    expect(frame).toMatch(/<a:tc rowSpan="2">/);
    expect(frame).toMatch(/<a:tc vMerge="1">/);
    expect((frame.match(/<a:tc[ >]/g) ?? []).length).toBe(16);

    // header fill and zebra fill
    expect(frame).toContain('<a:srgbClr val="1E3A8A"/>');
    expect(frame).toContain('<a:srgbClr val="F1F5F9"/>');
    // 3px rule under the header, 1px hairlines, 4px bar on the first column
    expect(frame).toMatch(/<a:lnB w="19050"[^>]*><a:solidFill><a:srgbClr val="0F172A"\/>/);
    expect(frame).toMatch(/<a:lnB w="6350"[^>]*><a:solidFill><a:srgbClr val="CBD5E1"\/>/);
    expect(frame).toMatch(/<a:lnL w="25400"[^>]*><a:solidFill><a:srgbClr val="1E3A8A"\/>/);
    // 20px side padding = 127000 EMU, plus the half border the collapsed model keeps inside the cell
    expect(frame).toMatch(/marL="12700\d" marR="12700\d" marT="\d+" marB="\d+" anchor="ctr"/);
    expect(frame).toContain('marL="1397');
    // numbers right-aligned
    expect(frame).toMatch(/algn="r"[\s\S]*?<a:t>12\.5<\/a:t>/);
  });

  it("writes the cells' text as runs, with the link a cell holds", () => {
    const xml = slideXml(files, 1);
    const frame = frameOf(xml);
    for (const text of ["Region", "Q1", "North", "Alpha", "Beta", "14.0", "Gamma", "4.4"]) {
      expect(frame).toContain(`<a:t>${text}</a:t>`);
    }
    expect(frame).toContain('typeface="Verdana"');
    expect(frame).toMatch(/<a:hlinkClick r:id="rId\d+"[\s\S]*?<a:t>9\.9<\/a:t>/);
    const rels = strFromU8(files["ppt/slides/_rels/slide1.xml.rels"]!);
    expect(rels).toContain('Target="https://example.com/beta"');
    // no loose text box repeats a cell
    const outside = xml.replace(frame, "");
    expect(outside).not.toContain("<a:t>Alpha</a:t>");
    expect(outside).not.toContain("<a:t>12.5</a:t>");
    // the heading is not part of the table
    expect(outside).toContain("<a:t>Quarterly sales</a:t>");
  });

  it("puts the table in its card's group and leaves its cells out of pictures", () => {
    const xml = slideXml(files, 1);
    const group = /<p:grpSp>[\s\S]*<\/p:grpSp>/.exec(xml)?.[0] ?? "";
    expect(group).toContain('name="Table 1"');
    expect(group).toContain("Quarterly sales");
    // the card's own paint is the only picture: the cells' fills and rules are the table's
    expect((xml.match(/<p:pic>/g) ?? []).length).toBeLessThanOrEqual(1);
  });

  it("keeps a table with a picture in a cell as text boxes and pictures", () => {
    const xml = slideXml(files, 2);
    expect(xml).toContain("<p:pic>");
    expect(xml).toContain("<a:t>Marble</a:t>");
  });

  it("reads an ARIA table from its rendered rows and cells", () => {
    const frame = frameOf(slideXml(files, 4));
    expect([...frame.matchAll(/<a:gridCol w="(\d+)"/g)].map((m) => Number(m[1]))).toEqual([
      1_905_000, 1_270_000
    ]);
    expect(frame).toContain('<a:srgbClr val="DBEAFE"/>');
    expect(frame).toContain("<a:t>Hammer</a:t>");
    expect(frame).toContain("<a:t>7</a:t>");
  });

  it("stacks the table where the page paints it, between what lies under and over it", () => {
    const xml = slideXml(files, 6);
    const under = xml.indexOf('name="Shape 1"');
    const table = xml.indexOf("<p:graphicFrame>");
    const over = xml.indexOf("<a:t>NEW</a:t>");
    expect(under).toBeGreaterThan(-1);
    expect(table).toBeGreaterThan(under);
    expect(over).toBeGreaterThan(table);
  });

  it("reports what stayed text boxes and pictures in the export note, slide:reason", async () => {
    const root = makeTempDirSync("mokun-table-deck-");
    const page = path.join(root, "tables.html");
    writeFileSync(page, DECK);
    const exported = await exportHtmlArtifact(page, "pptx", root);
    if (!exported.ok) throw new Error("export failed");
    expect(exported.note).toBe("table-fallbacks=2:content,3:spacing,5:layout");
  }, 120_000);
});

describe.skipIf(!chromiumAvailable())("table text and the deck's fonts (Chromium)", () => {
  it("embeds the webfont a table's cells are set in, though nothing else on the slide uses it", async () => {
    const require = createRequire(import.meta.url);
    const root = makeTempDirSync("mokun-table-fonts-");
    copyFileSync(
      path.join(
        path.dirname(require.resolve("fontverter/package.json")),
        "testdata",
        "Roboto-400.woff2"
      ),
      path.join(root, "brand.woff2")
    );
    const html = DECK.replace(
      "<style>",
      `<style>@font-face { font-family: "Brand Sans"; src: url(brand.woff2) format("woff2"); font-weight: 400; }`
    )
      .replace(
        "table { font: 26px Verdana, sans-serif; }",
        'table { font: 26px "Brand Sans", sans-serif; }'
      )
      .replace(
        /<div data-deck>[\s\S]*<\/div>(?=<script data-deck-stage>)/,
        `<div data-deck><section data-slide><div class="free"><table class="plain" style="border-collapse: collapse"><tr><th>Harbor</th><th>Cranes</th></tr><tr><td>Dock</td><td>12</td></tr></table></div></section></div>`
      );
    const deck = await exportEditableDeck(html, { title: "table fonts", baseDir: root });
    expect(deck!.slideCount).toBe(1);
    expect(deck!.tableFallbacks).toEqual([]);
    expect(deck!.fonts.parts.map((part) => part.family)).toEqual(["Brand Sans"]);
    expect(deck!.fonts.missing).toEqual([]);
  }, 120_000);
});
