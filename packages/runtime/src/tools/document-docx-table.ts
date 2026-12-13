/**
 * DOCX table renderer: a table spec becomes a Word table with merges, zebra
 * rows and per-cell formatting.
 */

import type { DocumentTableSpec } from "./document-writer-types.js";
import { formatOfficeCell, isNumericCell, resolveTheme } from "./document-writer-theme.js";
import { tableMergePlan } from "./document-table-merge.js";
import { spannedWidthDxa, tableColumnWidthsDxa } from "./document-table-widths.js";
import type { OfficeSheetCell } from "./office-table-normalize.js";
import type { DocxModule } from "./document-docx-text.js";

/** Table width on an A4/Letter page with default margins, in twentieths of a point. */
const DOCX_TABLE_WIDTH_DXA = 9000; // @provenance design fits the text width of both A4 and Letter at default margins

export function docxTable(
  docx: DocxModule,
  spec: DocumentTableSpec,
  docTheme?: import("./document-writer-types.js").DocumentTheme
): import("docx").Table {
  const {
    AlignmentType,
    BorderStyle,
    Paragraph,
    ShadingType,
    Table,
    TableCell,
    TableRow,
    TextRun,
    WidthType
  } = docx;
  const theme = resolveTheme(docTheme, spec.theme);
  const zebra = spec.zebra ?? true;
  const border = { style: BorderStyle.SINGLE, size: 4, color: theme.borderColor };
  const borders = {
    top: border,
    bottom: border,
    left: border,
    right: border,
    insideHorizontal: border,
    insideVertical: border
  };
  const merges = tableMergePlan(spec);
  const widths = tableColumnWidthsDxa(spec, DOCX_TABLE_WIDTH_DXA);
  const alignmentOf = (cell: OfficeSheetCell | undefined) => {
    const align = cell && typeof cell === "object" ? cell.align : undefined;
    if (align === "center") return AlignmentType.CENTER;
    if (align === "right" || (!align && isNumericCell(cell))) return AlignmentType.RIGHT;
    return undefined;
  };
  const cellFor = (
    rowIndex: number,
    columnIndex: number,
    children: import("docx").Paragraph[],
    fill?: string
  ) => {
    const span = merges.span.get(`${rowIndex}:${columnIndex}`);
    return new TableCell({
      width: {
        size: spannedWidthDxa(widths, columnIndex, span?.columnSpan ?? 1),
        type: WidthType.DXA
      },
      ...(fill ? { shading: { type: ShadingType.CLEAR, fill } } : {}),
      ...(span && span.columnSpan > 1 ? { columnSpan: span.columnSpan } : {}),
      ...(span && span.rowSpan > 1 ? { rowSpan: span.rowSpan } : {}),
      margins:
        rowIndex === 0
          ? { top: 90, bottom: 90, left: 130, right: 130 }
          : { top: 70, bottom: 70, left: 130, right: 130 },
      children
    });
  };
  const headerRow = new TableRow({
    tableHeader: true,
    children: spec.columns.flatMap((column, columnIndex) =>
      merges.covered.has(`0:${columnIndex}`)
        ? []
        : [
            cellFor(
              0,
              columnIndex,
              [
                new Paragraph({
                  children: [
                    new TextRun({
                      text: column,
                      bold: true,
                      color: theme.headerColor,
                      font: theme.font,
                      size: theme.fontSize * 2
                    })
                  ]
                })
              ],
              theme.headerFill
            )
          ]
    )
  });
  const bodyRows = spec.rows.map((row, bodyIndex) => {
    const rowIndex = bodyIndex + 1;
    const striped = zebra && bodyIndex % 2 === 1;
    return new TableRow({
      children: spec.columns.flatMap((_, columnIndex) => {
        if (merges.covered.has(`${rowIndex}:${columnIndex}`)) return [];
        const cell = row[columnIndex];
        const rich = cell && typeof cell === "object" ? cell : undefined;
        const alignment = alignmentOf(cell);
        const paragraph = new Paragraph({
          ...(alignment ? { alignment } : {}),
          children: [
            new TextRun({
              text: formatOfficeCell(cell),
              font: theme.font,
              size: rich?.fontSize ? rich.fontSize * 2 : theme.fontSize * 2,
              ...(rich?.bold ? { bold: true } : {}),
              ...(rich?.italic ? { italics: true } : {}),
              ...(rich?.fontColor ? { color: rich.fontColor.replace(/^#/, "") } : {})
            })
          ]
        });
        const fill = rich?.fill
          ? rich.fill.replace(/^#/, "")
          : striped
            ? theme.zebraFill
            : undefined;
        return [cellFor(rowIndex, columnIndex, [paragraph], fill)];
      })
    });
  });
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    columnWidths: widths,
    borders,
    rows: [headerRow, ...bodyRows]
  });
}
