/**
 * Excel's reference arithmetic for structural edits: where a formula's cell
 * references point after rows or columns are inserted or deleted on one sheet.
 * Pure text in, text out; the workbook walk lives in `xlsx-structure-shift.ts`.
 *
 * Insert: a reference at or after the insert point moves by the count; a range
 * that starts before it and ends at or after it grows. Delete: a reference into
 * the removed band becomes `#REF!`, a range loses the removed cells. `$`
 * markers move like any reference. Structured table references, string
 * literals and function names are left alone.
 */

import { columnIndex, columnLetters } from "../document/ref.js";
import { MAX_COLUMN } from "./xlsx-ops.js";

/** One structural edit: `count` rows or columns inserted at, or deleted from, 1-based `at`. */
export interface StructuralShift {
  axis: "row" | "col";
  at: number;
  count: number;
  kind: "insert" | "delete";
}

interface Endpoint {
  colAbs: string;
  col: number | null;
  rowAbs: string;
  row: number | null;
}

const COL = "\\$?[A-Za-z]{1,3}";
const CELL = `${COL}\\$?\\d+`;
const REF_AT = new RegExp(`(?:${CELL}(?::${CELL})?|${COL}:${COL}|\\$?\\d+:\\$?\\d+)`, "y");
const QUOTED_QUALIFIER = /'(?:[^']|'')+'!/y;
const PLAIN_QUALIFIER = /[A-Za-z_À-￿][\w.À-￿]*!/y;
const NAME_CHAR = /[\w.À-￿]/;

function matchAt(re: RegExp, text: string, index: number): string | null {
  re.lastIndex = index;
  return re.exec(text)?.[0] ?? null;
}

function endpointOf(part: string): Endpoint | null {
  const cell = /^(\$?)([A-Za-z]{1,3})(\$?)(\d+)$/.exec(part);
  if (cell)
    return {
      colAbs: cell[1]!,
      col: columnIndex(cell[2]!.toUpperCase()),
      rowAbs: cell[3]!,
      row: Number(cell[4])
    };
  const col = /^(\$?)([A-Za-z]{1,3})$/.exec(part);
  if (col)
    return { colAbs: col[1]!, col: columnIndex(col[2]!.toUpperCase()), rowAbs: "", row: null };
  const row = /^(\$?)(\d+)$/.exec(part);
  return row ? { colAbs: "", col: null, rowAbs: row[1]!, row: Number(row[2]) } : null;
}

function endpointText(point: Endpoint, original: string): string {
  const letters = point.col === null ? "" : columnLetters(point.col);
  const cased = /[a-z]/.test(original) ? letters.toLowerCase() : letters;
  return `${point.colAbs}${cased}${point.row === null ? "" : `${point.rowAbs}${point.row}`}`;
}

/** The new value of a single row or column number, or null when it was deleted. */
function movePoint(value: number, shift: StructuralShift): number | null {
  if (shift.kind === "insert") return value >= shift.at ? value + shift.count : value;
  if (value < shift.at) return value;
  return value >= shift.at + shift.count ? value - shift.count : null;
}

/** The new `[lo, hi]` of a range along the edited axis, or null when nothing of it is left. */
function moveSpan(lo: number, hi: number, shift: StructuralShift): [number, number] | null {
  if (shift.kind === "insert")
    return [lo >= shift.at ? lo + shift.count : lo, hi >= shift.at ? hi + shift.count : hi];
  const end = shift.at + shift.count;
  const newLo = lo >= end ? lo - shift.count : lo >= shift.at ? shift.at : lo;
  const newHi = hi >= end ? hi - shift.count : hi >= shift.at ? shift.at - 1 : hi;
  return newLo > newHi ? null : [newLo, newHi];
}

function coordinate(point: Endpoint, axis: "row" | "col"): number | null {
  return axis === "row" ? point.row : point.col;
}

function withCoordinate(point: Endpoint, axis: "row" | "col", value: number): Endpoint {
  return axis === "row" ? { ...point, row: value } : { ...point, col: value };
}

/** A reference's new text, or null when the edit deleted what it pointed at. */
function shiftReference(ref: string, shift: StructuralShift): string | null {
  const parts = ref.split(":");
  const points = parts.map(endpointOf);
  if (points.some((p) => p === null)) return ref;
  const [first, second] = points as Endpoint[];
  if (first!.col !== null && first!.col > MAX_COLUMN) return ref;
  const a = coordinate(first!, shift.axis);
  if (a === null) return ref;
  if (!second) {
    const moved = movePoint(a, shift);
    return moved === null ? null : endpointText(withCoordinate(first!, shift.axis, moved), ref);
  }
  const b = coordinate(second, shift.axis);
  if (b === null) return ref;
  const span = moveSpan(Math.min(a, b), Math.max(a, b), shift);
  if (!span) return null;
  const [lo, hi] = a <= b ? span : [span[1], span[0]];
  return `${endpointText(withCoordinate(first!, shift.axis, lo), parts[0]!)}:${endpointText(withCoordinate(second, shift.axis, hi), parts[1]!)}`;
}

function sheetOfQualifier(qualifier: string): string {
  const name = qualifier.slice(0, -1);
  return name.startsWith("'") ? name.slice(1, -1).replace(/''/g, "'") : name;
}

function sameSheet(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

/** Characters the scanner copies verbatim: a string literal or a bracketed structured reference. */
function opaqueSpan(text: string, i: number): number {
  const open = text[i];
  if (open === '"') {
    let j = i + 1;
    while (j < text.length && (text[j] !== '"' || text[j + 1] === '"'))
      j += text[j] === '"' ? 2 : 1;
    return Math.min(j + 1, text.length);
  }
  let depth = 0;
  for (let j = i; j < text.length; j++) {
    if (text[j] === "[") depth += 1;
    else if (text[j] === "]" && --depth === 0) return j + 1;
  }
  return text.length;
}

/** True when `formula` names a sheet range (`Jan:Dez!B2`) or another workbook (`[1]Plan!A1`), which no edit moves. */
export function hasUnshiftedReference(formula: string): boolean {
  return /(?:^|[^\w.'])[\w.]+:[\w.]+!|'[^']*:[^']*'!|\[\d+\]/.test(formula);
}

/**
 * Rewrites the references of `formula` (written on sheet `host`, or on none
 * when it belongs to a defined name) that point into sheet `edited`.
 */
export function shiftFormula(
  formula: string,
  host: string | undefined,
  edited: string,
  shift: StructuralShift
): string {
  let out = "";
  let i = 0;
  while (i < formula.length) {
    const ch = formula[i]!;
    if (ch === '"' || ch === "[") {
      const end = opaqueSpan(formula, i);
      out += formula.slice(i, end);
      i = end;
      continue;
    }
    const prev = formula[i - 1];
    if (
      prev !== undefined &&
      (NAME_CHAR.test(prev) || prev === "$" || prev === "!" || prev === "]")
    ) {
      out += ch;
      i += 1;
      continue;
    }
    const qualifier = matchAt(QUOTED_QUALIFIER, formula, i) ?? matchAt(PLAIN_QUALIFIER, formula, i);
    const refStart = i + (qualifier?.length ?? 0);
    const ref = matchAt(REF_AT, formula, refStart);
    const after = ref ? formula[refStart + ref.length] : undefined;
    const isRef =
      ref !== null &&
      (after === undefined ||
        !(NAME_CHAR.test(after) || after === "(" || after === "[" || after === "!"));
    if (!ref || !isRef) {
      if (qualifier) {
        out += qualifier;
        i = refStart;
      } else {
        out += ch;
        i += 1;
      }
      continue;
    }
    // `Jan:Dez!B2` spans sheets; an edit on one of them does not move it.
    const target =
      qualifier && prev === ":" ? undefined : qualifier ? sheetOfQualifier(qualifier) : host;
    const moved =
      target !== undefined && sameSheet(target, edited) ? shiftReference(ref, shift) : ref;
    out += moved === null ? `${qualifier ?? ""}#REF!` : `${qualifier ?? ""}${moved}`;
    i = refStart + ref.length;
  }
  return out;
}
