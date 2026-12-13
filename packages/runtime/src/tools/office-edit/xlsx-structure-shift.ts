/**
 * Runs a row/column splice on an ExcelJS worksheet and carries along what the
 * library leaves behind: formula text on every sheet (shared formulas are
 * expanded first, their anchor cell moves), merged ranges, the autofilter,
 * conditional formatting, data validation and defined names. Whatever stays untouched is named in the returned note.
 */

import type { ExcelJsWorkbook, ExcelJsWorksheet } from "@excel.js/exceljs";

import { isRecord } from "../../utils/unknown-record.js";
import { hasUnshiftedReference, shiftFormula, type StructuralShift } from "./xlsx-formula-shift.js";

type FormulaValue = Record<string, unknown> & { formula: string };

function formulaValue(value: unknown): FormulaValue | null {
  return isRecord(value) && typeof value.formula === "string" ? (value as FormulaValue) : null;
}

/** Every cell of every sheet that holds a formula, a shared one written out as its own text. */
function forEachFormulaCell(
  workbook: ExcelJsWorkbook,
  visit: (sheet: ExcelJsWorksheet, cell: { value: unknown; formula?: string }) => void
): void {
  for (const sheet of workbook.worksheets)
    sheet.eachRow({ includeEmpty: false }, (row) =>
      row.eachCell({ includeEmpty: false }, (cell) => visit(sheet, cell))
    );
}

function expandSharedFormulas(workbook: ExcelJsWorkbook): void {
  const pending: Array<{ cell: { value: unknown }; value: FormulaValue }> = [];
  forEachFormulaCell(workbook, (_sheet, cell) => {
    const value = cell.value;
    const shared = isRecord(value) && ("sharedFormula" in value || value.shareType === "shared");
    if (shared && typeof cell.formula === "string") {
      const plain: Record<string, unknown> = { ...value, formula: cell.formula };
      for (const key of ["sharedFormula", "ref", "shareType"]) delete plain[key];
      pending.push({ cell, value: plain as FormulaValue });
    }
  });
  for (const { cell, value } of pending) cell.value = value;
}

function shiftFormulas(
  workbook: ExcelJsWorkbook,
  edited: ExcelJsWorksheet,
  shift: StructuralShift
) {
  let changed = 0;
  forEachFormulaCell(workbook, (sheet, cell) => {
    const value = formulaValue(cell.value);
    if (!value) return;
    const formula = shiftFormula(value.formula, sheet.name, edited.name, shift);
    const array = typeof value.ref === "string" && value.shareType === "array";
    const ref = array ? shiftFormula(String(value.ref), sheet.name, edited.name, shift) : value.ref;
    if (formula === value.formula && ref === value.ref) return;
    cell.value = { ...value, formula, ...(array ? { ref } : {}) };
    changed += 1;
  });
  return changed;
}

/** A validation or conditional-format rule with the references in its formulae moved. */
function shiftRule<T extends { formulae?: unknown[] }>(
  rule: T,
  sheet: ExcelJsWorksheet,
  shift: StructuralShift
): T {
  if (!Array.isArray(rule.formulae)) return rule;
  const formulae = rule.formulae.map((f: unknown) =>
    typeof f === "string" ? shiftFormula(f, sheet.name, sheet.name, shift) : f
  );
  return { ...rule, formulae };
}

function shiftValidationsAndFormats(sheet: ExcelJsWorksheet, shift: StructuralShift): void {
  const model = sheet.dataValidations.model;
  const kept = Object.entries(model).flatMap(([address, rule]) => {
    const moved = shiftFormula(address, sheet.name, sheet.name, shift);
    return moved.includes("#REF!") ? [] : [[moved, shiftRule(rule, sheet, shift)] as const];
  });
  for (const key of Object.keys(model)) delete model[key];
  for (const [address, rule] of kept) model[address] = rule;
  sheet.conditionalFormattings = sheet.conditionalFormattings.flatMap((format) => {
    const ref = shiftFormula(format.ref, sheet.name, sheet.name, shift);
    if (ref.includes("#REF!")) return [];
    return [{ ...format, ref, rules: format.rules.map((rule) => shiftRule(rule, sheet, shift)) }];
  });
}

function mergedRanges(sheet: ExcelJsWorksheet): string[] {
  return sheet.model.merges ?? [];
}

function remerge(sheet: ExcelJsWorksheet, ranges: string[], shift: StructuralShift): void {
  for (const range of ranges) {
    const moved = shiftFormula(range, sheet.name, sheet.name, shift);
    const [from, to] = moved.split(":");
    if (!moved.includes("#REF!") && to !== undefined && from !== to) sheet.mergeCells(moved);
  }
}

/** ExcelJS splits a name's range around inserted cells, so the names are rebuilt from their pre-edit ranges. */
function shiftNames(
  workbook: ExcelJsWorkbook,
  before: Array<{ name: string; ranges: string[] }>,
  edited: ExcelJsWorksheet,
  shift: StructuralShift
): void {
  workbook.definedNames.model = before.flatMap(({ name, ranges }) => {
    const moved = ranges
      .map((range) => shiftFormula(range, undefined, edited.name, shift))
      .filter((range) => !range.includes("#REF!"));
    return moved.length ? [{ name, ranges: moved }] : [];
  });
}

/** What this plane does not follow, for the op summary. */
function untouched(workbook: ExcelJsWorkbook, sheet: ExcelJsWorksheet): string[] {
  const out: string[] = [];
  let spanning = 0;
  forEachFormulaCell(workbook, (_sheet, cell) => {
    const value = formulaValue(cell.value);
    if (value && hasUnshiftedReference(value.formula)) spanning += 1;
  });
  if (spanning > 0)
    out.push(`${spanning} formula(s) with multi-sheet or external-workbook references`);
  if (Object.keys(sheet.tables).length > 0) out.push("Excel table ranges");
  if (sheet.autoFilter !== undefined && typeof sheet.autoFilter !== "string")
    out.push("the autofilter range");
  return out;
}

/** Applies `splice` and the follow-up edits; returns the clause for the op summary. */
export function spliceWithReferences(
  workbook: ExcelJsWorkbook,
  sheet: ExcelJsWorksheet,
  shift: StructuralShift,
  splice: () => void
): string {
  expandSharedFormulas(workbook);
  const formulas = shiftFormulas(workbook, sheet, shift);
  const merges = mergedRanges(sheet);
  const names = structuredClone(workbook.definedNames.model);
  for (const range of merges) sheet.unMergeCells(range);
  splice();
  remerge(sheet, merges, shift);
  shiftNames(workbook, names, sheet, shift);
  if (typeof sheet.autoFilter === "string") {
    const filter = shiftFormula(sheet.autoFilter, sheet.name, sheet.name, shift);
    sheet.autoFilter = filter.includes("#REF!") ? undefined : filter;
  }
  shiftValidationsAndFormats(sheet, shift);
  const notes = [formulas ? `${formulas} formula(s) re-pointed` : ""].filter(Boolean);
  const left = untouched(workbook, sheet);
  if (left.length) notes.push(`not adjusted: ${left.join(", ")}`);
  return notes.length ? ` (${notes.join("; ")})` : "";
}
