import { describe, expect, it } from "vitest";

import { dataExtent, officeAxis } from "./chart-axis-scale.js";
import { normalizeChartSpec } from "./chart-spec.js";

describe("officeAxis: Excel's automatic scale", () => {
  // [data min, data max] → [axis min, axis max, major unit], by the documented rule:
  // zero when the span is >= 1/6 of the largest value, the far end 5 % of the span past
  // the largest value, the smallest 1/2/5 x 10^n unit with at most ten intervals.
  const table: Array<[string, [number, number], [number, number, number]]> = [
    ["0 to 5.0 runs to 6, not 8", [0, 5], [0, 6, 1]],
    ["0 to 10 needs a unit of 2", [0, 10], [0, 12, 2]],
    ["0 to 100 runs to 120", [0, 100], [0, 120, 20]],
    ["0 to 9", [0, 9], [0, 10, 1]],
    ["0 to 0.42", [0, 0.42], [0, 0.45, 0.05]],
    ["0 to 13800", [0, 13800], [0, 16000, 2000]],
    ["0 to 1.2 million", [0, 1_234_567], [0, 1_400_000, 200_000]],
    ["a smallest value that is far from the largest keeps the zero", [3, 9], [0, 10, 1]],
    ["a value alone starts at zero", [5, 5], [0, 6, 1]],
    ["nothing at all", [0, 0], [0, 1, 0.1]],
    ["across zero", [-3, 7], [-4, 8, 2]],
    ["all negative runs up to zero", [-8, -2], [-9, 0, 1]]
  ];
  it.each(table)("%s", (_name, extent, [lo, hi, major]) => {
    const axis = officeAxis(extent, {});
    expect([axis.lo, axis.hi]).toEqual([lo, hi]);
    expect(axis.ticks).toEqual(
      Array.from({ length: Math.round((hi - lo) / major) + 1 }, (_, i) =>
        Number((lo + i * major).toPrecision(12))
      )
    );
  });

  it("leaves the zero when the data sits close to the top of its range", () => {
    const axis = officeAxis([100, 102], {});
    expect(axis.lo).toBeGreaterThan(90);
    expect(axis.lo).toBeLessThan(100);
    expect(axis.ticks.at(-1)!).toBeGreaterThanOrEqual(102);
  });

  it("covers the data with at most ten intervals, whatever the range", () => {
    for (const max of [0.3, 1, 4.4, 7, 19, 64, 250, 3_700, 88_000, 5_000_000]) {
      const axis = officeAxis([0, max], {});
      expect(axis.hi).toBeGreaterThanOrEqual(max);
      expect(axis.ticks.length - 1).toBeLessThanOrEqual(10);
      expect(axis.ticks.length - 1).toBeGreaterThanOrEqual(4);
    }
  });

  it("takes the bounds and units a chart part names, and picks the rest around them", () => {
    expect(officeAxis([0, 5], { max: 8, major: 2 })).toMatchObject({
      lo: 0,
      hi: 8,
      ticks: [0, 2, 4, 6, 8]
    });
    expect(officeAxis([0, 5], { max: 8 }).ticks.at(-1)).toBe(8);
    expect(officeAxis([0, 5], { min: 1 })).toMatchObject({ lo: 1, hi: 5.5 });
    expect(officeAxis([0, 5], { min: -10, max: 10, major: 5 }).ticks).toEqual([-10, -5, 0, 5, 10]);
  });

  it("places minor ticks between the major ones", () => {
    expect(officeAxis([0, 5], { major: 1, minor: 0.5 }).minorTicks).toEqual([
      0.5, 1.5, 2.5, 3.5, 4.5, 5.5
    ]);
    expect(officeAxis([0, 5], {}).minorTicks).toEqual([]);
  });

  it("does not draw an unbounded number of ticks for a tiny unit", () => {
    const axis = officeAxis([0, 1_000_000], { major: 0.001, minor: 0.0001 });
    expect(axis.ticks.length).toBeLessThanOrEqual(201);
    expect(axis.minorTicks).toEqual([]);
  });
});

describe("dataExtent", () => {
  const spec = (type: string, values: number[][]) => {
    const normalized = normalizeChartSpec({
      type,
      categories: values[0]!.map((_, i) => `c${i}`),
      series: values.map((v, i) => ({ name: `s${i}`, values: v }))
    });
    if (!normalized.ok) throw new Error(normalized.error);
    return normalized.spec;
  };

  it("keeps plain data as it is and adds stacks up", () => {
    expect(
      dataExtent(
        spec("bar", [
          [3, 4],
          [5, 9]
        ])
      )
    ).toEqual([3, 9]);
    expect(
      dataExtent(
        spec("stacked", [
          [3, -4],
          [5, 9]
        ])
      )
    ).toEqual([-4, 9]);
    expect(
      dataExtent(
        spec("stacked_area", [
          [3, 4],
          [5, 9]
        ])
      )
    ).toEqual([0, 13]);
  });
});
