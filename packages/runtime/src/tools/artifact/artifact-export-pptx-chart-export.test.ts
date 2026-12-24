import { createRequire } from "node:module";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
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

const BARS = [
  ["Nord", 4],
  ["Sued", 7],
  ["Ost", 5]
] as const;

/** A bar chart drawn as SVG: a bar and a label per category, whatever the declaration says. */
const barDrawing = `<svg viewBox="0 0 900 480" width="900" height="480" font-family="Verdana, sans-serif" font-size="26" fill="#334155">
  ${BARS.map(
    ([name, value], i) =>
      `<rect x="${80 + i * 260}" y="${420 - value * 50}" width="180" height="${value * 50}" fill="#2f6fed"/>` +
      `<text x="${100 + i * 260}" y="460">${name}</text>`
  ).join("")}
</svg>`;

const BAR_DECLARATION = JSON.stringify({
  kind: "bar",
  categories: BARS.map(([name]) => name),
  series: [{ name: "Umsatz", values: BARS.map(([, value]) => value), color: "var(--accent)" }],
  unit: "Mio",
  axis: { min: 0, grid: "#cbd5e1" },
  title: "Umsatz nach Region"
});

const RING_DECLARATION = JSON.stringify({
  kind: "doughnut",
  categories: ["Alpha", "Beta", "Gamma"],
  series: [{ name: "Anteil", values: [50, 30, 20] }],
  colors: ["#ef476f", "#ffd166", "#06d6a0"],
  labels: true
});

const ringDrawing = `<svg viewBox="0 0 400 400" width="500" height="500" font-family="Verdana, sans-serif" font-size="24">
  <circle cx="200" cy="200" r="150" fill="none" stroke="#ef476f" stroke-width="60"/>
  <text x="150" y="210">Alpha 50</text></svg>`;

const DECK = `<!doctype html><html><head><title>Chart test</title>${STAGE_STYLE}
<style>
  :root { --accent: #2f6fed; }
  body { margin: 0; font-family: Georgia, serif; }
  [data-slide] { background: #f8fafc; color: #0f172a; }
  .card { position: absolute; left: 160px; top: 160px; width: 1100px; height: 700px; padding: 32px;
          box-sizing: border-box; background: #ffffff; border: 2px solid #94a3b8; border-radius: 24px; }
  .card h2 { margin: 0; font: 700 44px/1.2 Georgia, serif; }
  .chart { position: absolute; left: 80px; top: 140px; width: 900px; height: 480px; }
  .free { position: absolute; left: 400px; top: 200px; width: 500px; height: 500px; }
</style></head><body>
<div data-deck>
  <section data-slide>
    <div class="card"><h2>Revenue by region</h2>
      <div class="chart" data-mokun-chart>${barDrawing}
        <script type="application/json" data-mokun-chart-data>${BAR_DECLARATION}</script></div>
    </div>
  </section>
  <section data-slide>
    <div class="free" data-mokun-chart="share">${ringDrawing}</div>
    <script type="application/json" id="share" data-mokun-chart-data>${RING_DECLARATION}</script>
  </section>
  <section data-slide>
    <div class="free">${ringDrawing}</div>
  </section>
  <section data-slide>
    <div class="free" data-mokun-chart>${ringDrawing}
      <script type="application/json" data-mokun-chart-data>{"kind":"radar","categories":["a"],"series":[{"name":"s","values":[1]}]}</script></div>
  </section>
  <section data-slide>
    <div class="free" style="transform: rotate(-3deg)" data-mokun-chart>${ringDrawing}
      <script type="application/json" data-mokun-chart-data>${RING_DECLARATION}</script></div>
  </section>
</div>${STAGE_SCRIPT}</body></html>`;

const slideXml = (files: Record<string, Uint8Array>, n: number): string =>
  strFromU8(files[`ppt/slides/slide${n}.xml`]!);

const chartParts = (files: Record<string, Uint8Array>): string[] =>
  Object.keys(files)
    .filter((name) => /^ppt\/charts\/chart\d+\.xml$/.test(name))
    .sort();

describe.skipIf(!chromiumAvailable())("declared charts in the editable deck (Chromium)", () => {
  let deck: EditableDeck;
  let files: Record<string, Uint8Array>;

  beforeAll(async () => {
    const result = await exportEditableDeck(DECK, { title: "charts" });
    if (!result) throw new Error("no editable deck");
    deck = result;
    files = unzipSync(new Uint8Array(deck.body));
    if (process.env.MOKUN_KEEP_CHART_DECK)
      writeFileSync(process.env.MOKUN_KEEP_CHART_DECK, deck.body);
  }, 120_000);

  it("exports the declared charts as native charts and keeps the others as pictures", () => {
    expect(deck.slideCount).toBe(5);
    expect(deck.pictureSlides).toEqual([]);
    expect(deck.chartFallbacks).toEqual([
      { slide: 4, reason: "kind" },
      { slide: 5, reason: "layout" }
    ]);
    // two declared charts: slides 1 and 2
    expect(chartParts(files)).toHaveLength(2);
    expect(slideXml(files, 1)).toContain("<p:graphicFrame>");
    expect(slideXml(files, 2)).toContain("<p:graphicFrame>");
    expect(slideXml(files, 3)).not.toContain("<p:graphicFrame>");
    expect(slideXml(files, 4)).not.toContain("<p:graphicFrame>");
  });

  it("writes the bar chart with the declared data, the page's colour and its text look", () => {
    const xml = strFromU8(files[chartParts(files)[0]!]!);
    expect(xml).toContain("<c:barChart>");
    for (const [name, value] of BARS) {
      expect(xml).toContain(`<c:v>${name}</c:v>`);
      expect(xml).toContain(`<c:v>${value}</c:v>`);
    }
    // var(--accent) resolved by the page
    expect(xml).toContain('<a:srgbClr val="2F6FED"/>');
    expect(xml).toContain('latin typeface="Verdana"');
    expect(xml).toContain('<a:srgbClr val="334155"/>');
    expect(xml).toContain('<a:srgbClr val="CBD5E1"/>');
    expect(xml).toContain('<c:autoTitleDeleted val="1"/>');
    expect(slideXml(files, 1)).toContain('descr="Umsatz nach Region"');
  });

  it("embeds the data sheet the chart opens for editing", async () => {
    const sheets = Object.keys(files).filter((name) => /^ppt\/embeddings\/.+\.xlsx$/.test(name));
    expect(sheets).toHaveLength(2);
    const mod = (await import("@excel.js/exceljs")) as typeof import("@excel.js/exceljs") & {
      default?: typeof import("@excel.js/exceljs");
    };
    const ExcelJS = mod.default ?? mod;
    const rows: unknown[][] = [];
    for (const name of sheets) {
      const book = new ExcelJS.Workbook();
      await book.xlsx.load(Buffer.from(files[name]!) as never);
      book.worksheets[0]!.eachRow((row) => {
        rows.push((row.values as unknown[]).slice(1));
      });
    }
    expect(rows).toEqual(
      expect.arrayContaining([
        ["Nord", 4],
        ["Sued", 7],
        ["Ost", 5],
        ["Alpha", 50],
        ["Gamma", 20]
      ])
    );
  });

  it("puts the chart in its card's group and leaves its drawing out of text and pictures", () => {
    const xml = slideXml(files, 1);
    const group = /<p:grpSp>[\s\S]*<\/p:grpSp>/.exec(xml)?.[0] ?? "";
    expect(group).toContain('name="Chart 1"');
    expect(group).toContain("Revenue by region");
    // the SVG's category labels are the chart's, not text boxes
    expect(xml).not.toContain("<a:t>Nord</a:t>");
    expect(xml).not.toContain("<a:t>Sued</a:t>");
    // no picture of the drawing: the card's own paint is the only layer
    expect((xml.match(/<p:pic>/g) ?? []).length).toBeLessThanOrEqual(1);
  });

  it("keeps an undeclared chart, a refused declaration and a rotated chart as pictures", () => {
    for (const n of [3, 4, 5]) {
      const xml = slideXml(files, n);
      expect(xml).toContain("<p:pic>");
    }
  });

  it("reports the refused charts in the export note, slide:reason", async () => {
    const root = makeTempDirSync("mokun-chart-deck-");
    const page = path.join(root, "charts.html");
    writeFileSync(page, DECK);
    const exported = await exportHtmlArtifact(page, "pptx", root);
    if (!exported.ok) throw new Error("export failed");
    expect(exported.note).toBe("chart-fallbacks=4:kind,5:layout");
  }, 120_000);
});
