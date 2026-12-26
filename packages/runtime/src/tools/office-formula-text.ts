/** Spreadsheet text cells that look like formulas, and the sentence that says so. */

import { truncate } from "../utils/text-utils.js";
import { formatA1CellRef, type OfficeSheetCell } from "./office-table-normalize.js";

/** A text cell that reads like a formula: the cell address with sheet, and what it holds. */
export interface FormulaTextCell {
  ref: string;
  text: string;
}

/**
 * Formula-looking cells named in one result.
 * @provenance cap
 */
const MAX_FORMULA_TEXT_LISTED = 10;
/**
 * Longest cell text quoted in the result sentence.
 * @provenance cap
 */
const MAX_FORMULA_TEXT_QUOTED = 40;

const FORMULA_FUNCTION_CALL = /^=\s*\p{L}[\p{L}\p{N}._]*\(/u;
const FORMULA_CELL_REFERENCE = /^=\s*(?:[\p{L}\p{N}_.']+!)?\$?[A-Z]{1,3}\$?\d+(?![\p{L}\p{N}])/u;
const FORMULA_PAREN_ARITHMETIC = /^=\s*[-+]?\([^)]*[-+*/^%\d][^)]*\)/u;

/**
 * Plain text that is shaped like a formula: "=" then a function call
 * (any locale's name), a cell reference or parenthesised arithmetic. Pure
 * structure, so "=", "== Teil 1 ==" and "=> Weiter" stay ordinary text.
 */
export function looksLikeFormulaText(text: string): boolean {
  return (
    FORMULA_FUNCTION_CALL.test(text) ||
    FORMULA_CELL_REFERENCE.test(text) ||
    FORMULA_PAREN_ARITHMETIC.test(text)
  );
}

/**
 * Text cells of `rows` that look like formulas. `firstRow` is the 0-based
 * sheet row of `rows[0]`; cells written as {formula} never count.
 */
export function formulaTextCells(
  sheet: string,
  rows: ReadonlyArray<ReadonlyArray<OfficeSheetCell | undefined>>,
  firstRow: number
): FormulaTextCell[] {
  const found: FormulaTextCell[] = [];
  rows.forEach((cells, r) =>
    cells.forEach((cell, c) => {
      const text =
        typeof cell === "string"
          ? cell
          : cell && typeof cell === "object" && cell.formula === undefined
            ? cell.value
            : undefined;
      if (typeof text === "string" && looksLikeFormulaText(text))
        found.push({ ref: `${sheet}!${formatA1CellRef(firstRow + r, c)}`, text });
    })
  );
  return found;
}

/** The structured field and the one model-facing sentence for formula-looking text cells, or null. */
export function formulaTextReport(
  cells: readonly FormulaTextCell[],
  formulaForm: "cell" | "set"
): { refs: string[]; sentence: string } | null {
  if (cells.length === 0) return null;
  const listed = cells.slice(0, MAX_FORMULA_TEXT_LISTED);
  const shown = listed
    .map((cell) => `${cell.ref} ${JSON.stringify(truncate(cell.text, MAX_FORMULA_TEXT_QUOTED))}`)
    .join(", ");
  const more = cells.length > listed.length ? `, +${cells.length - listed.length} more` : "";
  const example = listed[0]!.text.replace(/^=\s*/, "");
  const form =
    formulaForm === "set"
      ? `use a set op with {ref, formula: ${JSON.stringify(example)}}`
      : `write it as {formula: ${JSON.stringify(example)}}`;
  const many = cells.length > 1;
  return {
    refs: listed.map((cell) => cell.ref),
    sentence: `${cells.length} cell${many ? "s hold" : " holds"} text that starts with "=" (${shown}${more}); ${many ? "they stay" : "it stays"} text. To make ${many ? "one" : "it"} a formula, ${form}.`
  };
}
