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

/** What every cell of one table is drawn with. */
interface DocxTableLayout {
  docx: DocxModule;
  theme: ReturnType<typeof resolveTheme>;
  merges: ReturnType<typeof tableMergePlan>;
  widths: ReturnType<typeof tableColumnWidthsDxa>;
}

function cellAlignment(docx: DocxModule, cell: OfficeSheetCell | undefined) {
  const align = cell && typeof cell === "object" ? cell.align : undefined;
  if (align === "center") return docx.AlignmentType.CENTER;
  if (align === "right" || (!align && isNumericCell(cell))) return docx.AlignmentType.RIGHT;
  return undefined;
}

function tableCell(
  layout: DocxTableLayout,
  rowIndex: number,
  columnIndex: number,
  children: import("docx").Paragraph[],
  fill?: string
) {
  const { ShadingType, TableCell, WidthType } = layout.docx;
  const span = layout.merges.span.get(`${rowIndex}:${columnIndex}`);
  return new TableCell({
    width: {
      size: spannedWidthDxa(layout.widths, columnIndex, span?.columnSpan ?? 1),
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
}

function headerRowOf(layout: DocxTableLayout, columns: DocumentTableSpec["columns"]) {
  const { Paragraph, TableRow, TextRun } = layout.docx;
  const { theme, merges } = layout;
  return new TableRow({
    tableHeader: true,
    children: columns.flatMap((column, columnIndex) =>
      merges.covered.has(`0:${columnIndex}`)
        ? []
        : [
            tableCell(
              layout,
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
}

function bodyRowsOf(layout: DocxTableLayout, spec: DocumentTableSpec, zebra: boolean) {
  const { Paragraph, TableRow, TextRun } = layout.docx;
  const { theme, merges } = layout;
  return spec.rows.map((row, bodyIndex) => {
    const rowIndex = bodyIndex + 1;
    const striped = zebra && bodyIndex % 2 === 1;
    return new TableRow({
      children: spec.columns.flatMap((_, columnIndex) => {
        if (merges.covered.has(`${rowIndex}:${columnIndex}`)) return [];
        const cell = row[columnIndex];
        const rich = cell && typeof cell === "object" ? cell : undefined;
        const alignment = cellAlignment(layout.docx, cell);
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
        return [tableCell(layout, rowIndex, columnIndex, [paragraph], fill)];
      })
    });
  });
}

export function docxTable(
  docx: DocxModule,
  spec: DocumentTableSpec,
  docTheme?: import("./document-writer-types.js").DocumentTheme
): import("docx").Table {
  const { BorderStyle, Table, WidthType } = docx;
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
  const layout: DocxTableLayout = { docx, theme, merges, widths };
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    columnWidths: widths,
    borders,
    rows: [headerRowOf(layout, spec.columns), ...bodyRowsOf(layout, spec, zebra)]
  });
}
