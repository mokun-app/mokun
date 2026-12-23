/**
 * Cached formula results after an edit. A workbook stores each formula's last
 * result, and every reader that does not calculate shows it as current. After a
 * cell or structure change all of them are stale: the workbook is flagged to
 * recalculate on open, the stored results are dropped, and only what the simple
 * evaluator can compute from the sheet as it is now is written back. A cell
 * without a result is read as uncalculated, never as an old number.
 */

import { columnIndex, columnLetters } from "../document/ref.js";
import { evaluateSimpleFormula } from "../xlsx-formula-eval.js";
import { unescapeXml, type OoxmlPackage } from "./ooxml-package.js";

const WORKBOOK = "xl/workbook.xml";
const CELL_RE = /<c\b[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g;
/** The `calcPr` element precedes these in the workbook schema. */
const AFTER_CALC_PR =
  /<(?:oleSize|customWorkbookViews|pivotCaches|smartTagPr|smartTagTypes|webPublishing|fileRecoveryPr|webPublishObjects|extLst)\b|<\/workbook>/;
/**
 * Cell reads one recalculation may spend; formulas past it stay uncached.
 * @provenance cap
 */
const MAX_CELL_READS = 5_000_000;

/** A number, or `null` for a cell whose value is not known here. A blank or text cell has no entry. */
type Values = Map<string, number | null>;

interface PendingFormula {
  ref: string;
  text: string;
}

interface SheetFormulas {
  part: string;
  xml: string;
  values: Values;
  pending: PendingFormula[];
}

/** Ask Excel to recalculate everything when it opens the file. */
export function markRecalc(pkg: OoxmlPackage): void {
  const workbook = pkg.text(WORKBOOK);
  if (!workbook || /fullCalcOnLoad="1"/.test(workbook)) return;
  const next = /<calcPr\b/.test(workbook)
    ? workbook.replace(/<calcPr\b/, '<calcPr fullCalcOnLoad="1"')
    : workbook.replace(AFTER_CALC_PR, (tag) => `<calcPr fullCalcOnLoad="1"/>${tag}`);
  pkg.setText(
    WORKBOOK,
    next.replace(/(<calcPr fullCalcOnLoad="1")([^>]*?)\sfullCalcOnLoad="[^"]*"/, "$1$2")
  );
}

/** Cells filled by a multi-cell array formula: their stored values are results too. */
function arraySpills(xml: string): Set<string> {
  const cells = new Set<string>();
  for (const m of xml.matchAll(/<f\b[^>]*\bt="array"[^>]*>/g)) {
    const range = /\bref="([A-Z]+)(\d+):([A-Z]+)(\d+)"/.exec(m[0]);
    if (!range) continue;
    const [, c1, r1, c2, r2] = range;
    for (let row = Number(r1); row <= Number(r2); row++)
      for (let col = columnIndex(c1!); col <= columnIndex(c2!); col++)
        cells.add(`${columnLetters(col)}${row}`);
  }
  return cells;
}

function withoutResult(cell: string): string {
  return cell.replace(/<v\s*\/>|<v>[\s\S]*?<\/v>/, "").replace(/\s+t="(?:str|b|e|n)"/, "");
}

/** Drop every stored result of one sheet and collect what can be computed again. */
function readSheet(part: string, sheetXml: string): SheetFormulas {
  const spills = arraySpills(sheetXml);
  const values: Values = new Map();
  const pending: PendingFormula[] = [];
  const xml = sheetXml.replace(CELL_RE, (cell) => {
    const ref = /^<c\b[^>]*?\br="([A-Z]+\d+)"/.exec(cell)?.[1] ?? "";
    const formula = /<f\b([^>]*?)(?:\/>|>([\s\S]*?)<\/f>)/.exec(cell);
    if (formula || spills.has(ref)) {
      values.set(ref, null);
      if (ref && formula?.[2] && !/\bt="array"/.test(formula[1]!))
        pending.push({ ref, text: unescapeXml(formula[2]) });
      return withoutResult(cell);
    }
    const type = /^<c\b[^>]*?\bt="([^"]+)"/.exec(cell)?.[1] ?? "n";
    const stored = /<v>([^<]*)<\/v>/.exec(cell)?.[1];
    if (type === "e") values.set(ref, null);
    else if (type === "n" && stored) values.set(ref, Number(stored));
    return cell;
  });
  return { part, xml, values, pending };
}

/** One formula against the sheet's current values; undefined when any input is unknown. */
function evaluate(text: string, values: Values, budget: { reads: number }): number | undefined {
  let unknown = false;
  const result = evaluateSimpleFormula(text, (row, col) => {
    budget.reads -= 1;
    const value = values.get(`${columnLetters(col)}${row}`);
    if (value === null || budget.reads < 0) unknown = true;
    return value ?? undefined;
  });
  return unknown ? undefined : result;
}

/** Compute in passes, so a formula that reads a later one gets its turn. */
function recalculate(sheet: SheetFormulas, budget: { reads: number }): Map<string, number> {
  const results = new Map<string, number>();
  let pending = sheet.pending;
  let progressed = true;
  while (progressed && pending.length && budget.reads > 0) {
    const open: PendingFormula[] = [];
    for (const formula of pending) {
      const result = evaluate(formula.text, sheet.values, budget);
      if (result === undefined) open.push(formula);
      else {
        results.set(formula.ref, result);
        sheet.values.set(formula.ref, result);
      }
    }
    progressed = open.length < pending.length;
    pending = open;
  }
  return results;
}

function withResults(xml: string, results: Map<string, number>): string {
  return xml.replace(CELL_RE, (cell) => {
    const ref = /^<c\b[^>]*?\br="([A-Z]+\d+)"/.exec(cell)?.[1];
    const result = ref === undefined ? undefined : results.get(ref);
    return result === undefined ? cell : cell.replace(/<\/f>/, `</f><v>${result}</v>`);
  });
}

/**
 * Bring every stored formula result in line with the edited workbook. Returns
 * the computed results per sheet part; a workbook without formulas is left as it is.
 */
export function refreshFormulaResults(
  pkg: OoxmlPackage,
  sheetParts: readonly string[]
): Map<string, Map<string, number>> {
  const computed = new Map<string, Map<string, number>>();
  const budget = { reads: MAX_CELL_READS };
  for (const part of sheetParts) {
    const original = pkg.text(part);
    if (!original || !/<f\b/.test(original)) continue;
    markRecalc(pkg);
    const sheet = readSheet(part, original);
    const results = recalculate(sheet, budget);
    const next = withResults(sheet.xml, results);
    if (next !== original) pkg.setText(part, next);
    computed.set(part, results);
  }
  return computed;
}
