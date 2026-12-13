import { describe, expect, it } from "vitest";
import { spannedWidthDxa, tableColumnWidthsDxa } from "./document-table-widths.js";

describe("tableColumnWidthsDxa", () => {
  it("gives every column a share of the page even when the caller names no widths", () => {
    const widths = tableColumnWidthsDxa(
      {
        columns: ["Tool", "Licence", "Sync", "Offline", "Plugins"],
        rows: [
          [
            "Quillnote",
            "MIT",
            "Own server or folder sync",
            "Full",
            "Community plugins, a small API"
          ],
          ["Paperdesk", "AGPL-3.0", "Paid hosted sync", "Partial", "None"]
        ]
      },
      9000
    );
    expect(widths).toHaveLength(5);
    expect(widths.reduce((sum, w) => sum + w, 0)).toBeGreaterThanOrEqual(8995);
    expect(Math.min(...widths)).toBeGreaterThan(1000);
    const [, licence, , , plugins] = widths;
    expect(plugins ?? 0).toBeGreaterThan(licence ?? 0);
  });

  it("gives a short column room for its longest word beside long prose columns", () => {
    const prose = "A long sentence about sync, offline access and plugin systems that wraps a lot";
    const widths = tableColumnWidthsDxa(
      {
        columns: ["Tool", "Sync", "Offline", "Plugins"],
        rows: [
          ["Paperdesk", prose, prose, prose],
          ["Ink", prose, prose, prose]
        ]
      },
      9000
    );
    // "Paperdesk": nine glyphs and the cell margins.
    expect(widths[0]).toBeGreaterThanOrEqual(9 * 120 + 260);
    expect(widths.reduce((sum, w) => sum + w, 0)).toBeGreaterThanOrEqual(8995);
    expect(widths[1]).toBe(widths[2]);
  });

  it("shrinks word floors in proportion when they do not fit together", () => {
    const widths = tableColumnWidthsDxa(
      { columns: ["Supercalifragilistic", "Antidisestablishment"], rows: [] },
      3000
    );
    expect(widths).toEqual([1500, 1500]);
  });

  it("keeps the caller's relative widths", () => {
    expect(tableColumnWidthsDxa({ columns: ["A", "B"], rows: [], widths: [1, 3] }, 8000)).toEqual([
      2000, 6000
    ]);
  });

  it("ignores widths that do not fit the columns", () => {
    const widths = tableColumnWidthsDxa(
      { columns: ["A", "B"], rows: [["x", "y"]], widths: [1] },
      8000
    );
    expect(widths).toEqual([4000, 4000]);
  });

  it("sums the columns a merged cell spans", () => {
    expect(spannedWidthDxa([1000, 2000, 3000], 1, 2)).toBe(5000);
    expect(spannedWidthDxa([1000, 2000, 3000], 2, 1)).toBe(3000);
  });
});
