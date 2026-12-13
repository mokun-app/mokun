import { describe, expect, it } from "vitest";

import { formatDateCode, formatNumberCode, isDateFormat } from "./xlsx-number-format.js";
import { readCellValue } from "./xlsx.js";

describe("Excel number formats", () => {
  it("names months and weekdays in the format's locale tag, English when untagged", () => {
    const date = new Date(Date.UTC(2026, 2, 2));
    expect(formatDateCode(date, "mmmm yyyy")).toBe("March 2026");
    expect(formatDateCode(date, "[$-407]mmmm yyyy")).toBe("März 2026");
    expect(formatDateCode(date, "[$-ja-JP]dddd")).toBe("月曜日");
    expect(formatDateCode(date, "[$-40C]ddd d mmm")).toMatch(/^lun\.? 2 mars$/);
  });

  it("reads the East Asian built-in date formats instead of a serial number", () => {
    // 46083 = 2026-03-02; id 31 is the ja-JP long date, 32 its time.
    expect(readCellValue(46083, 31).display).toBe("2026-03-02");
    expect(readCellValue(46083, 57).display).toBe("2026-03-02");
    expect(readCellValue(46083.5, 32).display).toBe("12:00");
  });

  it("formats the codes real workbooks use", () => {
    expect(formatNumberCode(13800, '#,##0.00 "€"')).toBe("13,800.00 €");
    expect(formatNumberCode(13800, "[$€-407] #,##0.00")).toBe("€ 13,800.00");
    expect(formatNumberCode(13800, '_-* #,##0.00 €_-;-* #,##0.00 €_-;_-* "-"?? €_-;_-@_-')).toBe(
      "13,800.00 €"
    );
    expect(formatNumberCode(-1234.5, "#,##0.00;[Red](#,##0.00)")).toBe("(1,234.50)");
    expect(formatNumberCode(-1234.5, "#,##0.00")).toBe("-1,234.50");
    expect(formatNumberCode(0.19, "0%")).toBe("19%");
    expect(formatNumberCode(0.1875, "0.00%")).toBe("18.75%");
    expect(formatNumberCode(1234567, "#,##0")).toBe("1,234,567");
    expect(formatNumberCode(0.1 + 0.2, undefined)).toBe("0.3");
    expect(formatNumberCode(12345.678, "0.00E+00")).toBe("1.23E+4");
    expect(formatNumberCode(42, 10)).toBe("4200.00%");
  });

  it("formats dates by code, month vs minute by context", () => {
    const date = new Date(Date.UTC(2025, 2, 31, 14, 5, 9));
    expect(isDateFormat("dd.mm.yyyy")).toBe(true);
    expect(isDateFormat("#,##0.00")).toBe(false);
    expect(formatDateCode(date, "dd.mm.yyyy")).toBe("31.03.2025");
    expect(formatDateCode(date, "yyyy-mm-dd hh:mm:ss")).toBe("2025-03-31 14:05:09");
    expect(formatDateCode(date, "d-mmm-yy")).toBe("31-Mar-25");
    expect(formatDateCode(date, "h:mm AM/PM")).toBe("2:05 PM");
  });

  it("unwraps every exceljs value shape — never [object Object]", () => {
    expect(readCellValue({ richText: [{ text: "Lizenz" }, { text: "kosten" }] }).display).toBe(
      "Lizenzkosten"
    );
    expect(readCellValue({ error: "#DIV/0!" }).display).toBe("#DIV/0!");
    expect(readCellValue({ text: "Portal", hyperlink: "https://x" }).display).toBe("Portal");
    expect(readCellValue({ formula: "B4+B5", result: 20500 }, "#,##0").display).toBe("20,500");
    expect(readCellValue({ sharedFormula: "B4", result: { error: "#REF!" } }).display).toBe(
      "#REF!"
    );
    expect(readCellValue({ formula: "C4+C5" })).toEqual({
      display: "=C4+C5",
      raw: "=C4+C5",
      uncalculated: true
    });
    expect(readCellValue(new Date(Date.UTC(2025, 2, 31)), "dd.mm.yyyy")).toEqual({
      display: "31.03.2025",
      raw: "2025-03-31"
    });
    expect(readCellValue(0.19, "0%")).toEqual({ display: "19%", raw: 0.19 });
    expect(readCellValue(true).display).toBe("TRUE");
  });
});
