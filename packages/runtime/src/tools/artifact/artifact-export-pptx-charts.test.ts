import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";

import {
  parseDesignChartDeclaration,
  type DesignChartDeclaration
} from "../../design/design-chart-declaration.js";
import { newPptxDeck } from "./artifact-export-pptx.js";
import {
  chartColorHex,
  pptxChartCall,
  type ChartFramePx,
  type ChartLook
} from "./artifact-export-pptx-charts.js";

const INCH_PER_PX = 13.333 / 1920;
const FRAME: ChartFramePx = { x: 240, y: 300, w: 960, h: 540 };
const LOOK: ChartLook = {
  fontFace: "Fraunces",
  fontSizePx: 28,
  textColor: "1A2B3C",
  palette: ["2F6FED", "E8590C", "12B886"]
};

function declare(value: unknown): DesignChartDeclaration {
  const result = parseDesignChartDeclaration(JSON.stringify(value));
  if (!result.ok) throw new Error(result.detail);
  return result.declaration;
}

interface Built {
  chart: string;
  workbook: Buffer;
}

/** A one-slide deck with the chart, unzipped: the chart part and its data sheet. */
async function build(declaration: DesignChartDeclaration, look = LOOK): Promise<Built> {
  const deck = await newPptxDeck("Chart test", 13.333, 7.5);
  const slide = deck.addSlide() as unknown as {
    addChart(type: string, data: unknown[], options: Record<string, unknown>): void;
  };
  const call = pptxChartCall(declaration, FRAME, look, INCH_PER_PX);
  slide.addChart(call.type, call.data, call.options);
  const zip = unzipSync(new Uint8Array(await deck.write({ outputType: "nodebuffer" })));
  // pptxgenjs numbers chart parts per process, so a deck's only chart is not always chart1.
  const names = Object.keys(zip);
  const chart = names.find((name) => /^ppt\/charts\/chart\d+\.xml$/.test(name));
  const sheet = names.find((name) => /^ppt\/embeddings\/.+\.xlsx$/.test(name));
  if (!chart || !sheet) throw new Error("no chart part or embedded workbook");
  return { chart: strFromU8(zip[chart]!), workbook: Buffer.from(zip[sheet]!) };
}

async function sheetRows(workbook: Buffer): Promise<unknown[][]> {
  const mod = (await import("@excel.js/exceljs")) as typeof import("@excel.js/exceljs") & {
    default?: typeof import("@excel.js/exceljs");
  };
  const ExcelJS = mod.default ?? mod;
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(workbook as never);
  const rows: unknown[][] = [];
  book.worksheets[0]!.eachRow((row) => {
    rows.push((row.values as unknown[]).slice(1));
  });
  return rows;
}

const chartXml = (built: Built): string => built.chart;

describe("pptxChartCall", () => {
  it("writes a bar chart whose data sheet holds the declared categories and values", async () => {
    const built = await build(
      declare({
        kind: "bar",
        categories: ["Nord", "Süd", "Ost"],
        series: [
          { name: "Plan", values: [4, 6, 5], color: "#aa3311" },
          { name: "Ist", values: [3, 7, 5.5] }
        ],
        axis: { min: 0, max: 10, title: "Umsatz" },
        labels: true
      })
    );
    const xml = chartXml(built);
    expect(xml).toContain("<c:barChart>");
    expect(xml).toContain('<c:barDir val="col"/>');
    expect(xml).toContain('<c:grouping val="clustered"/>');
    expect(xml).toMatch(/<c:v>Süd<\/c:v>/);
    expect(xml).toMatch(/<c:v>5\.5<\/c:v>/);
    expect(xml).toContain('<a:srgbClr val="AA3311"/>');
    expect(xml).toContain('<a:srgbClr val="E8590C"/>');
    expect(xml).toContain('latin typeface="Fraunces"');
    expect(xml).toContain('<a:srgbClr val="1A2B3C"/>');
    expect(xml).toContain('<c:max val="10"/>');
    expect(xml).toContain("Umsatz");
    expect(xml).toContain('<c:showVal val="1"/>');
    expect(xml).toContain('<c:legendPos val="b"/>');
    expect(await sheetRows(built.workbook)).toEqual([
      ["", "Plan", "Ist"],
      ["Nord", 4, 3],
      ["Süd", 6, 7],
      ["Ost", 5, 5.5]
    ]);
  });

  it("scales the frame and fonts from stage px to slide inches and points", () => {
    const call = pptxChartCall(
      declare({ kind: "line", categories: ["a", "b"], series: [{ name: "s", values: [1, 2] }] }),
      FRAME,
      LOOK,
      INCH_PER_PX
    );
    expect(call.options).toMatchObject({ x: 1.667, y: 2.083, w: 6.667, h: 3.75 });
    expect(call.options.catAxisLabelFontSize).toBe(14);
    expect(call.options.showLegend).toBe(false);
  });

  it("gives a single-series bar one colour, not one per bar", () => {
    const call = pptxChartCall(
      declare({
        kind: "bar",
        categories: ["a", "b", "c"],
        series: [{ name: "s", values: [1, 2, 3] }]
      }),
      FRAME,
      LOOK,
      INCH_PER_PX
    );
    expect(call.options.chartColors).toEqual(["2F6FED"]);
  });

  it("writes stacked, percent-stacked and horizontal bars", async () => {
    const base = {
      categories: ["a", "b"],
      series: [
        { name: "x", values: [1, 2] },
        { name: "y", values: [3, 4] }
      ]
    };
    const stacked = chartXml(await build(declare({ ...base, kind: "bar", stacked: true })));
    expect(stacked).toContain('<c:grouping val="stacked"/>');
    expect(stacked).toContain('<c:overlap val="100"/>');
    const percent = chartXml(
      await build(declare({ ...base, kind: "column", percent: true, horizontal: true }))
    );
    expect(percent).toContain('<c:grouping val="percentStacked"/>');
    expect(percent).toContain('<c:barDir val="bar"/>');
    expect(percent).toContain('formatCode="0%"');
  });

  it("writes an area chart and a line chart", async () => {
    const base = { categories: ["a", "b", "c"], series: [{ name: "s", values: [1, 3, 2] }] };
    expect(chartXml(await build(declare({ ...base, kind: "area", stacked: true })))).toContain(
      "<c:areaChart>"
    );
    const line = chartXml(await build(declare({ ...base, kind: "line", legend: "top" })));
    expect(line).toContain("<c:lineChart>");
    expect(line).toContain('<c:legendPos val="t"/>');
  });

  it("writes a doughnut with one colour per slice and a legend", async () => {
    const built = await build(
      declare({
        kind: "doughnut",
        categories: ["A", "B", "C"],
        series: [{ name: "Anteil", values: [50, 30, 20] }],
        colors: ["#101010"]
      })
    );
    const xml = chartXml(built);
    expect(xml).toContain("<c:doughnutChart>");
    expect(xml).toContain('<a:srgbClr val="101010"/>');
    expect(xml).toContain('<a:srgbClr val="E8590C"/>');
    expect(xml).toContain('<c:legendPos val="b"/>');
    expect(await sheetRows(built.workbook)).toEqual([
      ["", "Anteil"],
      ["A", 50],
      ["B", 30],
      ["C", 20]
    ]);
  });

  it("writes a scatter chart with its x values in the data sheet", async () => {
    const built = await build(
      declare({
        kind: "scatter",
        series: [{ name: "Messung", x: [1, 2, 3], values: [2.5, 3.5, 5] }]
      })
    );
    expect(chartXml(built)).toContain("<c:scatterChart>");
    const rows = await sheetRows(built.workbook);
    expect(rows.flat()).toEqual(expect.arrayContaining([2.5, 3.5, 5, 1, 2, 3]));
  });

  it("draws a grid only when the page declares one, and no title the page draws itself", async () => {
    const base = {
      kind: "bar",
      title: "Umsatz nach Region",
      categories: ["a"],
      series: [{ name: "s", values: [1] }]
    };
    const plain = chartXml(await build(declare(base)));
    expect(plain).toContain('<c:autoTitleDeleted val="1"/>');
    expect(plain).not.toContain("<c:majorGridlines>");
    const ruled = chartXml(await build(declare({ ...base, axis: { grid: "#d0d5db" } })));
    expect(ruled).toContain("<c:majorGridlines>");
    expect(ruled).toContain('<a:srgbClr val="D0D5DB"/>');
  });
});

describe("pptxChartCall: the chart's own look", () => {
  const bars = {
    kind: "bar",
    categories: ["a", "b"],
    series: [
      { name: "s", values: [1, 3] },
      { name: "t", values: [2, 4] }
    ]
  };

  it("writes bar spacing, the major unit, axis line, plot fill and label placement and format", async () => {
    const xml = chartXml(
      await build(
        declare({
          ...bars,
          gap: 80,
          overlap: -10,
          plot: "#f7f7f7",
          labels: true,
          labelStyle: { position: "inside", format: "0.0" },
          axis: { major: 2, line: "#7f7f7f", grid: "#d0d5db" }
        })
      )
    );
    expect(xml).toContain('<c:gapWidth val="80"/>');
    expect(xml).toContain('<c:overlap val="-10"/>');
    expect(xml).toContain('<c:majorUnit val="2"/>');
    expect(xml).toContain('<c:dLblPos val="inEnd"/>');
    expect(xml).toContain('<c:numFmt formatCode="0.0"');
    expect(xml).toContain('<a:srgbClr val="7F7F7F"/>');
    expect(xml).toMatch(/<c:plotArea>[\s\S]*<c:spPr><a:solidFill><a:srgbClr val="F7F7F7"\/>/);
  });

  it("keeps the library's spacing when the page names none, and sizes a doughnut's hole", async () => {
    expect(chartXml(await build(declare(bars)))).toContain('<c:gapWidth val="60"/>');
    const ring = {
      kind: "doughnut",
      categories: ["A", "B"],
      series: [{ name: "S", values: [1, 2] }]
    };
    expect(chartXml(await build(declare(ring)))).toContain('<c:holeSize val="60"/>');
    expect(chartXml(await build(declare({ ...ring, hole: 40 })))).toContain(
      '<c:holeSize val="40"/>'
    );
  });
});

describe("chartColorHex", () => {
  it("reads CSS hex colours and leaves anything else to the page", () => {
    expect(chartColorHex("#abc")).toBe("AABBCC");
    expect(chartColorHex("#a1b2c3")).toBe("A1B2C3");
    expect(chartColorHex("#a1b2c380")).toBe("A1B2C3");
    expect(chartColorHex("var(--accent)")).toBeNull();
    expect(chartColorHex(null)).toBeNull();
  });
});
