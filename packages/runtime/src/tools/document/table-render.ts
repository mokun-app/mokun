/**
 * Tabular sidecar → text projections. Sheets render with their addresses
 * (row numbers + column letters) so a model can cite `Kosten!C14` by reading;
 * page/slide/docx tables render as plain grids.
 */

import { runSteps, StepPacer, type CooperativeSteps } from "../../utils/cooperative-slice.js";
import type { DocumentTable, DocumentTableRow } from "./types.js";

/**
 * Cells rendered between two pause points; a cell costs under a microsecond, so a step stays under 10 ms.
 * @provenance design
 */
const MARKDOWN_CELLS_PER_STEP = 8_192;

/** Lines joined block by block as they are rendered, so no single join copies the whole table. */
class MarkdownLines {
  private readonly blocks: string[] = [];
  private pending: string[];

  constructor(first: string[]) {
    this.pending = first;
  }

  push(line: string): void {
    this.pending.push(line);
  }

  flush(): void {
    if (this.pending.length === 0) return;
    this.blocks.push(this.pending.join("\n"));
    this.pending = [];
  }

  text(): string {
    this.flush();
    return this.blocks.join("\n");
  }
}

function escapeMarkdownCell(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/\r?\n/g, "<br>").trim();
}

/**
 * Markdown view. Sheet tables: `| Row | A | B | … |` with source row numbers,
 * hidden rows/columns marked. Other tables: first row is the header.
 */
export function* tableToMarkdownSteps(
  table: DocumentTable,
  rows: DocumentTableRow[] = table.rows
): CooperativeSteps<string> {
  if (rows.length === 0) return "";
  const pace = new StepPacer(MARKDOWN_CELLS_PER_STEP);
  const hiddenRows = new Set(table.hiddenRows ?? []);
  const hiddenColumns = new Set(table.hiddenColumns ?? []);
  const addressed = Boolean(table.sheet !== undefined || table.range);
  if (addressed) {
    const header = [
      "Row",
      ...table.columns.map((col) => (hiddenColumns.has(col) ? `${col} (hidden)` : col))
    ];
    const lines = new MarkdownLines([
      `| ${header.join(" | ")} |`,
      `| ${header.map(() => "---").join(" | ")} |`
    ]);
    let rendered = 0;
    for (const row of rows) {
      const label = hiddenRows.has(row.row) ? `${row.row} (hidden)` : String(row.row);
      const cells = table.columns.map((_, i) => escapeMarkdownCell(row.cells[i] ?? ""));
      lines.push(`| ${label} | ${cells.join(" | ")} |`);
      rendered += header.length;
      if (pace.due(rendered)) {
        lines.flush();
        yield;
      }
    }
    return lines.text();
  }
  const width = Math.max(table.columns.length, ...rows.map((row) => row.cells.length));
  const pad = (cells: string[]) =>
    Array.from({ length: width }, (_, i) => escapeMarkdownCell(cells[i] ?? ""));
  const [first, ...rest] = rows;
  const lines = new MarkdownLines([
    `| ${pad(first!.cells).join(" | ")} |`,
    `| ${Array.from({ length: width }, () => "---").join(" | ")} |`
  ]);
  let rendered = 0;
  for (const row of rest) {
    lines.push(`| ${pad(row.cells).join(" | ")} |`);
    rendered += width;
    if (pace.due(rendered)) {
      lines.flush();
      yield;
    }
  }
  return lines.text();
}

export function tableToMarkdown(
  table: DocumentTable,
  rows: DocumentTableRow[] = table.rows
): string {
  return runSteps(tableToMarkdownSteps(table, rows));
}

/** A header-row cell that reads as a label: text, or a year column ("2025", "FY2025", "Q1 2025"). */
function isLabelCell(cell: string): boolean {
  const value = cell.trim();
  if (/^(?:FY\s?)?(?:19|20)\d{2}$/i.test(value) || /^Q[1-4]\s?(?:19|20)\d{2}$/i.test(value))
    return true;
  return !/^[-+]?[\d.,\s%€$£¥]+$/.test(value);
}

/**
 * First non-empty, mostly-label row among the leading rows (≥2 cells, ≥60 %
 * labels; year columns count as labels) — the header of a sheet whose
 * title/preamble sits above it.
 */
export function detectHeaderRowIndex(rows: DocumentTableRow[], scan = 20): number | undefined {
  for (let i = 0; i < Math.min(rows.length, scan); i++) {
    const cells = rows[i]!.cells.filter((cell) => cell.trim());
    if (cells.length < 2) continue;
    const labels = cells.filter(isLabelCell);
    if (labels.length / cells.length >= 0.6) {
      const next = rows[i + 1];
      if (!next) return i;
      const nextCells = next.cells.filter((cell) => cell.trim());
      if (nextCells.length >= 1) return i;
    }
  }
  return undefined;
}
