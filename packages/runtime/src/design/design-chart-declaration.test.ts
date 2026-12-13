import { describe, expect, it } from "vitest";

import { parseDesignChartDeclaration } from "./design-chart-declaration.js";

const BAR = {
  kind: "bar",
  categories: ["Nord", "Süd", "Ost"],
  series: [
    { name: "Plan", values: [4, 6, 5], color: "#2f6fed" },
    { name: "Ist", values: [3, 7, 5.5] }
  ],
  unit: "Mio",
  axis: { min: 0, max: 10, title: "Umsatz", grid: "var(--rule)" },
  legend: "right",
  labels: true
};

const parse = (value: unknown) =>
  parseDesignChartDeclaration(typeof value === "string" ? value : JSON.stringify(value));

function refusal(value: unknown) {
  const result = parse(value);
  if (result.ok) throw new Error("expected a refusal");
  return result;
}

describe("parseDesignChartDeclaration", () => {
  it("reads a bar chart with its page-side fields", () => {
    const result = parse(BAR);
    if (!result.ok) throw new Error(result.detail);
    const { declaration } = result;
    expect(declaration.shape).toBe("bar");
    expect(declaration.grouping).toBe("clustered");
    expect(declaration.spec.categories).toEqual(["Nord", "Süd", "Ost"]);
    expect(declaration.spec.series.map((s) => s.values)).toEqual([
      [4, 6, 5],
      [3, 7, 5.5]
    ]);
    expect(declaration.seriesColors).toEqual(["#2f6fed", null]);
    expect(declaration.axis).toEqual({ min: 0, max: 10, title: "Umsatz", grid: "var(--rule)" });
    expect(declaration.legend).toBe("right");
    expect(declaration.labels).toBe(true);
    expect(declaration.spec.unit).toBe("Mio");
  });

  it("keeps the area and doughnut shapes the chart plane folds into line and pie", () => {
    const area = parse({ ...BAR, kind: "area", stacked: true });
    const ring = parse({
      kind: "doughnut",
      categories: ["A", "B"],
      series: [{ name: "Anteil", values: [30, 70] }],
      colors: ["#112233", "#445566"]
    });
    expect(area.ok && [area.declaration.shape, area.declaration.grouping]).toEqual([
      "area",
      "stacked"
    ]);
    expect(ring.ok && [ring.declaration.shape, ring.declaration.spec.type]).toEqual([
      "doughnut",
      "pie"
    ]);
    expect(ring.ok && ring.declaration.pointColors).toEqual(["#112233", "#445566"]);
  });

  it("hands the chart plane the area and doughnut it now draws", () => {
    const area = parse({ ...BAR, kind: "area", stacked: true });
    const flat = parse({ ...BAR, kind: "area" });
    const ring = parse({
      kind: "doughnut",
      categories: ["A", "B"],
      series: [{ name: "Anteil", values: [30, 70] }],
      hole: 50
    });
    expect(area.ok && area.declaration.spec).toMatchObject({ type: "line", area: "stacked" });
    expect(flat.ok && flat.declaration.spec).toMatchObject({ type: "line", area: "plain" });
    expect(ring.ok && ring.declaration.spec).toMatchObject({ type: "pie", hole: 0.5 });
  });

  it("reads the look of an Office chart: spacing, text, plot, labels and axis units", () => {
    const result = parse({
      ...BAR,
      gap: 80,
      overlap: -10,
      text: { font: "'Calibri'", size: 24, color: "#404040" },
      plot: "#f7f7f7",
      labelStyle: { position: "inside", format: "0.0" },
      axis: { min: 0, major: 2, minor: 0.5, line: "#7f7f7f", minorGrid: "#eee", scale: "office" }
    });
    if (!result.ok) throw new Error(result.detail);
    expect(result.declaration.style).toEqual({
      gap: 80,
      overlap: -10,
      text: { font: "'Calibri'", size: 24, color: "#404040" },
      plot: "#f7f7f7",
      labelStyle: { position: "inside", format: "0.0" }
    });
    expect(result.declaration.axis).toMatchObject({
      major: 2,
      minor: 0.5,
      line: "#7f7f7f",
      minorGrid: "#eee",
      scale: "office"
    });
    const plain = parse(BAR);
    expect(plain.ok && plain.declaration.style).toEqual({});
  });

  it("refuses a look it cannot carry whole", () => {
    const line = { ...BAR, kind: "line" };
    for (const bad of [
      { ...line, gap: 50 },
      { ...BAR, gap: 900 },
      { ...BAR, overlap: 150 },
      { ...BAR, hole: 50 },
      { ...BAR, text: { size: 0 } },
      { ...BAR, text: { font: "<script>" } },
      { ...BAR, labelStyle: { position: "above" } },
      { ...BAR, plot: 4 },
      { ...BAR, axis: { major: 0 } },
      { ...BAR, axis: { scale: "log" } },
      { kind: "doughnut", categories: ["A"], series: [{ name: "S", values: [1] }], hole: 95 }
    ]) {
      expect(refusal(bad).reason).toBe("options");
    }
  });

  it("reads stacking and horizontal bars", () => {
    const stacked = parse({ ...BAR, kind: "column", percent: true, horizontal: true });
    expect(stacked.ok && stacked.declaration.grouping).toBe("percentStacked");
    expect(stacked.ok && stacked.declaration.spec.horizontal).toBe(true);
  });

  it("reads a scatter chart with shared x values", () => {
    const result = parse({
      kind: "scatter",
      series: [
        { name: "Messung", x: [1, 2, 3], values: [2.5, 3.5, 5] },
        { name: "Soll", x: [1, 2, 3], values: [2, 3, 4] }
      ]
    });
    expect(result.ok && result.declaration.spec.series[0]!.x).toEqual([1, 2, 3]);
  });

  it("accepts plain-notation numeric strings like the chart plane", () => {
    const result = parse({ ...BAR, series: [{ name: "Plan", values: ["4", "6,5", 5] }] });
    expect(result.ok && result.declaration.spec.series[0]!.values).toEqual([4, 6.5, 5]);
  });

  it.each([
    ["text that is not JSON", "{oops", "not_json"],
    ["a JSON value that is no object", "[1,2]", "shape"],
    ["a kind the export does not know", { ...BAR, kind: "radar" }, "kind"],
    ["no kind at all", { ...BAR, kind: undefined }, "kind"],
    ["fewer values than categories", { ...BAR, series: [{ name: "x", values: [1, 2] }] }, "data"],
    [
      "a value that is no number",
      { ...BAR, series: [{ name: "x", values: [1, "n/a", 3] }] },
      "data"
    ],
    [
      "an ambiguous thousands notation",
      { ...BAR, series: [{ name: "x", values: ["13.800", 1, 2] }] },
      "data"
    ],
    ["no series", { ...BAR, series: [] }, "data"],
    [
      "more categories than the chart plane draws",
      {
        ...BAR,
        categories: Array.from({ length: 61 }, (_, i) => `c${i}`),
        series: [{ name: "x", values: Array.from({ length: 61 }, () => 1) }]
      },
      "data"
    ],
    ["two series in a pie", { ...BAR, kind: "pie" }, "data"],
    [
      "a negative pie value",
      { kind: "pie", categories: ["a", "b"], series: [{ name: "x", values: [3, -1] }] },
      "data"
    ],
    [
      "scatter series with different x",
      {
        kind: "scatter",
        series: [
          { name: "a", x: [1, 2], values: [1, 2] },
          { name: "b", x: [1, 3], values: [1, 2] }
        ]
      },
      "data"
    ],
    ["scatter without x", { kind: "scatter", series: [{ name: "a", values: [1, 2] }] }, "data"],
    ["a stacked line", { ...BAR, kind: "line", stacked: true }, "stacking"],
    ["a percent area", { ...BAR, kind: "area", percent: true }, "stacking"],
    ["a stacked flag that is no boolean", { ...BAR, stacked: "yes" }, "stacking"],
    ["horizontal on a line", { ...BAR, kind: "line", horizontal: true }, "options"],
    ["an axis whose min is not below its max", { ...BAR, axis: { min: 5, max: 5 } }, "options"],
    ["an unknown legend position", { ...BAR, legend: "middle" }, "options"],
    [
      "a colour that can close the style rule",
      { ...BAR, series: [{ name: "x", values: [1, 2, 3], color: "red; }" }] },
      "color"
    ],
    ["a title far beyond a label", { ...BAR, title: "x".repeat(400) }, "text"]
  ])("refuses %s", (_label, value, reason) => {
    const result = refusal(value);
    expect(result.reason).toBe(reason);
  });

  it("refuses a block beyond the size cap", () => {
    const huge = JSON.stringify({ ...BAR, title: "x" }) + " ".repeat(70 * 1024);
    const result = parseDesignChartDeclaration(huge);
    expect(!result.ok && result.reason).toBe("too_large");
  });
});
