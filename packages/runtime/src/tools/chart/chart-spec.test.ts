import { describe, expect, it } from "vitest";
import { normalizeChartSpec } from "./chart-spec.js";

describe("normalizeChartSpec", () => {
  it("answers a label field that is plain text instead of a list without throwing", () => {
    const normalized = normalizeChartSpec({
      type: "bar",
      categories: "quarters",
      series: [{ name: "Revenue", values: [3, 4] }]
    });

    // Text that is no JSON list names no categories: the spec is judged like one without labels.
    const withoutLabels = normalizeChartSpec({
      type: "bar",
      series: [{ name: "Revenue", values: [3, 4] }]
    });
    expect(normalized).toEqual(withoutLabels);
  });

  it("reads labels sent as a JSON list in a string", () => {
    const normalized = normalizeChartSpec({
      type: "bar",
      labels: '["Q1","Q2"]',
      series: [{ name: "Revenue", values: [3, 4] }]
    });

    expect(normalized.ok && normalized.spec.categories).toEqual(["Q1", "Q2"]);
  });
});
