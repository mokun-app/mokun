/**
 * Which cells a formula reads. Every formula is either fully accounted for —
 * references and defined names resolved to rectangles — or undetermined:
 * functions that read by computed address or change on their own, external and
 * structured references, and any text the reader does not understand.
 */

import { mapReferences, MAX_COLUMN, MAX_ROW, referenceBounds } from "./xlsx-formula-shift.js";

export interface CellRect {
  /** Sheet name, lower case. */
  sheet: string;
  r1: number;
  c1: number;
  r2: number;
  c2: number;
}

export interface FormulaScope {
  /** Every sheet name, lower case. */
  sheets: ReadonlySet<string>;
  /** The formula text of a defined name as seen from `sheet`. */
  definedName: (name: string, sheet: string) => string | undefined;
}

/** Excel functions whose inputs their arguments do not spell out. */
const UNDETERMINED_FUNCTIONS = new Set(
  "INDIRECT OFFSET CELL INFO NOW TODAY RAND RANDBETWEEN RANDARRAY ROW COLUMN".split(" ")
);
/** These stretch a short result range to the size of the criteria range. */
const STRETCHING_FUNCTIONS = /\b(?:SUMIF|AVERAGEIF)\(/i;
/** A number, or a name with what follows it. */
const WORD = /\d+(?:\.\d*)?(?:E[+-]?\d+)?|([\p{L}_\\][\p{L}\p{N}_.\\?]*)(\s*\()?/giu;
/** Stands in for a reference already read. */
const READ = "\u0001";

/** A relative reference in a defined name moves with the cell that uses the name. */
function isAbsolute(formula: string): boolean {
  let absolute = true;
  mapReferences(formula, ({ ref }) => {
    absolute &&= ref.split(":").every((end) => /^(?:\$[A-Z]+)?(?:\$\d+)?$/i.test(end));
    return ref;
  });
  return absolute;
}

/** Widen every rectangle to the largest height and width among them. */
function stretched(rects: CellRect[]): CellRect[] {
  const height = Math.max(0, ...rects.map((r) => r.r2 - r.r1));
  const width = Math.max(0, ...rects.map((r) => r.c2 - r.c1));
  return rects.map((r) => ({
    ...r,
    r2: Math.min(MAX_ROW, Math.max(r.r2, r.r1 + height)),
    c2: Math.min(MAX_COLUMN, Math.max(r.c2, r.c1 + width))
  }));
}

/** The rectangles `formula` (on sheet `host`) reads, or null when that cannot be told. */
export function formulaInputs(
  formula: string,
  host: string,
  scope: FormulaScope,
  seen: ReadonlySet<string> = new Set()
): CellRect[] | null {
  const rects: CellRect[] = [];
  let unknown = false;
  const rest = mapReferences(formula, ({ ref, sheet, spanning }) => {
    const name = (sheet ?? host).toLowerCase();
    const bounds = referenceBounds(ref);
    if (spanning || !bounds || !scope.sheets.has(name)) unknown = true;
    else rects.push({ sheet: name, ...bounds });
    return READ;
  })
    .replace(/"(?:[^"]|"")*"/g, '""')
    .replace(/(?:'(?:[^']|'')+'|[\p{L}\p{N}_.]+)!\u0001/gu, READ);
  if (unknown || /[[\]!:#']/.test(rest)) return null;
  for (const [, word, call] of rest.matchAll(WORD)) {
    if (!word) continue;
    const upper = word.toUpperCase();
    if (call) {
      if (UNDETERMINED_FUNCTIONS.has(upper)) return null;
      continue;
    }
    if (upper === "TRUE" || upper === "FALSE") continue;
    const target = seen.has(upper) ? undefined : scope.definedName(word, host);
    const named =
      target && isAbsolute(target)
        ? formulaInputs(target, host, scope, new Set([...seen, upper]))
        : null;
    if (!named) return null;
    rects.push(...named);
  }
  return STRETCHING_FUNCTIONS.test(rest) ? stretched(rects) : rects;
}
