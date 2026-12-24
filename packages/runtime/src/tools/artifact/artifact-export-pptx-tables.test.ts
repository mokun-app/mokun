import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";

import { buildEditableDeck } from "./artifact-export-pptx-editable.js";
import { stackSlideParts } from "./artifact-export-pptx-layers.js";
import { planMasters } from "./artifact-export-pptx-masters.js";
import { exportNote } from "./artifact-export.js";
import { tableFontUsage } from "./artifact-export-pptx-table-capture.js";
import { settleTableBorders } from "./artifact-export-pptx-table-borders.js";
import { planTable, type SlideTable } from "./artifact-export-pptx-tables.js";
import type {
  DeckTableBorder,
  DeckTableBox,
  DeckTableCellRead,
  DeckTableRead
} from "../deck/deck-table-script.js";

const line = (w: number, extra: Partial<DeckTableBorder> = {}): DeckTableBorder => ({
  w,
  style: "solid",
  color: "223344",
  alpha: 1,
  ...extra
});

const box = (extra: Partial<DeckTableBox> = {}): DeckTableBox => ({
  top: null,
  right: null,
  bottom: null,
  left: null,
  ...extra
});

const run = (text: string) => ({
  text,
  font: "Verdana",
  sizePx: 20,
  bold: false,
  italic: false,
  underline: false,
  strike: false,
  color: "111111",
  alpha: 1,
  spacingPx: 0
});

function cell(row: number, col: number, extra: Partial<DeckTableCellRead> = {}): DeckTableCellRead {
  return {
    row,
    col,
    rowSpan: 1,
    colSpan: 1,
    fill: null,
    box: box(),
    padding: [10, 16, 10, 16],
    valign: "middle",
    paragraphs: [
      {
        runs: [run(`r${row}c${col}`)],
        align: "left",
        lineHeightPx: 24,
        spaceBeforePx: 0,
        level: 0
      }
    ],
    indentPx: 0,
    rtl: false,
    font: { face: "Verdana", sizePx: 20 },
    ...extra
  };
}

/** A 2 x 2 grid of 200 x 50 cells at (100, 80); `rect` is the table element's border box. */
function read(extra: Partial<DeckTableRead> = {}): DeckTableRead {
  return {
    index: 0,
    x: 100,
    y: 80,
    rect: { x: 100, y: 80, w: 400, h: 100 },
    collapse: false,
    colW: [200, 200],
    rowH: [50, 50],
    cells: [cell(0, 0), cell(0, 1), cell(1, 0), cell(1, 1)],
    blocks: [],
    ...extra
  };
}

describe("settleTableBorders", () => {
  it("lets the wider collapsed border win, then the cell over its row", () => {
    const settled = settleTableBorders(
      read({
        collapse: true,
        cells: [
          cell(0, 0, { box: box({ bottom: line(1, { color: "AA0000" }) }) }),
          cell(0, 1),
          cell(1, 0, { box: box({ top: line(3, { color: "00AA00" }) }) }),
          cell(1, 1)
        ]
      })
    )!;
    expect(settled.grid.sides[0]![2]).toEqual({ w: 3, color: "00AA00", alpha: 1 });
    expect(settled.grid.sides[2]![0]).toEqual({ w: 3, color: "00AA00", alpha: 1 });

    const tie = settleTableBorders(
      read({
        collapse: true,
        cells: [cell(0, 0), cell(0, 1), cell(1, 0, { box: box({ top: line(2) }) }), cell(1, 1)],
        blocks: [
          {
            rank: 4,
            r0: 0,
            r1: 1,
            c0: 0,
            c1: 2,
            box: box({ bottom: line(2, { color: "FF00FF" }) })
          }
        ]
      })
    )!;
    expect(tie.grid.sides[0]![2]).toMatchObject({ color: "223344" });
    // the row's border continues under the column the cell does not draw one in
    expect(tie.grid.sides[1]![2]).toMatchObject({ color: "FF00FF" });
  });

  it("draws nothing where a hidden border meets another, and gives up on a style it cannot show", () => {
    const hidden = settleTableBorders(
      read({
        collapse: true,
        cells: [
          cell(0, 0, { box: box({ right: line(4) }) }),
          cell(0, 1, { box: box({ left: line(0, { style: "hidden" }) }) }),
          cell(1, 0),
          cell(1, 1)
        ]
      })
    )!;
    expect(hidden.grid.sides[0]![1]).toBeNull();
    expect(
      settleTableBorders(
        read({
          collapse: true,
          cells: [cell(0, 0, { box: box({ top: line(2, { style: "dashed" }) }) })]
        })
      )
    ).toBeNull();
  });

  it("draws two separate borders side by side as one line of their width, and refuses neighbours that differ", () => {
    const together = settleTableBorders(
      read({
        cells: [
          cell(0, 0, { box: box({ right: line(2) }) }),
          cell(0, 1, { box: box({ left: line(2) }) }),
          cell(1, 0),
          cell(1, 1)
        ]
      })
    )!;
    expect(together.grid.sides[0]![1]).toEqual({ w: 4, color: "223344", alpha: 1 });
    expect(together.grid.sides[1]![3]).toEqual({ w: 4, color: "223344", alpha: 1 });
    expect(
      settleTableBorders(
        read({
          cells: [
            cell(0, 0, { box: box({ right: line(2) }) }),
            cell(0, 1, { box: box({ left: line(2, { color: "FF0000" }) }) })
          ]
        })
      )
    ).toBeNull();
  });

  it("puts no border inside a merged cell and keeps the outer edge's alpha", () => {
    const settled = settleTableBorders(
      read({
        collapse: true,
        colW: [100, 100, 100],
        rect: { x: 100, y: 80, w: 300, h: 100 },
        cells: [
          cell(0, 0, { colSpan: 2, box: box({ bottom: line(1, { alpha: 0.2 }) }) }),
          cell(0, 2),
          cell(1, 0),
          cell(1, 1),
          cell(1, 2)
        ]
      })
    )!;
    // the merged cell's right side is the line between columns 1 and 2, not between 0 and 1
    expect(settled.grid.sides[0]![1]).toBeNull();
    expect(settled.grid.sides[0]![2]).toMatchObject({ w: 1, alpha: 0.2 });
    expect(settled.grid.sides[1]![2]).toMatchObject({ w: 1, alpha: 0.2 });
  });
});

describe("planTable", () => {
  it("adds half of a collapsed border, or a separate cell's own border, to the text's margin", () => {
    const collapsed = planTable(
      read({
        collapse: true,
        x: 102,
        y: 82,
        rect: { x: 100, y: 80, w: 404, h: 104 },
        cells: [
          cell(0, 0, { box: box({ top: line(4), left: line(4) }) }),
          cell(0, 1, { box: box({ top: line(4), right: line(4) }) }),
          cell(1, 0, { box: box({ bottom: line(4), left: line(4) }) }),
          cell(1, 1, { box: box({ bottom: line(4), right: line(4) }) })
        ]
      })
    ) as SlideTable;
    expect(collapsed.cells[0]!.margin).toEqual([12, 16, 10, 18]);

    const separate = planTable(
      read({
        cells: [
          cell(0, 0, { box: box({ top: line(3), left: line(3) }) }),
          cell(0, 1),
          cell(1, 0),
          cell(1, 1)
        ]
      })
    ) as SlideTable;
    expect(separate.cells[0]!.margin).toEqual([13, 16, 10, 19]);
    expect(separate.cells.map((c) => [c.row, c.col])).toEqual([
      [0, 0],
      [0, 1],
      [1, 0],
      [1, 1]
    ]);
    expect(separate.w).toBe(400);
    expect(separate.h).toBe(100);
  });

  it("refuses a frame that does not match the table element, and a reason the page gave", () => {
    expect(planTable(read({ rect: { x: 100, y: 80, w: 460, h: 100 } }))).toEqual({
      refused: "layout"
    });
    expect(planTable(read({ refused: "content" }))).toEqual({ refused: "content" });
    expect(planTable(read({ refused: "something-new" }))).toEqual({ refused: "layout" });
    expect(
      planTable(
        read({
          cells: [cell(0, 0, { box: box({ right: line(2, { style: "double" }) }) }), cell(0, 1)]
        })
      )
    ).toEqual({ refused: "paint" });
  });
});

const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64"
);

describe("a native table in the deck", () => {
  const table = planTable(
    read({
      collapse: true,
      x: 102,
      y: 82,
      rect: { x: 100, y: 80, w: 404, h: 104 },
      cells: [
        cell(0, 0, {
          colSpan: 2,
          fill: { color: "1E3A8A", alpha: 1 },
          box: box({
            top: line(4),
            left: line(4),
            right: line(4),
            bottom: line(2, { alpha: 0.25 })
          })
        }),
        cell(1, 0, { box: box({ left: line(4), bottom: line(4) }), valign: "bottom" }),
        cell(1, 1, {
          fill: { color: "F1F5F9", alpha: 0.5 },
          box: box({ right: line(4), bottom: line(4) }),
          paragraphs: []
        })
      ]
    })
  ) as SlideTable;

  it("is a graphic frame with the grid, spans, fills, margins, anchors and borders of the plan", async () => {
    const body = await buildEditableDeck(
      [{ image: png, text: { width: 1920, height: 1080, boxes: [] }, tables: [table], notes: "" }],
      "tables"
    );
    const xml = strFromU8(unzipSync(new Uint8Array(body))["ppt/slides/slide1.xml"]!);
    expect(xml).toContain('name="Table 1"');
    expect([...xml.matchAll(/<a:gridCol w="(\d+)"/g)].map((m) => Number(m[1]))).toEqual([
      1_270_000, 1_270_000
    ]);
    expect(xml).toMatch(/<a:tc gridSpan="2">/);
    expect(xml).toMatch(/<a:tc hMerge="1">/);
    expect((xml.match(/<a:tc[ >]/g) ?? []).length).toBe(4);
    expect(xml).toContain('anchor="b"');
    expect(xml).toContain('<a:srgbClr val="1E3A8A"/>');
    expect(xml).toMatch(/<a:srgbClr val="F1F5F9"><a:alpha val="50000"\/><\/a:srgbClr>/);
    // the merged header's bottom side, with its alpha, sits on both grid cells it covers
    const alphaLines = xml.match(
      /<a:lnB w="12700"[^>]*><a:solidFill><a:srgbClr val="223344"><a:alpha val="25000"\/>/g
    );
    expect(alphaLines).toHaveLength(2);
    // no border of pptxgenjs's own is left beside ours
    const cells = xml.match(/<a:tcPr[^>]*>[\s\S]*?<\/a:tcPr>/g) ?? [];
    for (const properties of cells) {
      for (const side of ["lnL", "lnR", "lnT", "lnB"]) {
        expect(properties.match(new RegExp(`<a:${side} `, "g"))).toHaveLength(1);
      }
    }
    // an id no other shape has
    const ids = [...xml.matchAll(/<p:cNvPr id="(\d+)"/g)].map((m) => m[1]);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("keeps a table out of the layouts and above what it overlaps", () => {
    const parts = stackSlideParts([], [], [], [table]);
    const plan = planMasters([
      { image: Buffer.from("a"), parts },
      { image: Buffer.from("b"), parts }
    ]);
    expect(plan.layouts.flatMap((layout) => layout.parts)).toEqual([]);
    expect(plan.slides.every((slide) => slide.moved.every((moved) => !moved))).toBe(true);
  });

  it("reports its text to the font embedding and its refusals in the export note", () => {
    const usage = tableFontUsage([table]);
    expect(usage.boxes.map((b) => b.paragraphs.length)).toEqual([1, 1, 0]);
    expect(
      exportNote(
        [],
        [],
        [],
        [
          { slide: 2, reason: "content" },
          { slide: 4, reason: "spacing" }
        ]
      )
    ).toBe("table-fallbacks=2:content,4:spacing");
    expect(
      exportNote(
        [3],
        ["Brand Sans"],
        [{ slide: 5, reason: "kind" }],
        [{ slide: 2, reason: "paint" }]
      )
    ).toBe(
      "image-only-slides=3;chart-fallbacks=5:kind;table-fallbacks=2:paint;missing-fonts=Brand%20Sans"
    );
  });
});
