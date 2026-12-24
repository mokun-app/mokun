/**
 * The parts of an editable deck slide as pptxgenjs shapes, in slide inches: a
 * text box (runs and box options from the text read off the rendered DOM,
 * `deck-slide-text-script.ts`), a picture layer, a native shape
 * (`artifact-export-pptx-box-shapes.ts`) and a table
 * (`artifact-export-pptx-tables.ts`; its borders are written by
 * `artifact-export-pptx-table-borders.ts`).
 */

import { xmlSafeText, POINTS_PER_INCH, type PptxTextRun } from "./artifact-export-pptx.js";
import { ADJ_STEPS } from "./artifact-export-pptx-box-shapes.js";
import type { SlideLayer } from "./artifact-export-pptx-layers.js";
import { pptxHyperlink } from "./artifact-export-pptx-links.js";
import type { SlideTable, TableCellPlan } from "./artifact-export-pptx-tables.js";
import type { DeckTextBox, DeckTextParagraph } from "../deck/deck-slide-text-script.js";

export const round = (value: number, places: number): number => {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
};

function paragraphRuns(
  paragraph: DeckTextParagraph,
  box: Pick<DeckTextBox, "indentPx" | "rtl">,
  last: boolean,
  pt: number
): PptxTextRun[] {
  const lineSpacing = round(paragraph.lineHeightPx * pt, 1);
  const bulletIndent = round(box.indentPx * pt, 1);
  const bullet = paragraph.bullet
    ? paragraph.bullet.kind === "number"
      ? {
          type: "number",
          style: paragraph.bullet.scheme ?? "arabicPeriod",
          ...(paragraph.bullet.startAt ? { numberStartAt: paragraph.bullet.startAt } : {}),
          indent: bulletIndent
        }
      : { characterCode: paragraph.bullet.code ?? "2022", indent: bulletIndent }
    : undefined;
  return paragraph.runs.map((run, index) => ({
    text: xmlSafeText(run.text),
    options: {
      fontFace: run.font,
      fontSize: round(run.sizePx * pt, 1),
      bold: run.bold,
      italic: run.italic,
      ...(run.underline ? { underline: { style: "sng" } } : {}),
      ...(run.link
        ? {
            hyperlink: pptxHyperlink(run.link),
            ...(run.underline ? {} : { underline: { style: "none" } })
          }
        : {}),
      ...(run.strike ? { strike: "sngStrike" } : {}),
      ...(run.shift === "super" ? { superscript: true } : {}),
      ...(run.shift === "sub" ? { subscript: true } : {}),
      color: run.color,
      ...(run.alpha < 0.99 ? { transparency: Math.round((1 - run.alpha) * 100) } : {}),
      ...(run.spacingPx ? { charSpacing: round(run.spacingPx * pt, 2) } : {}),
      align: paragraph.align,
      lineSpacing,
      ...(paragraph.spaceBeforePx > 0.5
        ? { paraSpaceBefore: round(paragraph.spaceBeforePx * pt, 1) }
        : {}),
      ...(paragraph.level > 0 ? { indentLevel: paragraph.level } : {}),
      ...(index === 0 && bullet ? { bullet } : {}),
      ...(box.rtl ? { rtlMode: true } : {}),
      ...(run.breakBefore ? { softBreakBefore: true } : {}),
      ...(index === paragraph.runs.length - 1 && !last ? { breakLine: true } : {})
    }
  }));
}

export function textBoxShape(
  box: DeckTextBox,
  inchPerPx: number,
  name: string
): { runs: PptxTextRun[]; options: Record<string, unknown> } {
  const pt = inchPerPx * POINTS_PER_INCH;
  const runs = box.paragraphs.flatMap((paragraph, index) =>
    paragraphRuns(paragraph, box, index === box.paragraphs.length - 1, pt)
  );
  return {
    runs,
    options: {
      objectName: name,
      x: round(box.x * inchPerPx, 6),
      y: round(box.y * inchPerPx, 6),
      w: round(box.w * inchPerPx, 6),
      h: round(box.h * inchPerPx, 6),
      margin: 0,
      valign: "top",
      wrap: box.wrap,
      fit: "none"
    }
  };
}

/**
 * The picture options of a layer: its original image file at the frame the page
 * showed it in, else its capture (also the fallback of an svg) at its rect.
 */
export function layerPicture(layer: SlideLayer, inchPerPx: number, name: string) {
  const raster = layer.source?.kind === "raster" ? layer.source : undefined;
  const frame = raster?.frame ?? layer;
  return {
    objectName: name,
    data: raster
      ? `image/${raster.format};base64,${raster.bytes.toString("base64")}`
      : `image/png;base64,${layer.image.toString("base64")}`,
    x: round(frame.x * inchPerPx, 6),
    y: round(frame.y * inchPerPx, 6),
    w: round(frame.w * inchPerPx, 6),
    h: round(frame.h * inchPerPx, 6),
    ...(layer.source && layer.source.transparency > 0
      ? { transparency: layer.source.transparency }
      : {}),
    ...(layer.link ? { hyperlink: pptxHyperlink(layer.link) } : {})
  };
}

/**
 * The `addShape` arguments of a layer that is a native shape: the path as the
 * frame, paints with their transparency, a centred outline in points, and the
 * rounded corner as the radius in inches (pptxgenjs turns it into `adj`).
 */
export function layerShape(
  layer: SlideLayer,
  inchPerPx: number,
  name: string
): { type: string; options: Record<string, unknown> } {
  const { geometry, frame, fill, line } = layer.shape!;
  const transparency = (percent: number) => (percent > 0 ? { transparency: percent } : {});
  return {
    type: geometry.kind,
    options: {
      objectName: name,
      x: round(frame.x * inchPerPx, 6),
      y: round(frame.y * inchPerPx, 6),
      w: round(frame.w * inchPerPx, 6),
      h: round(frame.h * inchPerPx, 6),
      ...(fill ? { fill: { color: fill.color, ...transparency(fill.transparency) } } : {}),
      line: line
        ? {
            color: line.color,
            width: round(line.width * inchPerPx * POINTS_PER_INCH, 3),
            ...transparency(line.transparency)
          }
        : { type: "none" },
      ...(geometry.kind === "roundRect"
        ? {
            rectRadius: round(
              (geometry.adj / ADJ_STEPS) * Math.min(frame.w, frame.h) * inchPerPx,
              6
            )
          }
        : {}),
      ...(layer.link ? { hyperlink: pptxHyperlink(layer.link) } : {})
    }
  };
}

/** The `addShape` options of an empty picture placeholder: its frame, nothing painted (the placeholder patch keeps only the frame). */
export function slotShape(
  layer: SlideLayer,
  inchPerPx: number,
  name: string
): Record<string, unknown> {
  return {
    objectName: name,
    x: round(layer.x * inchPerPx, 6),
    y: round(layer.y * inchPerPx, 6),
    w: round(layer.w * inchPerPx, 6),
    h: round(layer.h * inchPerPx, 6),
    line: { type: "none" }
  };
}

/** A table cell as pptxgenjs takes it. */
export interface PptxTableCell {
  text: PptxTextRun[] | string;
  options: Record<string, unknown>;
}

/**
 * The size an empty cell's paragraph is set in: a table row grows to fit its
 * tallest cell, and the page's empty cell has no line, so it must not hold one
 * (PowerPoint's smallest text size).
 * @provenance external
 */
const EMPTY_CELL_FONT_PT = 1;

/** A coordinate pptxgenjs reads as inches: below a ten-thousandth of an inch it would read it as EMU. */
const frameInches = (px: number, inchPerPx: number): number => {
  const inches = px * inchPerPx;
  return Math.abs(inches) < 1e-4 ? 0 : round(inches, 6);
};

/** pptxgenjs reads a cell's top margin of an inch or more as points. */
function cellMargin(margin: TableCellPlan["margin"], inchPerPx: number): number[] {
  const inches = margin.map((px) => round(px * inchPerPx, 5));
  return inches[0]! >= 1 ? margin.map((px) => round(px * inchPerPx * POINTS_PER_INCH, 2)) : inches;
}

function tableCell(cell: TableCellPlan, inchPerPx: number): PptxTableCell {
  const pt = inchPerPx * POINTS_PER_INCH;
  const runs = cell.paragraphs.flatMap((paragraph, index) =>
    paragraphRuns(paragraph, cell, index === cell.paragraphs.length - 1, pt)
  );
  return {
    text: runs.length > 0 ? runs : "",
    options: {
      ...(cell.colSpan > 1 ? { colspan: cell.colSpan } : {}),
      ...(cell.rowSpan > 1 ? { rowspan: cell.rowSpan } : {}),
      fontFace: cell.font.face,
      fontSize: runs.length > 0 ? round(cell.font.sizePx * pt, 1) : EMPTY_CELL_FONT_PT,
      valign: cell.valign,
      margin: cellMargin(cell.margin, inchPerPx),
      ...(cell.fill
        ? {
            fill: {
              color: cell.fill.color,
              ...(cell.fill.alpha < 0.995
                ? { transparency: round((1 - cell.fill.alpha) * 100, 1) }
                : {})
            }
          }
        : {})
    }
  };
}

/** The pptxgenjs arguments of a native table: rows of the cells that start in them, and the grid's frame. */
export function tableShape(
  table: SlideTable,
  inchPerPx: number,
  name: string
): { rows: PptxTableCell[][]; options: Record<string, unknown> } {
  const rows: PptxTableCell[][] = table.rowH.map(() => []);
  for (const cell of table.cells) rows[cell.row]!.push(tableCell(cell, inchPerPx));
  return {
    rows,
    options: {
      objectName: name,
      x: frameInches(table.x, inchPerPx),
      y: frameInches(table.y, inchPerPx),
      w: frameInches(table.w, inchPerPx),
      h: frameInches(table.h, inchPerPx),
      colW: table.colW.map((px) => round(px * inchPerPx, 6)),
      rowH: table.rowH.map((px) => round(px * inchPerPx, 6)),
      autoPage: false
    }
  };
}
