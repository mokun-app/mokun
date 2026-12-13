import { describe, expect, it } from "vitest";

import { extractTabularXlsx, isXlsxOutputPath } from "./run-analysis-xlsx-output.js";

describe("extractTabularXlsx", () => {
  it("extracts an array of records with column union", () => {
    const table = extractTabularXlsx([
      { region: "Nord", amount: 100 },
      { region: "Süd", amount: 250.5, note: "ok" }
    ]);
    expect(table).not.toBeNull();
    expect(table!.columns).toEqual(["region", "amount", "note"]);
    expect(table!.rows).toEqual([
      ["Nord", 100, null],
      ["Süd", 250.5, "ok"]
    ]);
  });

  it("extracts {columns, rows} objects (record rows and array rows)", () => {
    const byRecord = extractTabularXlsx({
      columns: ["a", "b"],
      rows: [{ a: 1, b: "x" }]
    });
    expect(byRecord).not.toBeNull();
    expect(byRecord!.rows).toEqual([[1, "x"]]);

    const byArray = extractTabularXlsx({
      columns: ["a", "b"],
      rows: [
        [1, "x"],
        [2, null]
      ]
    });
    expect(byArray).not.toBeNull();
    expect(byArray!.rows).toEqual([
      [1, "x"],
      [2, null]
    ]);
  });

  it("extracts a pandas-style dict of series", () => {
    const table = extractTabularXlsx({ region: ["Nord", "Süd"], amount: [100, 250] });
    expect(table).not.toBeNull();
    expect(table!.columns).toEqual(["region", "amount"]);
    expect(table!.rows).toEqual([
      ["Nord", 100],
      ["Süd", 250]
    ]);
  });

  it("keeps rich cell objects (formula/numFmt) through the cell coercion plane", () => {
    const table = extractTabularXlsx([
      { name: "total", amount: { formula: "SUM(B2:B9)", numFmt: "#,##0.00" } }
    ]);
    expect(table).not.toBeNull();
    expect(table!.rows[0]![1]).toEqual({ formula: "SUM(B2:B9)", numFmt: "#,##0.00" });
  });

  it("returns null for non-tabular results", () => {
    expect(extractTabularXlsx("plain text")).toBeNull();
    expect(extractTabularXlsx(42)).toBeNull();
    expect(extractTabularXlsx({ summary: "ok", count: 3 })).toBeNull();
    expect(extractTabularXlsx([])).toBeNull();
    expect(extractTabularXlsx(["string", 42])).toBeNull();
  });

  it("marks truncated non-record entries", () => {
    const table = extractTabularXlsx([{ a: 1 }, "noise", null]);
    expect(table).not.toBeNull();
    expect(table!.rows).toEqual([[1]]);
    expect(table!.truncated).toBe(true);
  });
});

describe("isXlsxOutputPath", () => {
  it("accepts case-insensitive .xlsx only", () => {
    expect(isXlsxOutputPath("a/b/Report.XLSX")).toBe(true);
    expect(isXlsxOutputPath("a/b/report.xlsx")).toBe(true);
    expect(isXlsxOutputPath("a/b/report.csv")).toBe(false);
    expect(isXlsxOutputPath("a/b/report")).toBe(false);
    expect(isXlsxOutputPath("a/b/report.xlsm")).toBe(false);
  });
});
