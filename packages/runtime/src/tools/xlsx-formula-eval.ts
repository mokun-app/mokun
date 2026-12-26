/**
 * Cached results for simple spreadsheet formulas. ExcelJS writes formulas without a value; Excel recalculates on
 * open, but previews, other readers and Mokun's own extractor then show
 * `=SUM(B2:B13)` instead of the number. The writer asks this evaluator for a
 * result: arithmetic, same-sheet cell refs, ranges and defined names, SUM /
 * AVERAGE / MIN / MAX / COUNT / ROUND / ABS. Anything else, and every Excel
 * error value, returns undefined — the cell stays uncached (and Office QA
 * reports it); a guess is never written.
 */

import { columnIndex } from "../utils/document-ref.js";

/**
 * A cell of the sheet being written (1-based row/col): its number, `null` when
 * it is blank, undefined when it holds no known number.
 */
export type CellLookup = (row: number, col: number) => number | null | undefined;

/** What a defined name stands for on that sheet, as formula text. */
export type NameLookup = (name: string) => string | undefined;

type Token =
  | { t: "num"; v: number }
  | { t: "ref"; row: number; col: number }
  | { t: "op"; v: string }
  | { t: "fn"; v: string };

const CELL = /^\$?([A-Z]{1,3})\$?(\d{1,7})(?![\p{L}\p{N}_.])/iu;
const NAME = /^[\p{L}_\\][\p{L}\p{N}_.]*/u;
/** A name is computed when it holds a number or an absolute reference; a relative one moves with its reader. */
const NAMED_VALUE =
  /^(?:\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|\$[A-Z]{1,3}\$\d{1,7}(?::\$[A-Z]{1,3}\$\d{1,7})?)$/i;

function tokenize(src: string, names?: NameLookup): Token[] | null {
  const tokens: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const rest = src.slice(i);
    const ch = src[i]!;
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    const num = /^\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(rest);
    if (num) {
      tokens.push({ t: "num", v: Number(num[0]) });
      i += num[0].length;
      continue;
    }
    const fn = /^([A-Z]+)\s*\(/i.exec(rest);
    if (fn) {
      tokens.push({ t: "fn", v: fn[1]!.toUpperCase() }, { t: "op", v: "(" });
      i += fn[0].length;
      continue;
    }
    const cell = CELL.exec(rest);
    if (cell) {
      tokens.push({ t: "ref", row: Number(cell[2]), col: columnIndex(cell[1]!.toUpperCase()) });
      i += cell[0].length;
      continue;
    }
    if ("+-*/^(),:".includes(ch)) {
      tokens.push({ t: "op", v: ch });
      i++;
      continue;
    }
    const name = NAME.exec(rest);
    const value = name && names?.(name[0])?.trim();
    const named = value && NAMED_VALUE.test(value) ? tokenize(value) : null;
    if (named) {
      tokens.push(...named);
      i += name![0].length;
      continue;
    }
    return null; // sheet refs (!), strings, comparisons — not supported
  }
  return tokens;
}

/** A result Excel would show as an error (#DIV/0!, #NUM!) is no result. */
function finite(value: number): number | undefined {
  return Number.isFinite(value) ? value : undefined;
}

/**
 * Where a sum is zero in Excel: the terms cancel to the last of the 15 digits it keeps.
 * @provenance external Excel's floating-point compensation
 */
const CANCELLATION = 1e-15;

function add(left: number, right: number): number {
  const sum = left + right;
  return Math.abs(sum) < Math.max(Math.abs(left), Math.abs(right)) * CANCELLATION ? 0 : sum;
}

/** Excel's ROUND: halves move away from zero, judged on the 15 digits Excel keeps. */
function roundHalfAway(value: number, digits: number): number {
  const factor = 10 ** Math.trunc(digits);
  const scaled = Number((Math.abs(value) * factor).toPrecision(15));
  return (Math.sign(value) * Math.round(scaled)) / factor;
}

class Parser {
  private pos = 0;
  constructor(
    private readonly tokens: Token[],
    private readonly lookup: CellLookup
  ) {}

  parse(): number | undefined {
    const value = this.expr();
    return this.pos === this.tokens.length ? value : undefined;
  }

  private peek(): Token | undefined {
    return this.tokens[this.pos];
  }

  private isOp(v: string): boolean {
    const tok = this.peek();
    return tok?.t === "op" && tok.v === v;
  }

  private expr(): number | undefined {
    let left = this.term();
    while (this.isOp("+") || this.isOp("-")) {
      const op = (this.tokens[this.pos++] as { v: string }).v;
      const right = this.term();
      if (left === undefined || right === undefined) return undefined;
      left = finite(add(left, op === "+" ? right : -right));
    }
    return left;
  }

  private term(): number | undefined {
    let left = this.power();
    while (this.isOp("*") || this.isOp("/")) {
      const op = (this.tokens[this.pos++] as { v: string }).v;
      const right = this.power();
      if (left === undefined || right === undefined) return undefined;
      if (op === "/" && right === 0) return undefined; // #DIV/0! stays uncached
      left = finite(op === "*" ? left * right : left / right);
    }
    return left;
  }

  /** Left to right like Excel (`2^3^2` is 64); a sign binds tighter (`-2^2` is 4). */
  private power(): number | undefined {
    let left = this.unary();
    while (this.isOp("^")) {
      this.pos++;
      const right = this.unary();
      if (left === undefined || right === undefined) return undefined;
      left = left === 0 && right === 0 ? undefined : finite(left ** right);
    }
    return left;
  }

  private unary(): number | undefined {
    if (this.isOp("-")) {
      this.pos++;
      const v = this.unary();
      return v === undefined ? undefined : -v;
    }
    if (this.isOp("+")) {
      this.pos++;
      return this.unary();
    }
    return this.primary();
  }

  /**
   * Values of one argument: a range expands, anything else is one value. Where
   * the function reads lists, a bare reference to a blank cell is left out.
   */
  private argValues(lists: boolean): number[] | undefined {
    const tok = this.peek();
    const next = this.tokens[this.pos + 1];
    if (tok?.t === "ref" && next?.t === "op" && next.v === ":") {
      const end = this.tokens[this.pos + 2];
      if (end?.t !== "ref") return undefined;
      this.pos += 3;
      const values: number[] = [];
      for (let r = Math.min(tok.row, end.row); r <= Math.max(tok.row, end.row); r++) {
        for (let c = Math.min(tok.col, end.col); c <= Math.max(tok.col, end.col); c++) {
          const v = this.lookup(r, c);
          if (typeof v === "number") values.push(v); // blank / text cells are skipped, like Excel
        }
      }
      return values;
    }
    const bare = next?.t === "op" && (next.v === "," || next.v === ")");
    if (lists && tok?.t === "ref" && bare && this.lookup(tok.row, tok.col) === null) {
      this.pos++;
      return [];
    }
    const v = this.expr();
    return v === undefined ? undefined : [v];
  }

  private call(name: string): number | undefined {
    const args: number[][] = [];
    if (!this.isOp(")")) {
      for (;;) {
        const values = this.argValues(name !== "ABS" && name !== "ROUND");
        if (values === undefined) return undefined;
        args.push(values);
        if (this.isOp(",")) {
          this.pos++;
          continue;
        }
        break;
      }
    }
    if (!this.isOp(")")) return undefined;
    this.pos++;
    const flat = args.flat();
    switch (name) {
      case "SUM":
        return flat.reduce(add, 0);
      case "AVERAGE":
        return flat.length ? flat.reduce(add, 0) / flat.length : undefined;
      case "MIN":
        return flat.length ? Math.min(...flat) : 0;
      case "MAX":
        return flat.length ? Math.max(...flat) : 0;
      case "COUNT":
        return flat.length;
      case "ABS":
        return args.length === 1 && args[0]!.length === 1 ? Math.abs(args[0]![0]!) : undefined;
      case "ROUND": {
        if (args.length !== 2 || args[0]!.length !== 1 || args[1]!.length !== 1) return undefined;
        return roundHalfAway(args[0]![0]!, args[1]![0]!);
      }
      default:
        return undefined;
    }
  }

  private primary(): number | undefined {
    const tok = this.tokens[this.pos++];
    if (!tok) return undefined;
    if (tok.t === "num") return tok.v;
    if (tok.t === "ref") {
      const value = this.lookup(tok.row, tok.col);
      return value === null ? 0 : value;
    }
    if (tok.t === "fn") {
      if (!this.isOp("(")) return undefined;
      this.pos++;
      return this.call(tok.v);
    }
    if (tok.t === "op" && tok.v === "(") {
      const v = this.expr();
      if (!this.isOp(")")) return undefined;
      this.pos++;
      return v;
    }
    return undefined;
  }
}

/** Result of `formula` (without `=`), or undefined when it is not simple enough to compute. */
export function evaluateSimpleFormula(
  formula: string,
  lookup: CellLookup,
  names?: NameLookup
): number | undefined {
  const tokens = tokenize(formula.replace(/^=/, "").trim(), names);
  if (!tokens || tokens.length === 0) return undefined;
  const value = new Parser(tokens, lookup).parse();
  // Excel keeps 15 significant digits.
  return value !== undefined && Number.isFinite(value) ? Number(value.toPrecision(15)) : undefined;
}

/** A cell or range reference in formula text, with an optional sheet prefix; not a function name (`LOG10(`). */
const REFERENCE =
  /(?:(?:'((?:[^']|'')+)'|([\p{L}\p{N}_.]+))!)?\$?([A-Z]{1,3})\$?(\d{1,7})(?::\$?([A-Z]{1,3})\$?(\d{1,7}))?(?![\p{L}\p{N}_(])/giu;

/**
 * Whether `formula` refers to the cell it is written into (row/col on `sheet`):
 * a circular reference Excel cannot compute. String literals are skipped;
 * a reference to another sheet never counts.
 */
export function formulaReferencesCell(
  formula: string,
  sheet: string,
  row: number,
  col: number
): boolean {
  const code = formula.replace(/"(?:[^"]|"")*"/g, '""');
  for (const m of code.matchAll(REFERENCE)) {
    const prefix = m[1]?.replace(/''/g, "'") ?? m[2];
    if (prefix !== undefined && prefix.toLowerCase() !== sheet.toLowerCase()) continue;
    const c1 = columnIndex(m[3]!.toUpperCase());
    const r1 = Number(m[4]);
    const c2 = m[5] ? columnIndex(m[5].toUpperCase()) : c1;
    const r2 = m[6] ? Number(m[6]) : r1;
    const inRows = row >= Math.min(r1, r2) && row <= Math.max(r1, r2);
    const inCols = col >= Math.min(c1, c2) && col <= Math.max(c1, c2);
    if (inRows && inCols) return true;
  }
  return false;
}
