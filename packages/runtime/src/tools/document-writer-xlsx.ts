/**
 * Spec-driven XLSX renderer. The model emits compact JSON; @excel.js/exceljs writes the file.
 */

import type { OfficeRichCell, OfficeSheetCell } from "./office-table-normalize.js";
import type { XlsxSheetSpec, XlsxSpec } from "./document-writer-types.js";
import { cellText, resolveTheme } from "./document-writer-theme.js";
import type { ChartSpec } from "./chart/chart-spec.js";
import { renderChartSvg } from "./chart/chart-svg.js";
import { evaluateSimpleFormula } from "./xlsx-formula-eval.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

type ExcelJSModule = typeof import("@excel.js/exceljs");

async function loadExcelJS(): Promise<ExcelJSModule> {
  const mod = (await import("@excel.js/exceljs")) as ExcelJSModule & { default?: ExcelJSModule };
  return mod.default ?? mod;
}

function isRichCell(cell: OfficeSheetCell): cell is OfficeRichCell {
  return Boolean(cell) && typeof cell === "object" && !Array.isArray(cell);
}

function cellDisplayValue(cell: OfficeSheetCell):
  | string
  | number
  | boolean
  | { formula: string; result?: number }
  | {
      text: string;
      hyperlink: string;
    } {
  if (isRichCell(cell)) {
    if (cell.formula) return { formula: cell.formula };
    if (cell.link) return { text: cellText(cell.value ?? cell.link), hyperlink: cell.link };
    return cell.value === null || cell.value === undefined ? "" : cell.value;
  }
  return cell === null || cell === undefined ? "" : cell;
}

/**
 * Cached results for the sheet's simple formulas (row 1 = header, data from
 * row 2), memoized and cycle-safe; undefined leaves the cell uncached.
 */
function sheetFormulaResults(
  sheet: XlsxSheetSpec
): (row: number, col: number) => number | undefined {
  const memo = new Map<string, number | undefined>();
  const visiting = new Set<string>();
  const lookup = (row: number, col: number): number | undefined => {
    if (row < 2) return undefined;
    const cell = sheet.rows[row - 2]?.[col - 1];
    if (typeof cell === "number") return cell;
    if (cell === undefined || !isRichCell(cell)) return undefined;
    if (!cell.formula) return typeof cell.value === "number" ? cell.value : undefined;
    const key = `${row}:${col}`;
    if (memo.has(key)) return memo.get(key);
    if (visiting.has(key)) return undefined;
    visiting.add(key);
    const result = evaluateSimpleFormula(cell.formula, lookup);
    visiting.delete(key);
    memo.set(key, result);
    return result;
  };
  return lookup;
}

/** Chart pictures per sheet (Chromium raster of the shared SVG); null entries had no renderer. */
async function renderSheetCharts(
  spec: XlsxSpec
): Promise<Array<Array<{ chart: ChartSpec; png: Buffer | null }>>> {
  if (!spec.sheets.some((sheet) => sheet.charts?.length)) return spec.sheets.map(() => []);
  const { rasterizeSvg } = await import("./browser-verify/render-export.js");
  const out: Array<Array<{ chart: ChartSpec; png: Buffer | null }>> = [];
  for (const sheet of spec.sheets) {
    const pictures: Array<{ chart: ChartSpec; png: Buffer | null }> = [];
    for (const chart of sheet.charts ?? []) {
      pictures.push({
        chart,
        png: await rasterizeSvg(renderChartSvg(chart), chart.width, chart.height, 2)
      });
    }
    out.push(pictures);
  }
  return out;
}

type XlsxWorksheet = ReturnType<InstanceType<ExcelJSModule["Workbook"]>["addWorksheet"]>;
type XlsxCellRef = Parameters<Parameters<ReturnType<XlsxWorksheet["addRow"]>["eachCell"]>[1]>[0];
type XlsxTheme = ReturnType<typeof resolveTheme>;

/** A rich cell's own font, fill, number format and alignment over the sheet theme. */
function styleRichCell(excelCell: XlsxCellRef, source: OfficeRichCell, theme: XlsxTheme): void {
  if (source.bold || source.italic || source.fontSize || source.fontColor) {
    excelCell.font = {
      ...excelCell.font,
      name: theme.font,
      ...(source.bold === true ? { bold: true } : {}),
      ...(source.italic === true ? { italic: true } : {}),
      ...(typeof source.fontSize === "number" ? { size: source.fontSize } : {}),
      ...(source.fontColor
        ? { color: { argb: `FF${source.fontColor.replace(/^#/, "").toUpperCase()}` } }
        : {})
    };
  }
  if (source.fill) {
    excelCell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: `FF${source.fill.replace(/^#/, "").toUpperCase()}` }
    };
  }
  if (source.numFmt) excelCell.numFmt = source.numFmt;
  if (source.wrap) excelCell.alignment = { ...(excelCell.alignment ?? {}), wrapText: true };
  if (source.align) {
    excelCell.alignment = { ...(excelCell.alignment ?? {}), horizontal: source.align };
  }
}

/** The bold, filled header row. */
function writeHeader(sheet: XlsxWorksheet, sheetSpec: XlsxSheetSpec, theme: XlsxTheme): void {
  const headerRow = sheet.addRow(sheetSpec.columns);
  headerRow.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: `FF${theme.headerColor}` }, name: theme.font };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: `FF${theme.headerFill}` }
    };
    cell.border = {
      bottom: { style: "thin", color: { argb: `FF${theme.borderColor}` } }
    };
  });
}

/** The data rows, zebra-striped and styled by their rich cells. */
function writeRows(
  sheet: XlsxWorksheet,
  sheetSpec: XlsxSheetSpec,
  theme: XlsxTheme,
  zebra: boolean
): void {
  const formulaResult = sheetFormulaResults(sheetSpec);
  sheetSpec.rows.forEach((row, rowIndex) => {
    const values = row.map((cell, colIndex) => {
      const value = cellDisplayValue(cell);
      if (typeof value !== "object" || !("formula" in value)) return value;
      const result = formulaResult(rowIndex + 2, colIndex + 1);
      return result === undefined ? value : { formula: value.formula, result };
    });
    const added = sheet.addRow(values);
    added.eachCell({ includeEmpty: true }, (excelCell, colNumber) => {
      const source = row[colNumber - 1];
      excelCell.font = { ...(excelCell.font ?? {}), name: theme.font };
      excelCell.border = {
        bottom: { style: "hair", color: { argb: `FF${theme.borderColor}` } }
      };
      if (zebra && added.number % 2 === 1) {
        excelCell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: `FF${theme.zebraFill}` }
        };
      }
      if (source !== undefined && isRichCell(source)) styleRichCell(excelCell, source, theme);
    });
  });
}

/** Column widths: the explicit one, else fitted to the longest cell. */
function sizeColumns(sheet: XlsxWorksheet, sheetSpec: XlsxSheetSpec): void {
  sheetSpec.columns.forEach((column, index) => {
    const explicit = sheetSpec.widths?.[index];
    if (typeof explicit === "number" && explicit > 0) {
      sheet.getColumn(index + 1).width = Math.min(80, explicit);
      return;
    }
    const longest = Math.max(
      column.length,
      ...sheetSpec.rows.map((row) => {
        const cell = row[index];
        if (cell === undefined) return 0;
        if (isRichCell(cell)) return cellText(cell.value ?? "").length;
        return cellText(cell).length;
      })
    );
    sheet.getColumn(index + 1).width = Math.min(60, Math.max(10, longest + 3));
  });
}

/** Merged ranges; an overlapping merge is ignored. */
function applyMerges(sheet: XlsxWorksheet, sheetSpec: XlsxSheetSpec): void {
  for (const merge of sheetSpec.mergeCells ?? []) {
    const startRow = merge.startRow + 1;
    const startCol = merge.startCol + 1;
    const endRow = merge.endRow + 1;
    const endCol = merge.endCol + 1;
    if (endRow >= startRow && endCol >= startCol) {
      try {
        sheet.mergeCells(startRow, startCol, endRow, endCol);
      } catch (error) {
        // overlapping merges are ignored
        noteSuppressedError("document-writer-xlsx.buildXlsx", error, "probe");
      }
    }
  }
}

export async function buildXlsx(
  spec: XlsxSpec,
  options: {
    warnings?: string[];
    /** Build on this workbook's file: its theme, cell styles and fonts stay; its sheets go. */ template?: Uint8Array;
  } = {}
): Promise<Buffer> {
  const ExcelJS = await loadExcelJS();
  const workbook = new ExcelJS.Workbook();
  if (options.template) {
    await workbook.xlsx.load(Buffer.from(options.template));
    for (const sheet of [...workbook.worksheets]) workbook.removeWorksheet(sheet.id);
    // Names pointing into the removed sheets would dangle.
    // (`model` is computed: assigning it resets the name table.)
    const names = workbook.definedNames;
    if (names) names.model = [];
  }
  const chartPictures = await renderSheetCharts(spec);
  if (spec.properties?.author) workbook.creator = spec.properties.author;
  if (spec.properties?.title) workbook.title = spec.properties.title;
  if (spec.properties?.subject) workbook.subject = spec.properties.subject;
  if (spec.properties?.company) workbook.company = spec.properties.company;
  if (spec.properties?.keywords) workbook.keywords = spec.properties.keywords;

  spec.sheets.forEach((sheetSpec, sheetIndex) => {
    const theme = resolveTheme(spec.theme, sheetSpec.theme);
    const zebra = sheetSpec.zebra ?? true;
    const sheet = workbook.addWorksheet(
      (sheetSpec.name ?? `Sheet${sheetIndex + 1}`).slice(0, 31) || `Sheet${sheetIndex + 1}`
    );

    writeHeader(sheet, sheetSpec, theme);
    writeRows(sheet, sheetSpec, theme, zebra);
    sizeColumns(sheet, sheetSpec);

    const freezeRow = sheetSpec.freezePanes?.row ?? 1;
    const freezeCol = sheetSpec.freezePanes?.col ?? 0;
    sheet.views = [{ state: "frozen", ySplit: freezeRow, xSplit: freezeCol }];

    // Charts sit to the right of the data, stacked; the data stays the source of truth.
    let chartRow = 0;
    for (const { chart, png } of chartPictures[sheetIndex] ?? []) {
      if (!png) {
        options.warnings?.push(
          `chart "${chart.title ?? "untitled"}" was not drawn (no chart renderer available); its data is in the sheet`
        );
        continue;
      }
      const imageId = workbook.addImage({ buffer: png, extension: "png" });
      sheet.addImage(imageId, {
        tl: { col: sheetSpec.columns.length + 1, row: chartRow + 1 },
        ext: { width: chart.width, height: chart.height }
      });
      chartRow += Math.ceil(chart.height / 20) + 2;
    }

    applyMerges(sheet, sheetSpec);
  });

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}
