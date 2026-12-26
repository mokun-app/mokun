import { describe, expect, it } from "vitest";
import { normalizeTable, unwrapRowCells } from "./office-table-normalize.js";
import { titleFileStem } from "./title-file-stem.js";

describe("titleFileStem", () => {
  it("keeps the name the user gave — casing, spaces, umlauts", () => {
    expect(titleFileStem("Angebot Wartung", "document")).toBe("Angebot Wartung");
    expect(titleFileStem("Kostenbericht 2025", "document")).toBe("Kostenbericht 2025");
    expect(titleFileStem("Übersicht Größen", "document")).toBe("Übersicht Größen");
    expect(titleFileStem("Q3-Review (final)", "document")).toBe("Q3-Review (final)");
  });

  it("replaces path separators and invalid file-name characters only", () => {
    expect(titleFileStem("Kosten/Nutzen", "document")).toBe("Kosten-Nutzen");
    expect(titleFileStem("Kosten: 2025", "document")).toBe("Kosten 2025");
    expect(titleFileStem('Angebot "Wartung"', "document")).toBe("Angebot Wartung");
    expect(titleFileStem("a\\b|c*d?e<f>g", "document")).toBe("a-b-c-d-e-f-g");
    expect(titleFileStem("Zeile\neins\tzwei", "document")).toBe("Zeile eins zwei");
  });

  it("never yields a hidden file, a traversal, or a trailing dot/space", () => {
    expect(titleFileStem("../../etc/passwd", "document")).toBe("etc-passwd");
    expect(titleFileStem(".env", "document")).toBe("env");
    expect(titleFileStem("Bericht. ", "document")).toBe("Bericht");
    expect(titleFileStem("  Bericht  2025  ", "document")).toBe("Bericht 2025");
  });

  it("falls back when nothing usable remains or the stem is reserved on Windows", () => {
    expect(titleFileStem("", "workbook")).toBe("workbook");
    expect(titleFileStem(" /:*? ", "workbook")).toBe("workbook");
    expect(titleFileStem("...", "presentation")).toBe("presentation");
    expect(titleFileStem("CON", "document")).toBe("document");
  });

  it("caps the stem length on a code-point boundary", () => {
    const stem = titleFileStem(`${"😀".repeat(100)}`, "document");
    expect(Array.from(stem)).toHaveLength(80);
    expect(stem).toBe("😀".repeat(80));
    expect(titleFileStem(`${"a".repeat(79)} b`, "document")).toBe("a".repeat(79));
  });
});

describe("normalizeTable rows", () => {
  const columns = ["kit", "version"];

  it("reports every row it removes, with a reason", () => {
    // `[]` rows are what a strict-mode grammar on an item-less row schema lets the model write.
    const table = normalizeTable({ columns, rows: [[], [], []] });
    expect(table?.rows).toEqual([]);
    expect(table?.dropped).toEqual(
      [0, 1, 2].map((index) => ({
        index,
        kind: "row",
        reason: "row has no cells — expected 2: kit, version"
      }))
    );
  });

  it("keeps cell arrays and keyed rows; reports keyed rows that name no column and non-rows", () => {
    const table = normalizeTable({
      columns,
      rows: [
        ["Aurora", "4.2.1"],
        { Kit: "NebulaUI", version: "2.0" },
        { name: "x", ver: "1" },
        "CascadeKit/1.7"
      ]
    });
    expect(table?.rows).toEqual([
      ["Aurora", "4.2.1"],
      ["NebulaUI", "2.0"]
    ]);
    expect(table?.dropped).toEqual([
      {
        index: 2,
        kind: "row",
        reason: "row keys (name, ver) name no column — expected 2: kit, version"
      },
      {
        index: 3,
        kind: "row",
        reason: "row is not a cell array or {column: value} object — expected 2: kit, version"
      }
    ]);
  });

  it("keeps interior blank rows (layout, formula positions) and reports trailing ones", () => {
    const table = normalizeTable({
      columns,
      rows: [
        ["a", 1],
        ["", null],
        [{ formula: "SUM(B1:B2)" }, ""],
        ["", ""],
        [null, ""]
      ]
    });
    expect(table?.rows).toEqual([
      ["a", 1],
      ["", null],
      [{ formula: "SUM(B1:B2)" }, ""]
    ]);
    expect(table?.dropped).toEqual([
      { index: 3, kind: "row", reason: "blank row after the last row with content" },
      { index: 4, kind: "row", reason: "blank row after the last row with content" }
    ]);
  });

  it("reports rows past the cap once each and nothing else", () => {
    const table = normalizeTable(
      {
        columns,
        rows: [
          ["a", 1],
          ["b", 2],
          ["c", 3]
        ]
      },
      undefined,
      { columns: 5, rows: 2 }
    );
    expect(table?.rows).toEqual([
      ["a", 1],
      ["b", 2]
    ]);
    expect(table?.dropped).toEqual([{ index: 2, kind: "row", reason: "row cap 2" }]);
  });

  it("groups keyed-row values under keys that name no column into one note per table", () => {
    const table = normalizeTable({
      columns,
      rows: [
        { kit: "Aurora", version: "4.2.1", ver: "x", notes: "n" },
        { kit: "NebulaUI", version: "2.0" },
        { kit: "CascadeKit", ver: "1.7" }
      ]
    });
    expect(table?.rows).toEqual([
      ["Aurora", "4.2.1"],
      ["NebulaUI", "2.0"],
      ["CascadeKit", ""]
    ]);
    expect(table?.dropped).toEqual([
      {
        index: 0,
        kind: "row",
        reason:
          "values under keys that name no column were not written: ver [rows 0, 2], notes [row 0] — expected 2: kit, version"
      }
    ]);
  });
});

describe("normalizeTable cells keep the text the model typed", () => {
  it('turns a text cell into a number only on an exact round trip ("12,5" stays text)', () => {
    const table = normalizeTable({
      columns: ["a", "b", "c", "d", "e", "f", "g", "h"],
      rows: [["2.0", "1.70", "007", "12,5", "3", "3.5", 3, 3.5]]
    });
    expect(table?.rows).toEqual([["2.0", "1.70", "007", "12,5", 3, 3.5, 3, 3.5]]);
  });

  it("keeps rich-cell values, keyed-row values, column labels and stringified rows as typed", () => {
    const table = normalizeTable({
      columns: ["kit", { label: "1.10" }],
      rows: '[["NebulaUI", {"value": "2.0", "bold": true}], {"kit": "x", "1.10": "1.70"}]'
    });
    expect(table?.columns).toEqual(["kit", "1.10"]);
    expect(table?.rows).toEqual([
      ["NebulaUI", { value: "2.0", bold: true }],
      ["x", "1.70"]
    ]);
    expect(table?.dropped).toEqual([]);
  });
});

describe("unwrapRowCells", () => {
  it("unwraps a sole inner array of scalars and nothing else", () => {
    expect(unwrapRowCells([["GESAMT", "640 Euro", 3, null]])).toEqual([
      "GESAMT",
      "640 Euro",
      3,
      null
    ]);
    expect(unwrapRowCells(["a", "b"])).toEqual(["a", "b"]);
    expect(unwrapRowCells([["a", ["b"]]])).toEqual([["a", ["b"]]]);
    expect(unwrapRowCells([[]])).toEqual([[]]);
    expect(unwrapRowCells([["a"], ["b"]])).toEqual([["a"], ["b"]]);
  });

  it("keeps the wrapped totals row as a row of the table", () => {
    const table = normalizeTable({
      columns: ["Posten", "Betrag"],
      rows: [["Hotel", "210 Euro"], [["GESAMT", "640 Euro"]]]
    });
    expect(table?.rows).toEqual([
      ["Hotel", "210 Euro"],
      ["GESAMT", "640 Euro"]
    ]);
    expect(table?.dropped).toEqual([]);
  });
});
