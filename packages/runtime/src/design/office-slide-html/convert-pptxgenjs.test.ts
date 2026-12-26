import { describe, expect, it } from "vitest";

import { OoxmlPackage } from "../../tools/office-edit/ooxml-package.js";
import { newPptxDeck } from "../../tools/artifact/artifact-export-pptx.js";
import { readTemplateStructure } from "../design-system-office-catalog.js";
import { parseDesignChartDeclaration } from "../../tools/chart/design-chart-declaration.js";
import { probe } from "../fixtures/office/slide-probe.js";
import { convertSlideToHtml, type SlideHtml } from "./index.js";

/** Loose view of the pptxgenjs slide API this test draws with. */
interface DrawSlide {
  background: unknown;
  addText(text: unknown, options: Record<string, unknown>): void;
  addShape(shape: string, options: Record<string, unknown>): void;
  addTable(rows: unknown[][], options: Record<string, unknown>): void;
  addChart(type: string, data: unknown[], options: Record<string, unknown>): void;
}

async function harborSlide(): Promise<SlideHtml> {
  const deck = await newPptxDeck("Harbor", 13.333, 7.5);
  const slide = deck.addSlide() as unknown as DrawSlide;
  slide.background = { color: "F5F1E8" };
  slide.addText("Harbor review", {
    x: 0.5,
    y: 0.4,
    w: 8,
    h: 1,
    fontSize: 36,
    bold: true,
    color: "23395B",
    fontFace: "Georgia"
  });
  slide.addText(
    [
      { text: "Docks reopened", options: { bullet: true, breakLine: true } },
      { text: "Ferry settled", options: { bullet: { type: "number" }, breakLine: true } }
    ],
    { x: 0.5, y: 1.6, w: 6, h: 2, fontSize: 20, color: "14202B" }
  );
  slide.addShape("roundRect", {
    x: 7,
    y: 1.6,
    w: 3,
    h: 1.5,
    fill: { color: "1C7C7D" },
    line: { color: "14202B", width: 2, dashType: "dash" },
    rectRadius: 0.2
  });
  slide.addShape("ellipse", {
    x: 11,
    y: 1.6,
    w: 1.5,
    h: 1.5,
    fill: { color: "D9480F", transparency: 30 },
    rotate: 20
  });
  slide.addTable(
    [
      [{ text: "Pier", options: { bold: true, fill: { color: "EDF1F5" } } }, { text: "Berths" }],
      [{ text: "North" }, { text: "14" }]
    ],
    {
      x: 0.5,
      y: 4,
      w: 5,
      colW: [2.5, 2.5],
      border: { type: "solid", pt: 1, color: "14202B" },
      fontSize: 14
    }
  );
  slide.addChart("bar", [{ name: "Berths", labels: ["North", "South"], values: [14, 9] }], {
    x: 7,
    y: 3.8,
    w: 5,
    h: 3,
    chartColors: ["D9480F"],
    showLegend: true,
    legendPos: "b",
    showValue: true
  });
  const pkg = await OoxmlPackage.open(
    new Uint8Array((await deck.write({ outputType: "nodebuffer" })) as Buffer)
  );
  return convertSlideToHtml(pkg, "ppt/slides/slide1.xml", {
    structure: readTemplateStructure(pkg),
    tokens: [{ name: "accent", value: "#D9480F" }],
    media: () => undefined
  });
}

describe("convertSlideToHtml: a deck written by pptxgenjs", () => {
  it("reads text, lists, shapes, the table and the chart of a library-written slide", async () => {
    const { html, notes } = await harborSlide();
    expect(probe(html, "Background").style.background).toBe("#f5f1e8");
    const title = probe(html, "Text 0");
    // pptxgenjs sizes a 13.333 in slide at 12191695 EMU, a hair under 1920 px
    expect(title.px("left")).toBeCloseTo(72, 0);
    expect(title.px("top")).toBeCloseTo(57.6, 0);
    expect(title.inner).toContain(
      "font-size:72px;font-family:'Georgia', sans-serif;font-weight:700;color:#23395b"
    );
    const list = probe(html, "Text 1").inner;
    expect(list).toContain("<ul ");
    expect(list).toContain("<ol ");
    const card = probe(html, "Shape 2").inner;
    expect(card).toContain("stroke-dasharray:16 12");
    expect(card).toContain("stroke:#14202b;stroke-width:4");
    const dot = probe(html, "Shape 3");
    expect(dot.style.background).toBe("color-mix(in srgb, var(--accent) 70%, transparent)");
    expect(dot.style.transform).toBe("rotate(20deg)");
    expect(probe(html, "Table 0").inner).toContain("border-top:2px solid #14202b");
    const json =
      /<script type="application\/json" data-mokun-chart-data[^>]*>([\s\S]*?)<\/script>/.exec(
        html
      )![1]!;
    expect(parseDesignChartDeclaration(json).ok).toBe(true);
    expect(JSON.parse(json)).toMatchObject({
      kind: "column",
      categories: ["North", "South"],
      labels: true,
      legend: "bottom"
    });
    expect(notes).toEqual([]);
    expect(html).toMatch(/<div data-mokun-chart[^>]*><svg /);
  });
});
