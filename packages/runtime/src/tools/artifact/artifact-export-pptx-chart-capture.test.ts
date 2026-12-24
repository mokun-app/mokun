import { describe, expect, it } from "vitest";

import { parseDesignChartDeclaration } from "../../design/design-chart-declaration.js";
import { exportNote } from "./artifact-export.js";
import { chartFontUsage, readSlideCharts } from "./artifact-export-pptx-chart-capture.js";
import type { RenderPage } from "../browser-verify/render-export.js";
import { placeNatives } from "./artifact-export-pptx-layers.js";
import type { SlideChart } from "./artifact-export-pptx-charts.js";
import { slidePartCard, stackSlideParts, type SlideLayer } from "./artifact-export-pptx-layers.js";
import { planMasters } from "./artifact-export-pptx-masters.js";
import { groupRuns } from "../deck/deck-group-runs.js";

function chart(frame: { x: number; y: number; w: number; h: number }, id = 0): SlideChart {
  const parsed = parseDesignChartDeclaration(
    JSON.stringify({
      kind: "line",
      categories: ["Mo", "Di"],
      series: [{ name: "Besucher", values: [3, 5] }],
      unit: "k",
      axis: { title: "Tausend" }
    })
  );
  if (!parsed.ok) throw new Error(parsed.detail);
  return {
    id,
    declaration: parsed.declaration,
    look: { fontFace: "Verdana", fontSizePx: 24, textColor: "112233", palette: ["112233"] },
    ...frame
  };
}

function card(id: number, frame: { x: number; y: number; w: number; h: number }): SlideLayer {
  return { id, mode: "own", image: Buffer.alloc(0), key: id, ...frame };
}

describe("charts in the slide stack", () => {
  it("places a chart by the layer plan and stacks it above its card, inside the card's group", () => {
    const native = chart({ x: 100, y: 100, w: 400, h: 300 });
    placeNatives([native], { "0": { key: 5, parent: 0 } });
    expect(native).toMatchObject({ key: 5, parent: 0 });
    const parts = stackSlideParts(
      [card(0, { x: 80, y: 80, w: 500, h: 400 }), card(1, { x: 700, y: 80, w: 300, h: 400 })],
      [],
      [native]
    );
    expect(parts.map((part) => ("layer" in part ? `layer${part.layer.id}` : "chart"))).toEqual([
      "layer0",
      "chart",
      "layer1"
    ]);
    const tree = groupRuns(parts.map(slidePartCard));
    expect(tree).toEqual([{ group: 0, members: [{ part: 0 }, { part: 1 }] }, { part: 2 }]);
  });

  it("keeps a chart without a paint position on top and a chart that repeats on every slide out of the layouts", () => {
    const same = () => chart({ x: 0, y: 0, w: 200, h: 100 });
    const parts = stackSlideParts([card(0, { x: 0, y: 0, w: 200, h: 100 })], [], [same()]);
    expect("chart" in parts[1]!).toBe(true);
    const plan = planMasters([
      { image: Buffer.from("a"), parts },
      { image: Buffer.from("b"), parts: stackSlideParts([], [], [same()]) },
      { image: Buffer.from("c"), parts: stackSlideParts([], [], [same()]) }
    ]);
    expect(plan.layouts.flatMap((layout) => layout.parts).some((part) => "chart" in part)).toBe(
      false
    );
  });

  it("describes the chart's typeface and characters to the font embedding", () => {
    const usage = chartFontUsage([chart({ x: 0, y: 0, w: 10, h: 10 })]);
    const run = usage.boxes[0]!.paragraphs[0]!.runs[0]!;
    expect(run.font).toBe("Verdana");
    expect(run.text).toContain("Besucher");
    expect(run.text).toContain("Tausend");
    expect(run.text).toContain("0123456789");
  });

  it("names the declared charts that stayed pictures in the export note", () => {
    const fallbacks = [
      { slide: 3, reason: "data" },
      { slide: 5, reason: "kind" }
    ] as const;
    expect(exportNote([2], [], fallbacks)).toBe(
      "image-only-slides=2;chart-fallbacks=3:data,5:kind"
    );
    expect(exportNote([], [], [])).toBe("");
  });
});

describe("the colors the page resolves for a declared chart", () => {
  it("come back on the series, the grid, the axis line and the plot fill they were asked for", async () => {
    const block = JSON.stringify({
      kind: "bar",
      categories: ["a", "b"],
      series: [
        { name: "s", values: [1, 2], color: "var(--one)" },
        { name: "t", values: [2, 3] }
      ],
      axis: { grid: "var(--grid)", line: "var(--rule)" },
      plot: "var(--paper)"
    });
    const resolved: Record<string, string> = {
      "var(--one)": "AA0000",
      "var(--grid)": "00BB00",
      "var(--rule)": "0000CC",
      "var(--paper)": "DDDDDD"
    };
    const page = {
      evaluate: async (code: string) => {
        if (code.includes(".slide(")) {
          return [
            {
              index: 0,
              text: block,
              unfit: false,
              x: 0,
              y: 0,
              w: 400,
              h: 300,
              look: { fontFace: "Verdana", fontSizePx: 20, textColor: "112233" }
            }
          ];
        }
        const specs = JSON.parse(code.slice(code.indexOf("(") + 1, -1)) as Array<{
          index: number;
          colors: string[];
        }>;
        return specs.map((spec) => ({
          index: spec.index,
          colors: spec.colors.map((color) => resolved[color] ?? null)
        }));
      }
    } as unknown as RenderPage;
    const { charts } = await readSlideCharts(page, 0);
    const { declaration } = charts[0]!;
    expect(declaration.seriesColors).toEqual(["#AA0000", null]);
    expect(declaration.axis).toMatchObject({ grid: "#00BB00", line: "#0000CC" });
    expect(declaration.style.plot).toBe("#DDDDDD");
  });
});
