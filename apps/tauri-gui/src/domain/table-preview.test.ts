import { describe, expect, it } from "vitest";
import { readTablePreviewResult, tableFooter } from "./table-preview.js";

describe("table preview", () => {
  it("reads the runtime's tables as text cells", () => {
    expect(
      readTablePreviewResult({
        success: true,
        tables: [
          {
            name: "Kosten",
            columns: ["Posten", "Betrag"],
            rows: [
              ["Miete", 1200],
              ["Strom", null],
              [true, 2.5]
            ],
            totalRows: 3
          }
        ]
      })
    ).toEqual({
      kind: "tables",
      tables: [
        {
          name: "Kosten",
          columns: ["Posten", "Betrag"],
          rows: [
            ["Miete", "1200"],
            ["Strom", ""],
            ["TRUE", "2.5"]
          ],
          totalRows: 3
        }
      ]
    });
  });

  it("passes the runtime's sentence through when there is no table", () => {
    expect(
      readTablePreviewResult({ success: false, error: "This file is outside the chat's folders." })
    ).toEqual({
      kind: "error",
      message: "This file is outside the chat's folders."
    });
    expect(readTablePreviewResult({ success: true, tables: [] }).kind).toBe("error");
  });

  it("says how many rows are shown when the file holds more", () => {
    const table = { name: "t", columns: ["a"], rows: [["1"]], totalRows: 1 };
    expect(tableFooter(table)).toBe("1 row · 1 column");
    expect(tableFooter({ ...table, columns: ["a", "b"], totalRows: 2500 })).toBe(
      "2500 rows · 2 columns · first 1 shown"
    );
  });
});
