/**
 * A Word table whose grid is a placeholder (every `w:gridCol` 100 DXA, no cell widths), as
 * docx-library versions before 9.16 wrote one they were given no widths for, is re-fitted by Word
 * and Pages on open, but QuickLook — the phone's viewer and the Mac's
 * first preview engine — takes the grid literally and stacks every cell into one-letter columns.
 * `tableColumnWidthsDxa` keeps new files from carrying that grid; this gives a file that already
 * does real widths for a reader: same weighting, page content width as the total. Only placeholder
 * grids change, so any other file passes through byte-identical.
 */

import { tableColumnWidthsDxa } from "../document-table-widths.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { OoxmlPackage, unescapeXml } from "./ooxml-package.js";

/** @provenance external — the grid width docx-library versions before 9.16 wrote for a column given no width. */
const PLACEHOLDER_GRID_COLUMN_DXA = 100;

/** @provenance derived — A4 (11906) less the default 1440 margins either side, when a file names no page. */
const FALLBACK_CONTENT_WIDTH_DXA = 9026;

const TABLE_PARTS = /^word\/(document|header\d*|footer\d*)\.xml$/;

/** `bytes` of a .docx with its placeholder table grids filled in; the same bytes when there is none or it does not parse. */
export function docxWithTableWidths(bytes: Buffer): Buffer {
  try {
    const pkg = OoxmlPackage.openBytes(bytes);
    for (const part of pkg.names().filter((name) => TABLE_PARTS.test(name))) {
      const xml = pkg.text(part);
      const filled = xml === null ? null : fillPlaceholderTableGrids(xml);
      if (filled !== null) pkg.setText(part, filled);
    }
    return pkg.changed() ? pkg.toBuffer() : bytes;
  } catch (error) {
    noteSuppressedError("docx-table-grid.docxWithTableWidths", error, "best-effort");
    return bytes;
  }
}

/** The part with every placeholder-grid table given real widths, or null when none needed it. */
export function fillPlaceholderTableGrids(xml: string): string | null {
  const contentWidth = contentWidthDxa(xml);
  let changed = false;
  // Innermost tables only: a table holding another is left as it is.
  const result = xml.replace(/<w:tbl>(?:(?!<w:tbl>)[\s\S])*?<\/w:tbl>/g, (table) => {
    const filled = fillTable(table, contentWidth);
    if (filled === null) return table;
    changed = true;
    return filled;
  });
  return changed ? result : null;
}

function fillTable(table: string, contentWidth: number): string | null {
  const grid = /<w:tblGrid>([\s\S]*?)<\/w:tblGrid>/.exec(table);
  if (!grid) return null;
  const columns = [...grid[1]!.matchAll(/<w:gridCol\b([^>]*)\/>/g)].map((m) =>
    Number(/w:w="(\d+)"/.exec(m[1]!)?.[1] ?? 0)
  );
  if (columns.length === 0 || columns.some((w) => w > PLACEHOLDER_GRID_COLUMN_DXA)) return null;

  const rows = [...table.matchAll(/<w:tr\b[\s\S]*?<\/w:tr>/g)].map((m) => rowCells(m[0]));
  const texts = rows.map((cells) => {
    const line: string[] = Array.from({ length: columns.length }, () => "");
    for (const cell of cells)
      if (cell.span === 1 && cell.at < line.length) line[cell.at] = cell.text;
    return line;
  });
  const widths = tableColumnWidthsDxa(
    { columns: texts[0] ?? [], rows: texts.slice(1) },
    tableWidthDxa(table, contentWidth)
  );

  const gridXml = widths.map((w) => `<w:gridCol w:w="${w}"/>`).join("");
  const withGrid = table.replace(grid[0], `<w:tblGrid>${gridXml}</w:tblGrid>`);
  return withGrid.replace(/<w:tr\b[\s\S]*?<\/w:tr>/g, (row) => {
    let at = gridBefore(row);
    return row.replace(
      /<w:tc(?=[\s>])[^>]*>(?:<w:tcPr>[\s\S]*?<\/w:tcPr>|<w:tcPr\/>)?/g,
      (head) => {
        const span = gridSpan(head);
        const width = widths.slice(at, at + span).reduce((sum, w) => sum + w, 0);
        at += span;
        return withCellWidth(head, width);
      }
    );
  });
}

interface GridCell {
  at: number;
  span: number;
  text: string;
}

function rowCells(row: string): GridCell[] {
  const cells: GridCell[] = [];
  let at = gridBefore(row);
  for (const m of row.matchAll(/<w:tc(?=[\s>])[^>]*>([\s\S]*?)<\/w:tc>/g)) {
    const span = gridSpan(m[1]!);
    const text = [...m[1]!.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)]
      .map((t) => unescapeXml(t[1]!))
      .join("");
    cells.push({ at, span, text });
    at += span;
  }
  return cells;
}

function gridSpan(cellXml: string): number {
  const m = /<w:gridSpan\b[^>]*w:val="(\d+)"/.exec(cellXml);
  return m ? Math.max(1, Number(m[1])) : 1;
}

function gridBefore(row: string): number {
  const m = /<w:gridBefore\b[^>]*w:val="(\d+)"/.exec(row);
  return m ? Number(m[1]) : 0;
}

/** The cell's opening tag and properties with `w:tcW` set; `w:cnfStyle` keeps its place before it. */
function withCellWidth(head: string, width: number): string {
  const tcW = `<w:tcW w:w="${width}" w:type="dxa"/>`;
  const open = /^<w:tc(?=[\s>])[^>]*>/.exec(head)![0];
  const props = head.slice(open.length);
  if (props === "" || props === "<w:tcPr/>") return `${open}<w:tcPr>${tcW}</w:tcPr>`;
  const inner = props.slice("<w:tcPr>".length, -"</w:tcPr>".length).replace(/<w:tcW\b[^>]*\/>/, "");
  const style = /^<w:cnfStyle\b[^>]*\/>/.exec(inner)?.[0] ?? "";
  return `${open}<w:tcPr>${style}${tcW}${inner.slice(style.length)}</w:tcPr>`;
}

/** The table's stated width in DXA, or its share of the page content width. */
function tableWidthDxa(table: string, contentWidth: number): number {
  const m = /<w:tblW\b([^>]*)\/>/.exec(table);
  const attr = (name: string) => new RegExp(`w:${name}="([^"]*)"`).exec(m?.[1] ?? "")?.[1];
  const value = attr("w") ?? "";
  if (attr("type") === "dxa" && Number(value) > 0) return Number(value);
  if (attr("type") === "pct") {
    // Transitional files count fiftieths of a percent; strict ones write "100%".
    const share = value.endsWith("%") ? Number(value.slice(0, -1)) / 100 : Number(value) / 5000;
    if (share > 0 && share <= 1) return Math.round(contentWidth * share);
  }
  return contentWidth;
}

/** Page width less side margins of the part's last section. */
function contentWidthDxa(xml: string): number {
  const page = [...xml.matchAll(/<w:pgSz\b[^>]*w:w="(\d+)"/g)].at(-1)?.[1];
  const margins = [...xml.matchAll(/<w:pgMar\b([^>]*)\/>/g)].at(-1)?.[1] ?? "";
  const side = (name: string) =>
    Number(new RegExp(`w:${name}="(\\d+)"`).exec(margins)?.[1] ?? 1440);
  const width = Number(page ?? 0) - side("left") - side("right");
  return width > 0 ? width : FALLBACK_CONTENT_WIDTH_DXA;
}
