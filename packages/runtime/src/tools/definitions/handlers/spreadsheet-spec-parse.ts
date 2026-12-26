/** The create_spreadsheet spec: sheets, charts and cell parsing, inventory and the row/source notes. */

import { type DocumentTheme, type XlsxSheetSpec, type XlsxSpec } from "../../document-writer.js";
import { OFFICE_LIMITS } from "../office-spec-limits.js";
import {
  capWithDropped,
  type OfficeDroppedItem,
  type OfficeInventoryEntry
} from "../../office-dropped.js";

import {
  coerceArray,
  coerceObject,
  normalizeTable,
  normalizeMergeRanges
} from "../../office-table-normalize.js";
import { formulaTextCells, type FormulaTextCell } from "../../office-formula-text.js";

import { normalizeChartSpec } from "../../chart/chart-spec.js";
import { type RefSourceBinding } from "../../chart/chart-source.js";

import { formatRowSourceCheck } from "../../document/row-source-check.js";

export function parseSheet(
  raw: unknown,
  theme: DocumentTheme | undefined,
  index: number
): {
  sheet: XlsxSheetSpec | null;
  dropped: OfficeDroppedItem[];
} {
  const dropped: OfficeDroppedItem[] = [];
  const sheet = coerceObject(raw);
  if (!sheet) {
    return { sheet: null, dropped: [{ index, kind: "sheet", reason: "not an object" }] };
  }
  if (typeof sheet.fromError === "string") {
    return { sheet: null, dropped: [{ index, kind: "sheet", reason: sheet.fromError }] };
  }
  const sheetTheme = coerceObject(sheet.theme) as DocumentTheme | null;
  const table = normalizeTable(sheet, sheetTheme ?? theme, {
    columns: OFFICE_LIMITS.xlsxColumns,
    rows: OFFICE_LIMITS.xlsxRows
  });
  if (!table) {
    return {
      sheet: null,
      dropped: [
        {
          index,
          kind: "sheet",
          reason: "sheet needs columns[] and rows[] (or from: a file to read them from)"
        }
      ]
    };
  }
  dropped.push(...table.dropped);
  const widths = coerceArray(sheet.widths)
    .filter((width): width is number => typeof width === "number")
    .slice(0, OFFICE_LIMITS.xlsxColumns);
  const freeze = coerceObject(sheet.freezePanes ?? sheet.freeze);
  const merges = normalizeMergeRanges(sheet.mergeCells);
  const charts = coerceArray(
    sheet.charts ?? (sheet.chart !== undefined ? [sheet.chart] : [])
  ).flatMap((entry) => {
    const chart = normalizeChartSpec(entry);
    if (chart.ok) return [chart.spec];
    dropped.push({ index, kind: "chart", reason: chart.error });
    return [];
  });
  return {
    sheet: {
      ...(typeof sheet.name === "string" && sheet.name.trim() ? { name: sheet.name.trim() } : {}),
      columns: table.columns,
      rows: table.rows,
      ...(widths.length > 0 ? { widths } : {}),
      ...(typeof table.zebra === "boolean" ? { zebra: table.zebra } : {}),
      ...(table.theme ? { theme: table.theme } : {}),
      ...(freeze
        ? {
            freezePanes: {
              ...(typeof freeze.row === "number" ? { row: freeze.row } : {}),
              ...(typeof freeze.col === "number" ? { col: freeze.col } : {})
            }
          }
        : {}),
      ...(merges.length > 0 ? { mergeCells: merges } : {}),
      ...(charts.length > 0 ? { charts } : {})
    },
    dropped
  };
}

/** Formula-looking text cells of freshly parsed sheets; `firstSheetNumber` numbers an unnamed sheet as the workbook will. */
export function sheetFormulaText(
  sheets: XlsxSheetSpec[],
  firstSheetNumber: number
): FormulaTextCell[] {
  return sheets.flatMap((sheet, i) =>
    formulaTextCells(sheet.name ?? `Sheet${firstSheetNumber + i}`, sheet.rows, 1)
  );
}

export function parseXlsxSpec(
  args: Record<string, unknown>
): XlsxSpec & { dropped: OfficeDroppedItem[] } {
  const theme = (coerceObject(args.theme) ?? undefined) as DocumentTheme | undefined;
  const items = coerceArray(args.sheets);
  const dropped: OfficeDroppedItem[] = [];
  const parsed: XlsxSheetSpec[] = [];
  items.forEach((entry, index) => {
    const result = parseSheet(entry, theme, index);
    dropped.push(...result.dropped);
    if (result.sheet) parsed.push(result.sheet);
  });
  const capped = capWithDropped(
    parsed,
    OFFICE_LIMITS.xlsxSheets,
    "sheet",
    `sheet cap ${OFFICE_LIMITS.xlsxSheets}`
  );
  const properties = coerceObject(args.properties);
  return {
    ...(theme ? { theme } : {}),
    sheets: capped.kept,
    ...(properties
      ? {
          properties: {
            ...(typeof properties.author === "string" ? { author: properties.author } : {}),
            ...(typeof properties.title === "string" ? { title: properties.title } : {}),
            ...(typeof properties.subject === "string" ? { subject: properties.subject } : {}),
            ...(typeof properties.keywords === "string" ? { keywords: properties.keywords } : {}),
            ...(typeof properties.company === "string" ? { company: properties.company } : {})
          }
        }
      : {}),
    dropped: [...dropped, ...capped.dropped]
  };
}

export function overlayXlsxMeta(
  sidecar: XlsxSpec,
  incoming: XlsxSpec,
  args: Record<string, unknown>
): XlsxSpec {
  return {
    ...sidecar,
    ...(args.theme != null && incoming.theme ? { theme: incoming.theme } : {}),
    ...(args.properties != null && incoming.properties ? { properties: incoming.properties } : {})
  };
}

export function spreadsheetSheetInventory(sheets: XlsxSheetSpec[]): OfficeInventoryEntry[] {
  return sheets.map((sheet, index) => ({
    index,
    type: "sheet",
    ...(sheet.name ? { id: sheet.name } : {}),
    preview: `${sheet.name ? `${sheet.name}: ` : ""}${sheet.columns.slice(0, 4).join(", ")}`
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 80)
  }));
}

export function countRows(sheets: readonly XlsxSheetSpec[]): number {
  return sheets.reduce((sum, sheet) => sum + sheet.rows.length, 0);
}

/** Raw rows of the sheet entries a call sent, before any normalization. */
export function sentRowCount(entries: readonly unknown[]): number {
  return entries.reduce<number>(
    (sum, entry) => sum + coerceArray(coerceObject(entry)?.rows).length,
    0
  );
}

export function sourcesNote(bindings: readonly RefSourceBinding[]): string {
  if (bindings.length === 0) return "";
  const read = bindings
    .map((binding) => `"${binding.target}" ← ${binding.from} (${binding.rows} rows)`)
    .join(", ");
  const ignored = bindings.some((binding) => binding.inlineRowsIgnored)
    ? " Inline rows sent with from were ignored — the file is the data."
    : "";
  const checks = bindings.flatMap((binding) =>
    binding.rowSources ? [` ${formatRowSourceCheck(binding.rowSources)}`] : []
  );
  return `; read ${read}.${ignored}${checks.join("")}`;
}
