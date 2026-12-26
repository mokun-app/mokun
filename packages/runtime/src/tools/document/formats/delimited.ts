/**
 * CSV / TSV reader — one addressed sheet-like unit (`A14:F14` refs, no sheet
 * name). Reuses the run_analysis delimited plane for encoding (UTF-8/BOM,
 * UTF-16, Windows-1252), Excel `SEP=` directives and delimiter sniffing, and
 * adds decimal-comma detection so `1.234,50` keeps its raw value 1234.5.
 */

import { readFile } from "node:fs/promises";
import path from "node:path";

import {
  decodeDelimitedBytes,
  stripBom,
  takeExcelSepDirective
} from "../../../utils/run-analysis-delimited-text.js";
import {
  sniffDelimitedDelimiter,
  splitDelimitedLinesSteps
} from "../../run-analysis/run-analysis-delimited.js";
import {
  CooperativeSlice,
  runCooperatively,
  StepPacer,
  type CooperativeSteps
} from "../../../utils/cooperative-slice.js";
import { numericCore } from "../../../utils/text-utils.js";
import { columnLetters, formatRange } from "../../../utils/document-ref.js";
import { detectHeaderRowIndex, tableToMarkdownSteps } from "../table-render.js";
import type { DocumentTable, DocumentTableRow, DocumentUnit } from "../types.js";

export const MAX_DELIMITED_CELLS = 1_000_000; // @provenance cap

/**
 * Cells parsed between two pause points; a cell costs about 2 µs, so a step stays near 10 ms.
 * @provenance measured
 */
const CELLS_PER_STEP = 4_096;
/**
 * Row addresses written between two pause points; one costs about 0.2 µs.
 * @provenance measured
 */
const REFS_PER_STEP = 32_768;

/** True when numeric-looking cells use `,` as the decimal separator (DE/EU exports). */
export function detectDecimalComma(rows: string[][]): boolean {
  let comma = 0;
  let dot = 0;
  for (const row of rows.slice(0, 500)) {
    for (const raw of row) {
      const cell = numericCore(raw)?.text ?? "";
      if (/^[+-]?\d{1,3}(\.\d{3})+,\d+$/.test(cell) || /^[+-]?\d+,\d{1,2}$/.test(cell)) comma++;
      else if (/^[+-]?\d{1,3}(,\d{3})+\.\d+$/.test(cell) || /^[+-]?\d+\.\d{1,2}$/.test(cell)) dot++;
    }
  }
  return comma > dot;
}

/** Parse a numeric-looking cell under the detected convention (null = not a number). */
export function parseLocaleNumber(raw: string, decimalComma: boolean): number | null {
  const parsed = numericCore(raw);
  if (!parsed) return null;
  const { text: core, percent } = parsed;
  const normalized = decimalComma
    ? core.replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", ".")
    : core.replace(/,(?=\d{3}(\D|$))/g, "");
  if (!/^[+-]?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(normalized)) return null;
  const value = Number(normalized);
  return Number.isFinite(value) ? (percent ? value / 100 : value) : null;
}

export async function readDelimitedUnits(filePath: string): Promise<DocumentUnit[]> {
  const decoded = decodeDelimitedBytes(await readFile(filePath));
  const ext = path.extname(filePath).slice(1).toLowerCase();
  return readDelimitedText(decoded.text, {
    title: path.basename(filePath),
    encoding: decoded.encoding,
    ...(ext === "tsv" ? { delimiter: "\t" } : {})
  });
}

/** Addressed sheet unit from already-decoded delimited text (CSV/TSV, converted .xls), read in slices. */
export function readDelimitedText(
  text: string,
  options: { title: string; encoding?: string; delimiter?: string }
): Promise<DocumentUnit[]> {
  return runCooperatively(delimitedUnitsFromTextSteps(text, options), new CooperativeSlice());
}

export function* delimitedUnitsFromTextSteps(
  text: string,
  options: { title: string; encoding?: string; delimiter?: string }
): CooperativeSteps<DocumentUnit[]> {
  const decoded = { text, encoding: options.encoding ?? "utf-8" };
  const sep = takeExcelSepDirective(stripBom(decoded.text));
  const rowOffset = sep.text === stripBom(decoded.text) ? 0 : 1;
  const delimiter = options.delimiter ?? sep.forcedDelimiter ?? sniffDelimitedDelimiter(sep.text);
  const lines = yield* splitDelimitedLinesSteps(sep.text, delimiter);
  const pace = new StepPacer(CELLS_PER_STEP);
  let cells = 0;
  let partial = false;
  const decimalComma = detectDecimalComma(lines);
  const rows: DocumentTableRow[] = [];
  let lastCol = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    cells += line.length;
    if (pace.due(cells)) yield;
    if (cells > MAX_DELIMITED_CELLS) {
      partial = true;
      break;
    }
    if (!line.some((cell) => cell.trim())) continue;
    lastCol = Math.max(lastCol, line.length);
    const raw = line.map((cell) => parseLocaleNumber(cell, decimalComma));
    rows.push({
      row: i + 1 + rowOffset,
      ref: "",
      cells: line,
      ...(raw.some((value) => value !== null) ? { raw } : {})
    });
  }
  if (rows.length === 0) return [];
  const columns = Array.from({ length: lastCol }, (_, i) => columnLetters(i + 1));
  const refPace = new StepPacer(REFS_PER_STEP);
  for (const [index, row] of rows.entries()) {
    row.ref = formatRange({ firstRow: row.row, lastRow: row.row, firstCol: 1, lastCol });
    if (refPace.due(index)) yield;
  }
  const headerIndex = detectHeaderRowIndex(rows);
  const range = formatRange({
    firstRow: rows[0]!.row,
    lastRow: rows[rows.length - 1]!.row,
    firstCol: 1,
    lastCol
  });
  const table: DocumentTable = {
    range,
    index: 1,
    columns,
    rows,
    ...(headerIndex !== undefined
      ? { headerRow: rows[headerIndex]!.row, headers: rows[headerIndex]!.cells }
      : {})
  };
  const notes = [
    `[${decoded.encoding} · delimiter ${JSON.stringify(delimiter)}${decimalComma ? " · decimal comma" : ""}]`,
    partial ? "[partial: the cell limit stopped the read — later rows were not read]" : ""
  ].filter(Boolean);
  return [
    {
      kind: "sheet",
      index: 1,
      title: options.title,
      ref: range,
      text: [...notes, yield* tableToMarkdownSteps(table)].join("\n"),
      tables: [table],
      ...(partial ? { partial: true } : {})
    }
  ];
}
