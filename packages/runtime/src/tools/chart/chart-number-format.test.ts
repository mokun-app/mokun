import { describe, expect, it } from "vitest";

import { formatByCode, formatChartValue } from "./chart-number-format.js";

describe("formatByCode", () => {
  it.each([
    [8.5, "0.0", "8.5"],
    [3, "0.0", "3.0"],
    [1234.5, "#,##0", "1,235"],
    [1234.5, "#,##0.00", "1,234.50"],
    [0.256, "0%", "26%"],
    [0.256, "0.0%", "25.6%"],
    [12, '0" Mio"', "12 Mio"],
    [12, '"EUR "0.00', "EUR 12.00"],
    [12, "0\\h", "12h"],
    [7, "[Red]0", "7"],
    [-7, "0;(0)", "(7)"]
  ])("prints %s with %s as %s", (value, code, expected) => {
    expect(formatByCode(value, code)).toBe(expected);
  });

  it("follows the locale of the chart", () => {
    expect(formatByCode(1234.5, "#,##0.0", "de-DE")).toBe("1.234,5");
  });

  it("leaves General, text and date formats to the drawing's own rule", () => {
    expect(formatByCode(5, "General")).toBeNull();
    expect(formatByCode(5, "dd.mm.yyyy")).toBeNull();
    expect(formatByCode(5, "@")).toBeNull();
    expect(formatChartValue(5, {})).toBe("5");
  });
});
