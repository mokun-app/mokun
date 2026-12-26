/**
 * Cached formula results after an edit. A workbook stores each formula's last
 * result, and every reader that does not calculate shows it as current. The
 * results that depend on an edited cell — directly, through other formulas,
 * across sheets or through defined names — are stale: they are dropped, the
 * workbook is flagged to recalculate on open, and only what the simple
 * evaluator can compute is written back. A cell without a result is read as
 * uncalculated, never as an old number. Every other stored result stays.
 */

import { columnLetters } from "../../utils/document-ref.js";
import { evaluateSimpleFormula, type NameLookup } from "../xlsx-formula-eval.js";
import { unescapeXml, type OoxmlPackage } from "./ooxml-package.js";
import { formulaInputs, type CellRect, type FormulaScope } from "./xlsx-formula-refs.js";
import { referenceBounds, translateFormula } from "./xlsx-formula-shift.js";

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

/** What an edit touched: cells written one by one, and rectangles whose content moved or appeared. */
export interface WorkbookChange {
  cells?: ReadonlyArray<{ sheet: string; ref: string }>;
  regions?: readonly CellRect[];
}

interface Formula {
  sheet: string;
  ref: string;
  /** The cells its results fill: its own, or an array formula's whole range. */
  output: CellRect;
  /** Own formula text, a shared follower's translated; absent for array and table formulas. */
  text?: string;
  /** Null when the references cannot be told. */
  inputs: CellRect[] | null;
  stale: boolean;
}

interface Sheet {
  name: string;
  part: string;
  xml: string;
  formulas: Formula[];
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

/** Stale or edited cells, per sheet and column as sorted row numbers. */
class StaleCells {
  private readonly columns = new Map<string, Map<number, number[]>>();

  constructor(private readonly regions: readonly CellRect[]) {}

  add(rect: CellRect): void {
    const sheet = this.columns.get(rect.sheet) ?? new Map<number, number[]>();
    this.columns.set(rect.sheet, sheet);
    for (let col = rect.c1; col <= rect.c2; col++) {
      const rows = sheet.get(col) ?? [];
      sheet.set(col, rows);
      for (let row = rect.r1; row <= rect.r2; row++) rows.splice(lowerBound(rows, row), 0, row);
    }
  }

  hits(rect: CellRect): boolean {
    const moved = this.regions.some(
      (r) =>
        r.sheet === rect.sheet &&
        r.r1 <= rect.r2 &&
        rect.r1 <= r.r2 &&
        r.c1 <= rect.c2 &&
        rect.c1 <= r.c2
    );
    if (moved) return true;
    for (const [col, rows] of this.columns.get(rect.sheet) ?? []) {
      if (col < rect.c1 || col > rect.c2) continue;
      const row = rows[lowerBound(rows, rect.r1)];
      if (row !== undefined && row <= rect.r2) return true;
    }
    return false;
  }
}

function lowerBound(rows: readonly number[], row: number): number {
  let lo = 0;
  let hi = rows.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (rows[mid]! < row) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function attribute(tag: string, name: string): string | undefined {
  return new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
}

function cellRef(cell: string): string {
  return /^<c\b[^>]*?\br="([A-Z]+\d+)"/.exec(cell)?.[1] ?? "";
}

function formulaTag(cell: string): { tag: string; body: string } | null {
  const m = /<f\b([^>]*?)(?:\/>|>([\s\S]*?)<\/f>)/.exec(cell);
  return m ? { tag: m[1]!, body: unescapeXml(m[2] ?? "") } : null;
}

/** The formulas of one sheet, each with what it reads. */
function readFormulas(name: string, xml: string, scope: FormulaScope): Formula[] {
  const sheet = name.toLowerCase();
  const shared = new Map<string, { text: string; row: number; col: number }>();
  const formulas: Formula[] = [];
  for (const [cell] of xml.matchAll(CELL_RE)) {
    const found = formulaTag(cell);
    const ref = cellRef(cell);
    const at = found && referenceBounds(ref);
    if (!found || !at) continue;
    const type = attribute(found.tag, "t");
    const si = attribute(found.tag, "si");
    let text: string | undefined = found.body || undefined;
    if (type === "shared" && si !== undefined) {
      if (text) shared.set(si, { text, row: at.r1, col: at.c1 });
      const master = shared.get(si);
      if (!text && master)
        text = translateFormula(master.text, at.r1 - master.row, at.c1 - master.col);
    }
    const range = type === "array" ? referenceBounds(attribute(found.tag, "ref") ?? "") : null;
    const single = type !== "array" && type !== "dataTable";
    const inputs = text && type !== "dataTable" ? formulaInputs(text, name, scope) : null;
    const output = { sheet, ...(range ?? at) };
    formulas.push({
      sheet,
      ref,
      output,
      ...(single && text ? { text } : {}),
      inputs,
      stale: false
    });
  }
  return formulas;
}

/** Mark every formula that was written, reads an edited cell or a stale result, or cannot tell. */
function markStale(formulas: readonly Formula[], change: WorkbookChange): void {
  const stale = new StaleCells(change.regions?.map(lowerCased) ?? []);
  const written = new Set<string>();
  for (const { sheet, ref } of change.cells ?? []) {
    const bounds = referenceBounds(ref);
    if (!bounds) continue;
    stale.add({ sheet: sheet.toLowerCase(), ...bounds });
    written.add(`${sheet.toLowerCase()}!${ref}`);
  }
  const mark = (formula: Formula): void => {
    formula.stale = true;
    stale.add(formula.output);
  };
  for (const formula of formulas)
    if (!formula.inputs || written.has(`${formula.sheet}!${formula.ref}`)) mark(formula);
  // Alternate the direction, so chains that run upwards settle as fast as those that run down.
  const order = [...formulas];
  for (let found = true; found; order.reverse()) {
    found = false;
    for (const formula of order) {
      if (formula.stale || !formula.inputs!.some((rect) => stale.hits(rect))) continue;
      mark(formula);
      found = true;
    }
  }
}

function lowerCased(rect: CellRect): CellRect {
  return { ...rect, sheet: rect.sheet.toLowerCase() };
}

/** Remove the stored results of stale formulas, the spilled cells of array formulas included. */
function withoutStaleResults(xml: string, formulas: readonly Formula[]): string {
  const stale = formulas.filter((formula) => formula.stale);
  const cells = new Set(stale.map((formula) => formula.ref));
  for (const { output } of stale) {
    if (output.r1 === output.r2 && output.c1 === output.c2) continue;
    for (let row = output.r1; row <= output.r2; row++)
      for (let col = output.c1; col <= output.c2; col++) cells.add(`${columnLetters(col)}${row}`);
  }
  return xml.replace(CELL_RE, (cell) =>
    cells.has(cellRef(cell))
      ? cell.replace(/<v\s*\/>|<v>[\s\S]*?<\/v>/, "").replace(/\s+t="(?:str|b|e|n)"/, "")
      : cell
  );
}

/**
 * A number, `null` for a cell whose value is not known here, undefined for a
 * cell that holds no number. A blank cell has no entry.
 */
type Values = Map<string, number | null | undefined>;

function sheetValues(sheet: Sheet): Values {
  const values: Values = new Map();
  for (const [cell] of sheet.xml.matchAll(CELL_RE)) {
    const type = /^<c\b[^>]*?\bt="([^"]+)"/.exec(cell)?.[1] ?? "n";
    const stored = /<v>([^<]*)<\/v>/.exec(cell)?.[1];
    if (type === "e" || (!stored && /<f\b/.test(cell))) values.set(cellRef(cell), null);
    else if (type === "n" && stored) values.set(cellRef(cell), Number(stored));
    else if (type !== "n") values.set(cellRef(cell), undefined);
  }
  // A spilled cell of a stale array formula has lost its value without carrying a formula.
  for (const { stale, output } of sheet.formulas) {
    if (!stale) continue;
    for (let row = output.r1; row <= output.r2; row++)
      for (let col = output.c1; col <= output.c2; col++)
        values.set(`${columnLetters(col)}${row}`, null);
  }
  return values;
}

/** One formula against the sheet's current values; undefined when any input is unknown. */
function evaluate(
  text: string,
  values: Values,
  budget: { reads: number },
  names: NameLookup
): number | undefined {
  let unknown = false;
  const result = evaluateSimpleFormula(
    text,
    (row, col) => {
      budget.reads -= 1;
      const ref = `${columnLetters(col)}${row}`;
      const value = values.get(ref);
      if (value === null || budget.reads < 0) unknown = true;
      return values.has(ref) ? (value ?? undefined) : null;
    },
    names
  );
  return unknown ? undefined : result;
}

/** A defined name as the evaluator reads it on `sheet`; one that points elsewhere has no value here. */
function namesOn(sheet: string, scope: FormulaScope): NameLookup {
  return (name) => {
    const body = scope.definedName(name, sheet);
    const qualified = body && /^(?:'((?:[^']|'')+)'|([^'!]+))!(.*)$/.exec(body);
    if (!qualified) return body;
    const target = qualified[1]?.replace(/''/g, "'") ?? qualified[2]!;
    return target.toLowerCase() === sheet.toLowerCase() ? qualified[3] : undefined;
  };
}

/** Compute the stale formulas in passes, so one that reads a later one gets its turn. */
function recalculate(
  sheet: Sheet,
  budget: { reads: number },
  names: NameLookup
): Map<string, number> {
  const results = new Map<string, number>();
  let pending = sheet.formulas.filter((formula) => formula.stale && formula.text);
  if (!pending.length) return results;
  const values = sheetValues(sheet);
  let progressed = true;
  while (progressed && pending.length && budget.reads > 0) {
    const open: Formula[] = [];
    for (const formula of pending) {
      // Past the budget the rest stays uncached: a long range is read to its end before it reports.
      const result = budget.reads > 0 ? evaluate(formula.text!, values, budget, names) : undefined;
      if (result === undefined) open.push(formula);
      else {
        results.set(formula.ref, result);
        values.set(formula.ref, result);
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
    // A shared follower's `<f/>` is self-closing.
    return result === undefined
      ? cell
      : cell.replace(/<f\b[^>]*\/>|<\/f>/, (end) => `${end}<v>${result}</v>`);
  });
}

/** Defined names of the workbook; a sheet-local one wins over the global one. */
function definedNames(
  workbook: string,
  sheets: ReadonlyArray<{ name: string }>
): FormulaScope["definedName"] {
  const names = new Map<string, string>();
  for (const [, tag, body] of workbook.matchAll(
    /<definedName\b([^>]*)>([\s\S]*?)<\/definedName>/g
  )) {
    const local = attribute(tag!, "localSheetId");
    const sheet = local === undefined ? "" : sheets[Number(local)]?.name.toLowerCase();
    names.set(`${sheet}!${attribute(tag!, "name")?.toLowerCase()}`, unescapeXml(body!));
  }
  return (name, sheet) =>
    names.get(`${sheet.toLowerCase()}!${name.toLowerCase()}`) ??
    names.get(`!${name.toLowerCase()}`);
}

/**
 * Bring the stored formula results in line with an edit. Returns the computed
 * results per sheet part.
 */
export function refreshFormulaResults(
  pkg: OoxmlPackage,
  sheets: ReadonlyArray<{ name: string; part: string }>,
  change: WorkbookChange
): Map<string, Map<string, number>> {
  const scope: FormulaScope = {
    sheets: new Set(sheets.map((sheet) => sheet.name.toLowerCase())),
    definedName: definedNames(pkg.text(WORKBOOK) ?? "", sheets)
  };
  const read: Sheet[] = sheets.flatMap(({ name, part }) => {
    const xml = pkg.text(part);
    return xml && /<f\b/.test(xml)
      ? [{ name, part, xml, formulas: readFormulas(name, xml, scope) }]
      : [];
  });
  markStale(
    read.flatMap((sheet) => sheet.formulas),
    change
  );
  const computed = new Map<string, Map<string, number>>();
  const budget = { reads: MAX_CELL_READS };
  for (const sheet of read) {
    if (!sheet.formulas.some((formula) => formula.stale)) continue;
    markRecalc(pkg);
    const original = sheet.xml;
    sheet.xml = withoutStaleResults(original, sheet.formulas);
    const results = recalculate(sheet, budget, namesOn(sheet.name, scope));
    const next = withResults(sheet.xml, results);
    if (next !== original) pkg.setText(sheet.part, next);
    computed.set(sheet.part, results);
  }
  return computed;
}
