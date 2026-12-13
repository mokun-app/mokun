import { describe, expect, it } from "vitest";

import { chartDataFromTable, normalizeChartSpec, parseChartNumber } from "./chart-spec.js";
import { niceTicks } from "./chart-axis-scale.js";
import { renderChartSvg } from "./chart-svg.js";

describe("chart spec", () => {
  it("accepts the local-model shapes and keeps numbers honest", () => {
    const spec = normalizeChartSpec(
      JSON.stringify({
        kind: "column",
        labels: ["Lizenzen", "Hardware"],
        series: [{ name: "2025", values: ["13800", 7200] }]
      })
    );
    expect(spec).toMatchObject({
      ok: true,
      spec: {
        type: "bar",
        categories: ["Lizenzen", "Hardware"],
        series: [{ values: [13800, 7200] }]
      }
    });
    expect(
      normalizeChartSpec({
        type: "pie",
        data: [
          { label: "A", value: 2 },
          { label: "B", value: 1 }
        ]
      })
    ).toMatchObject({
      ok: true,
      spec: { type: "pie", categories: ["A", "B"], series: [{ values: [2, 1] }] }
    });
    expect(normalizeChartSpec({ type: "radar", series: [] })).toMatchObject({ ok: false });
  });

  it("keeps area and doughnut as kinds of line and pie, with what draws them", () => {
    const base = { categories: ["a", "b"], series: [{ name: "s", values: [1, 2] }] };
    expect(normalizeChartSpec({ ...base, type: "area" })).toMatchObject({
      ok: true,
      spec: { type: "line", area: "plain" }
    });
    expect(normalizeChartSpec({ ...base, type: "area", stacked: true })).toMatchObject({
      spec: { type: "line", area: "stacked" }
    });
    expect(normalizeChartSpec({ ...base, type: "stacked_area" })).toMatchObject({
      spec: { type: "line", area: "stacked" }
    });
    expect(normalizeChartSpec({ ...base, type: "doughnut" })).toMatchObject({
      spec: { type: "pie", hole: 0.6 }
    });
    expect(normalizeChartSpec({ ...base, type: "donut", hole: 75 })).toMatchObject({
      spec: { type: "pie", hole: 0.75 }
    });
    expect(normalizeChartSpec({ ...base, type: "doughnut", hole: 3 })).toMatchObject({
      spec: { hole: 0.1 }
    });
    expect(normalizeChartSpec({ ...base, type: "doughnut", hole: 0.99 })).toMatchObject({
      spec: { hole: 0.9 }
    });
    const line = normalizeChartSpec({ ...base, type: "line" });
    expect(line.ok && line.spec).not.toHaveProperty("area");
    const pie = normalizeChartSpec({ ...base, type: "pie" });
    expect(pie.ok && pie.spec).not.toHaveProperty("hole");
  });

  it("parses unambiguous separators and rejects bare 3-digit groups", () => {
    expect(parseChartNumber("1.234,56")).toBe(1234.56);
    expect(parseChartNumber("1,234.56")).toBe(1234.56);
    expect(parseChartNumber("1.234.567")).toBe(1234567);
    expect(parseChartNumber("1,5")).toBe(1.5);
    expect(parseChartNumber("13.800")).toBe("ambiguous");
    const result = normalizeChartSpec({ series: [{ name: "x", values: ["13.800"] }] });
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining("ambiguous") });
  });

  it("derives categories and series from a loaded table", () => {
    const data = chartDataFromTable({
      name: "Kosten",
      file: "Lizenzen.xlsx",
      columns: ["Posten", "2024", "2025"],
      rows: [
        ["Hardware", 8000, 7200],
        ["Lizenzkosten", 12500, 13800]
      ],
      refs: []
    });
    expect(data).toEqual({
      categories: ["Hardware", "Lizenzkosten"],
      series: [
        { name: "2024", values: [8000, 12500] },
        { name: "2025", values: [7200, 13800] }
      ]
    });
  });
});

describe("chart SVG", () => {
  it("renders every type deterministically with title, legend and source", () => {
    for (const type of ["bar", "line", "stacked", "pie", "scatter"] as const) {
      const normalized = normalizeChartSpec({
        type,
        title: "Kosten je Jahr",
        categories: ["Lizenzen", "Hardware"],
        series: [
          { name: "2025", values: [13800, 7200], x: [1, 2] },
          { name: "2026", values: [15180, 6900], x: [1, 2] }
        ],
        unit: "€",
        source: "Lizenzen.xlsx · Kosten!A3:C5"
      });
      if (!normalized.ok) throw new Error(normalized.error);
      const svg = renderChartSvg(normalized.spec);
      expect(svg).toBe(renderChartSvg(normalized.spec));
      expect(svg.startsWith("<svg")).toBe(true);
      expect(svg).toContain("Kosten je Jahr");
      expect(svg).toContain("Source: Lizenzen.xlsx · Kosten!A3:C5");
      expect(svg).not.toMatch(/NaN|Infinity/);
      if (type !== "pie") expect(svg).toContain(">2026<");
    }
  });

  it("picks nice ticks that cover the range and include zero", () => {
    expect(niceTicks(0, 13800)).toEqual([0, 5000, 10000, 15000]);
    expect(niceTicks(-3, 7)).toContain(0);
    // The last tick always covers the maximum (stacked totals overflowed before).
    expect(niceTicks(0, 22080).at(-1)).toBeGreaterThanOrEqual(22080);
    expect(niceTicks(0.1, 0.7)).toEqual([0, 0.2, 0.4, 0.6, 0.8]);
  });

  it("puts a pie's legend below the pie when the drawing is too narrow beside it", () => {
    const pie = (width: number) => {
      const normalized = normalizeChartSpec({
        type: "pie",
        width,
        height: 360,
        categories: ["Lead", "Qualified", "Proposal", "Won"],
        series: [{ name: "Deals", values: [40, 30, 20, 10] }]
      });
      if (!normalized.ok) throw new Error(normalized.error);
      return renderChartSvg(normalized.spec);
    };
    const legendY = (svg: string) =>
      [...svg.matchAll(/<rect x="[\d.]+" y="([\d.]+)" width="11"/g)].map((m) => Number(m[1]));
    const circleBottom = (svg: string) => {
      const arc = /A([\d.]+),/.exec(svg)!;
      const center = /M[\d.]+,([\d.]+) L/.exec(svg)!;
      return Number(center[1]) + Number(arc[1]);
    };
    const narrow = pie(340);
    expect(Math.min(...legendY(narrow))).toBeGreaterThan(circleBottom(narrow));
    // Wide enough: beside the pie, centred on it, as before.
    const wide = pie(720);
    expect(Math.min(...legendY(wide))).toBeLessThan(circleBottom(wide));
    expect(narrow).toContain(">Qualified · 30<");
  });

  it("draws host ink: no page, every ink in currentColor, series colors kept", () => {
    const draw = (type: string) => {
      const normalized = normalizeChartSpec({
        type,
        title: "Umsatz",
        source: "Q3",
        categories: ["Jan", "Feb", "Mar"],
        series: [
          { name: "2025", values: [3, 5, 4], x: [1, 2, 3] },
          { name: "2026", values: [4, 6, 2], x: [1, 2, 3] }
        ]
      });
      if (!normalized.ok) throw new Error(normalized.error);
      return renderChartSvg(normalized.spec, undefined, "host");
    };
    for (const type of ["bar", "line", "pie", "stacked", "scatter"]) {
      const svg = draw(type);
      expect(svg).not.toMatch(/#FFFFFF|#0F172A|#475569|#94A3B8|#E2E8F0|stroke="#fff"/);
      expect(svg).toContain('fill="currentColor"');
      expect(svg).toContain("#2563EB");
      // Scales with its host: a viewBox, no fixed pixel size.
      expect(svg).not.toMatch(/<svg[^>]* width=/);
    }
    // Paper ink is unchanged.
    expect(
      renderChartSvg(
        normalizeChartSpecOk({
          type: "bar",
          categories: ["a"],
          series: [{ name: "s", values: [1] }]
        })
      )
    ).toContain('fill="#FFFFFF"');
  });
});

describe("chart drawing options", () => {
  const bars = (type = "bar") =>
    normalizeChartSpecOk({
      type,
      categories: ["Nord", "Sued"],
      series: [{ name: "Plan", values: [4, 7.5] }]
    });

  it("draws the plain chart when no option is given", () => {
    expect(renderChartSvg(bars(), undefined, "paper", {})).toBe(renderChartSvg(bars()));
  });

  it("holds the value axis to its declared bounds and colors or drops the gridlines", () => {
    const bounded = renderChartSvg(bars(), ["#112233"], "host", {
      axis: { min: 0, max: 10 },
      grid: "#abcdef"
    });
    expect(bounded).toContain(">10</text>");
    expect(bounded).not.toContain(">12.5</text>");
    expect(bounded).toContain('stroke="#abcdef"');
    const bare = renderChartSvg(bars(), ["#112233"], "host", { grid: false });
    expect(bare).not.toContain('stroke-opacity="0.14"');
  });

  it("shows a legend for one series on request, hides it on request, and prints value labels", () => {
    expect(renderChartSvg(bars())).not.toContain(">Plan</text>");
    expect(renderChartSvg(bars(), undefined, "paper", { legend: "show" })).toContain(
      ">Plan</text>"
    );
    const two = normalizeChartSpecOk({
      type: "bar",
      categories: ["a"],
      series: [
        { name: "One", values: [1] },
        { name: "Two", values: [2] }
      ]
    });
    expect(renderChartSvg(two, undefined, "paper", { legend: "none" })).not.toContain(
      ">One</text>"
    );
    const labelled = renderChartSvg(bars(), undefined, "paper", { labels: true });
    expect(labelled).toContain(">7.5</text>");
    expect(renderChartSvg(bars("line"), undefined, "paper", { labels: true })).toContain(
      ">4</text>"
    );
  });
});

function normalizeChartSpecOk(input: unknown) {
  const normalized = normalizeChartSpec(input);
  if (!normalized.ok) throw new Error(normalized.error);
  return normalized.spec;
}
