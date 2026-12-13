import { describe, expect, it } from "vitest";

import { normalizeChartSpec, type ChartSpec } from "./chart-spec.js";
import { renderChartSvg, type ChartDrawOptions } from "./chart-svg.js";

function specOf(input: Record<string, unknown>): ChartSpec {
  const normalized = normalizeChartSpec({
    categories: ["Jan", "Feb", "Mar"],
    series: [
      { name: "Plan", values: [2, 5, 3] },
      { name: "Actual", values: [1, 4, 5] }
    ],
    width: 720,
    height: 405,
    ...input
  });
  if (!normalized.ok) throw new Error(normalized.error);
  return normalized.spec;
}

const draw = (
  input: Record<string, unknown>,
  options: ChartDrawOptions = {},
  ink = "host" as const
) => renderChartSvg(specOf(input), ["#112233", "#445566"], ink, options);
const ticksOf = (svg: string): string[] =>
  [...svg.matchAll(/text-anchor="end"[^>]*>(-?[\d.]+)<\/text>/g)].map((m) => m[1]!);

describe("area charts", () => {
  it("fills each series down to the axis and outlines its top", () => {
    const svg = draw({ type: "area" });
    expect(
      svg.match(/<path d="M[^"]*Z" fill="#(112233|445566)" fill-opacity="0.8"\/>/g)
    ).toHaveLength(2);
    expect(svg.match(/<polyline /g)).toHaveLength(2);
    expect(svg).not.toContain("<circle");
    expect(svg).not.toMatch(/NaN|Infinity/);
  });

  it("runs edge to edge, the way Office draws an area", () => {
    const svg = draw({ type: "area", series: [{ name: "Plan", values: [2, 5, 3] }] });
    const xs = [...svg.matchAll(/<polyline points="([^"]+)"/g)][0]![1]!
      .split(" ")
      .map((p) => Number(p.split(",")[0]));
    // 70 px of axis labels on the left, 24 px free on the right
    expect(xs[0]).toBe(70);
    expect(xs.at(-1)).toBe(720 - 24);
  });

  it("stacks: the second series starts where the first ends, and the axis covers the total", () => {
    const stacked = draw({ type: "area", stacked: true });
    const plain = draw({ type: "area" });
    expect(stacked.match(/fill-opacity="1"/g)).toHaveLength(2);
    expect(Number(ticksOf(stacked).at(-1))).toBeGreaterThanOrEqual(10);
    expect(Number(ticksOf(plain).at(-1))).toBeLessThan(10);
    const top = (svg: string, n: number): number[] => {
      const lines = [...svg.matchAll(/<polyline points="([^"]+)"/g)];
      return lines[n]![1]!.split(" ").map((p) => Number(p.split(",")[1]));
    };
    const first = top(stacked, 0);
    const second = top(stacked, 1);
    expect(second.every((y, i) => y < first[i]!)).toBe(true);
  });

  it("starts from zero even when every value is far above it, unlike a line", () => {
    const svg = draw({ type: "area", series: [{ name: "Plan", values: [90, 95, 99] }] });
    expect(ticksOf(svg)).toContain("0");
    const line = draw({ type: "line", series: [{ name: "Plan", values: [90, 95, 99] }] });
    expect(ticksOf(line)).not.toContain("0");
  });
});

describe("doughnut charts", () => {
  const radii = (svg: string): number[] =>
    [...svg.matchAll(/ A([\d.]+),\1 /g)].map((m) => Number(m[1]));

  it("cuts the hole out of every slice at the declared share", () => {
    const svg = draw({
      type: "doughnut",
      hole: 0.5,
      series: [{ name: "S", values: [60, 30, 10] }]
    });
    expect(svg.match(/<path d="M[^"]*" fill="#/g)).toHaveLength(3);
    const [outer, inner] = radii(svg);
    expect(inner! / outer!).toBeCloseTo(0.5, 1);
  });

  it("takes a percent, defaults to a ring, and keeps a pie a pie", () => {
    const share = (svg: string) => {
      const [outer, inner] = radii(svg);
      return inner! / outer!;
    };
    const values = [{ name: "S", values: [60, 40] }];
    expect(share(draw({ type: "doughnut", hole: 75, series: values }))).toBeCloseTo(0.75, 1);
    expect(share(draw({ type: "donut", series: values }))).toBeCloseTo(0.6, 1);
    expect(radii(draw({ type: "pie", series: values }))).toHaveLength(2);
  });

  it("draws a single full slice as a ring too", () => {
    const svg = draw({ type: "doughnut", series: [{ name: "S", values: [5, 0] }] });
    expect(svg).toMatch(/<path d="M[\d.]+,[\d.]+ A[^"]*Z M[^"]*Z" fill="#112233"/);
  });
});

describe("the Office axis option", () => {
  it("scales the way PowerPoint's automatic axis does, and honors named units", () => {
    const bars = { type: "bar", series: [{ name: "Plan", values: [2.5, 5, 3] }] };
    expect(ticksOf(draw(bars, { axis: { scale: "office" } }))).toEqual([
      "0",
      "1",
      "2",
      "3",
      "4",
      "5",
      "6"
    ]);
    expect(ticksOf(draw(bars, { axis: { scale: "office", major: 2 } }))).toEqual([
      "0",
      "2",
      "4",
      "6"
    ]);
    expect(ticksOf(draw(bars, { axis: { max: 8, major: 2 } }))).toEqual(["0", "2", "4", "6", "8"]);
  });

  it("changes nothing without it", () => {
    const plain = specOf({ type: "bar" });
    expect(renderChartSvg(plain, undefined, "host", { axis: {} })).toBe(
      renderChartSvg(plain, undefined, "host")
    );
  });

  it("draws minor gridlines only where a color is given", () => {
    const bars = { type: "bar", series: [{ name: "Plan", values: [2.5, 5, 3] }] };
    const options: ChartDrawOptions = {
      axis: { scale: "office", major: 1, minor: 0.5 },
      grid: "#dddddd"
    };
    const minor = (svg: string) => svg.match(/stroke="#eeeeee"/g)?.length ?? 0;
    expect(minor(draw(bars, options))).toBe(0);
    expect(minor(draw(bars, { ...options, minorGrid: "#eeeeee" }))).toBe(6);
  });

  it("draws bars from the axis end when the axis does not reach zero", () => {
    const svg = draw(
      { type: "bar", series: [{ name: "Plan", values: [100, 101, 102] }] },
      { axis: { scale: "office" } }
    );
    const rects = [
      ...svg.matchAll(
        /<rect x="[\d.]+" y="([\d.]+)" width="[\d.]+" height="([\d.]+)" fill="#112233"/g
      )
    ];
    expect(rects).toHaveLength(3);
    for (const [, y, height] of rects) expect(Number(y) + Number(height)).toBeLessThanOrEqual(405);
  });
});

describe("the chart's own look", () => {
  it("spaces bars by gap width and overlap", () => {
    const widths = (options: ChartDrawOptions) =>
      [
        ...draw({ type: "bar" }, options).matchAll(
          /<rect x="([\d.]+)" y="[\d.]+" width="([\d.]+)" height="[\d.]+" fill="#(112233|445566)"/g
        )
      ].map((m) => [Number(m[1]), Number(m[2])] as const);
    // 3 categories over 626 px: a band is 208.7 px; 2 bars + a 100 % gap = 3 bar widths
    const [first] = widths({ gap: 100 });
    expect(first![1]).toBeCloseTo(208.7 / 3, 0);
    const apart = widths({ gap: 100, overlap: 0 });
    const over = widths({ gap: 100, overlap: 100 });
    expect(apart[1]![0] - apart[0]![0]).toBeCloseTo(apart[0]![1], 0);
    expect(over[1]![0]).toBe(over[0]![0]);
    expect(widths({})[0]![1]).not.toBe(first![1]);
  });

  it("states the chart's text: font, size and color for axes, legend and labels", () => {
    const svg = draw(
      { type: "bar" },
      { labels: true, text: { font: "'Calibri'", size: 20, color: "#334455" } }
    );
    expect(svg).toContain(`font-family="'Calibri', `);
    expect(svg).toContain('font-size="20" fill="#334455"');
    expect(svg).not.toContain('font-size="11"');
    expect(svg).not.toContain('font-size="12" fill="currentColor"');
  });

  it("fills the plot area and colors the axis line", () => {
    const svg = draw({ type: "bar" }, { plotFill: "#f7f7f7", axisLine: "#7f7f7f" });
    expect(svg).toContain('fill="#f7f7f7"');
    expect(svg).toContain('stroke="#7f7f7f"');
    expect(draw({ type: "bar" }, { axisLine: false })).not.toContain('stroke-opacity="0.45"');
  });

  it("places value labels outside, inside or in the middle of a bar, and formats them by code", () => {
    const labelY = (position: "outside" | "inside" | "center", format?: string) => {
      const svg = draw(
        { type: "bar", series: [{ name: "Plan", values: [2.5, 5, 3] }] },
        {
          labels: true,
          labelStyle: { position, ...(format ? { format } : {}) },
          axis: { max: 6, scale: "office" }
        }
      );
      const label =
        /<text x="[\d.]+" y="([\d.]+)" text-anchor="middle" font-size="11" fill="currentColor">(5[.\d]*)<\/text>/.exec(
          svg
        );
      const bar =
        /<rect x="[\d.]+" y="([\d.]+)" width="[\d.]+" height="([\d.]+)" fill="#112233"\/>/g;
      const second = [...svg.matchAll(bar)][1]!;
      return {
        y: Number(label![1]),
        text: label![2]!,
        top: Number(second[1]),
        height: Number(second[2])
      };
    };
    const outside = labelY("outside");
    expect(outside.y).toBeLessThan(outside.top);
    const inside = labelY("inside");
    expect(inside.y).toBeGreaterThan(inside.top);
    expect(inside.y).toBeLessThan(inside.top + inside.height);
    const center = labelY("center", "0.0");
    expect(center.y).toBeCloseTo(center.top + center.height / 2 + 4, 0);
    expect(center.text).toBe("5.0");
  });

  it("puts the legend at the side the chart names", () => {
    const at = (legendPos: NonNullable<ChartDrawOptions["legendPos"]>) => {
      const svg = draw({ type: "bar" }, { legendPos });
      const swatch = /<rect x="([\d.]+)" y="([\d.]+)" width="11" height="11" rx="2"/.exec(svg)!;
      return { x: Number(swatch[1]), y: Number(swatch[2]) };
    };
    expect(at("top").y).toBeLessThan(30);
    expect(at("bottom").y).toBeGreaterThan(360);
    expect(at("left").x).toBe(8);
    expect(at("right").x).toBeGreaterThan(600);
    // the plot gives way: bars stay clear of the legend column
    const bars = (pos: "left" | "right") =>
      [
        ...draw({ type: "bar" }, { legendPos: pos }).matchAll(
          /<rect x="([\d.]+)" y="[\d.]+" width="([\d.]+)" height="[\d.]+" fill="#112233"/g
        )
      ].map((m) => Number(m[1]) + Number(m[2]));
    expect(Math.max(...bars("right"))).toBeLessThan(at("right").x);
    expect(Math.min(...bars("left"))).toBeGreaterThan(at("left").x + 40);
  });
});
