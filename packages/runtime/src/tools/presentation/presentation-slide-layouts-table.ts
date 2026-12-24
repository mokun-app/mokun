import { asScalarString } from "../../utils/unknown-record.js";
import { normalizeHexColor } from "../document-writer.js";
import type { SlideSpec } from "./presentation-generator-types.js";
import {
  H,
  MARGIN,
  CONTENT_W,
  addHeading,
  addRunningHeader,
  type PptxSlide,
  type SlideRenderContext
} from "./presentation-slide-primitives.js";

const NUMERIC_CELL = /^[-+−]?[$€£¥]?\s?[\d.,']+\s?(%|[kKmMbB]n?|€|\$|x|×|h|ms|s|pt|pp)?$/;

/** A column is numeric when most of its non-empty cells look like figures → right-aligned. */
function numericColumns(rows: Array<Array<unknown>>, columns: number): boolean[] {
  return Array.from({ length: columns }, (_, c) => {
    const cells = rows.map((r) => asScalarString(r[c]).trim()).filter(Boolean);
    if (cells.length === 0) return false;
    return cells.filter((cell) => NUMERIC_CELL.test(cell)).length / cells.length >= 0.75;
  });
}

/**
 * Modern data table: no vertical rules, a strong rule under the header,
 * hairlines between rows, figures right-aligned, first column emphasized.
 * Explicit headerFill/zebraFill/borderColor (replicating a design) still win.
 */
function renderTable(slide: PptxSlide, s: SlideSpec, ctx: SlideRenderContext): void {
  const { theme } = ctx;
  addRunningHeader(slide, ctx);
  const top = addHeading(slide, ctx, s.title, s.subtitle);

  const table = s.table;
  if (!table || table.columns.length === 0) return;

  const headerFill = table.headerFill ? normalizeHexColor(table.headerFill, ctx.accent) : undefined;
  const headerColor = normalizeHexColor(
    table.headerColor,
    headerFill ? "FFFFFF" : theme.mutedColor
  );
  const borderColor = normalizeHexColor(table.borderColor, theme.hairline);
  // Hairline rows by default; an explicit zebraFill means a design is being replicated.
  const zebra = table.zebra ?? Boolean(table.zebraFill);
  const zebraFill = normalizeHexColor(table.zebraFill, theme.surface);
  const none = { type: "none" };
  const hair = { type: "solid", pt: 0.75, color: borderColor };
  const strong = { type: "solid", pt: 1.25, color: headerFill ?? theme.rule };

  const body = table.rows.slice(0, 20);
  const numeric = numericColumns(body, table.columns.length);
  const available = H - 0.85 - top;
  const rowH = Math.max(0.34, Math.min(0.62, available / (body.length + 1)));
  const fontSize = rowH >= 0.5 ? 15 : rowH >= 0.42 ? 13 : 11;

  const headerRow = table.columns.map((column, c) => ({
    text: String(column),
    options: {
      bold: true,
      fontSize: fontSize - 2,
      color: headerColor,
      fontFace: theme.bodyFont,
      charSpacing: headerFill ? 0 : 0.6,
      align: numeric[c] ? ("right" as const) : ("left" as const),
      valign: "bottom" as const,
      ...(headerFill ? { fill: { color: headerFill } } : {}),
      border: [none, none, strong, none]
    }
  }));

  const bodyRows = body.map((row, r) =>
    table.columns.map((_, c) => {
      const value = row[c];
      return {
        text: value === null || value === undefined ? "" : String(value),
        options: {
          color: theme.textColor,
          bold: c === 0,
          fontFace: theme.bodyFont,
          align: numeric[c] ? ("right" as const) : ("left" as const),
          valign: "middle" as const,
          border: [none, none, r === body.length - 1 ? strong : hair, none],
          ...(zebra && r % 2 === 1 ? { fill: { color: zebraFill } } : {})
        }
      };
    })
  );

  slide.addTable([headerRow, ...bodyRows], {
    x: MARGIN,
    y: top,
    w: CONTENT_W,
    fontSize,
    rowH,
    margin: [0.04, 0.12, 0.04, 0.12],
    autoPage: false
  });
}

export { renderTable };
