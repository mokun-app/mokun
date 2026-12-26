/** `edit_document` Excel ops: cell values and arguments in, surgical `xlsx-ops` or ExcelJS library ops out. */

import { exactScalarFromText } from "../../agent/dialect/tool-arg-json.js";
import type { OpOutcome } from "./docx-ops.js";
import type { Raw } from "./edit-document-types.js";
import { firstPresent, num, parseJson, str, strings, VALUE_KEYS } from "./edit-op-args.js";
import { unwrapRowCells } from "../office-table-normalize.js";
import { type FormulaTextCell } from "../office-formula-text.js";
import type { OoxmlPackage } from "./ooxml-package.js";
import type { XlsxLibraryOp } from "./xlsx-library-ops.js";
import { xlsxAppendRows, xlsxSetCells } from "./xlsx-ops.js";
import type { XlsxCellInput } from "./xlsx-sheet-xml.js";

/**
 * A cell value as a person means it. Models wrap it — `{text: "Apr"}`,
 * `{type: "number", value: 1600}`, `{"$t": "1600"}` — and a wrapper written
 * into the cell as text is a silent corruption. Wrappers are unwrapped, number
 * text becomes a number only when it prints back as the same text ("2100"; the
 * one reading rule of `coerceLooseJsonValue`), so "1,500", "3.10", "007" and
 * long IDs stay what the caller wrote, and any other object is refused with
 * the form that works.
 */
export function cellValue(raw: unknown): { value: XlsxCellInput } | { reason: string } {
  let value = raw;
  for (
    let depth = 0;
    depth < 4 && value !== null && typeof value === "object" && !Array.isArray(value);
    depth += 1
  ) {
    const inner = value as Raw;
    // Named wrappers, else an XML-to-JSON text node (`{"$t": "1600"}`, `#text`, `_text`, `@value`).
    // Other one-key objects (`{color: "red"}`) mean formatting, not a value — refused below.
    const entries = Object.entries(inner);
    const textNode =
      entries.length === 1 && /^[$#_@]/.test(entries[0]![0]) && typeof entries[0]![1] !== "object"
        ? entries[0]![1]
        : undefined;
    const next = inner.value ?? inner.text ?? inner.number ?? inner.v ?? textNode;
    if (next === undefined) {
      return {
        reason: `value must be plain text, a number, or true/false — got ${JSON.stringify(inner).slice(0, 80)}; send e.g. {ref: "B3", value: 1600}`
      };
    }
    value = next;
  }
  if (Array.isArray(value)) return { reason: "value must be one cell's text/number, not a list" };
  if (typeof value === "string") {
    const exact = exactScalarFromText(value);
    if (typeof exact === "number") return { value: exact };
  }
  if (
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean" ||
    value === null ||
    value === undefined
  ) {
    return { value: value ?? null };
  }
  return {
    reason: `value must be plain text, a number, or true/false — got ${(JSON.stringify(value) ?? "").slice(0, 40)}`
  };
}

/** Rows of cell values, or the first refusal (one bad cell fails the op, never lands as "[object Object]"). */
export function cellGrid(v: unknown): { rows: XlsxCellInput[][] } | { reason: string } {
  const value = parseJson(v);
  if (!Array.isArray(value)) return { rows: [] };
  const rows: XlsxCellInput[][] = [];
  for (const raw of value) {
    const row = unwrapRowCells(raw);
    const cells: XlsxCellInput[] = [];
    for (const item of Array.isArray(row) ? row : [row]) {
      const cell = cellValue(item);
      if ("reason" in cell) return cell;
      cells.push(cell.value);
    }
    rows.push(cells);
  }
  return { rows };
}

function refParts(ref: string, sheet?: string): { sheet?: string; ref: string } {
  const bang = ref.lastIndexOf("!");
  if (bang > 0)
    return {
      sheet: ref.slice(0, bang).replace(/^'|'$/g, "").replace(/''/g, "'"),
      ref: ref.slice(bang + 1)
    };
  return { ...(sheet ? { sheet } : {}), ref };
}

export function applyXlsxSurgicalOp(pkg: OoxmlPackage, name: string, op: Raw): OpOutcome {
  if (name === "append_rows") {
    const grid = cellGrid(op.rows);
    return "reason" in grid
      ? { ok: false, reason: grid.reason }
      : xlsxAppendRows(pkg, str(op.sheet) || undefined, grid.rows);
  }
  // set: one cell ({ref, value|formula}) or many ({cells: [...]}).
  const list = Array.isArray(parseJson(op.cells))
    ? (parseJson(op.cells) as unknown[]).map(parseJson)
    : [op];
  const bySheet = new Map<
    string | undefined,
    Array<{ ref: string; value?: XlsxCellInput; formula?: string }>
  >();
  for (const entry of list) {
    if (!entry || typeof entry !== "object") continue;
    const cell = entry as Raw;
    const target = refParts(
      str(cell.ref ?? cell.cell ?? cell.cell_ref ?? cell.address),
      str(cell.sheet ?? op.sheet) || undefined
    );
    const formula = str(cell.formula);
    const value = firstPresent(cell, VALUE_KEYS);
    if (formula && value.found)
      return { ok: false, reason: `${target.ref || "cell"}: pass value OR formula, not both` };
    // An explicit value: null / "" clears a cell; a cell without any value key is a mistake, not a clear.
    if (!formula && !value.found && !("value" in cell)) {
      return {
        ok: false,
        reason: `set needs value or formula for ${target.ref || "the cell"} (to clear it on purpose pass value: "")`
      };
    }
    const input = formula ? null : cellValue(value.found ? value.value : null);
    if (input && "reason" in input)
      return { ok: false, reason: `${target.ref || "cell"}: ${input.reason}` };
    const edit = input ? { ref: target.ref, value: input.value } : { ref: target.ref, formula };
    bySheet.set(target.sheet, [...(bySheet.get(target.sheet) ?? []), edit]);
  }
  if (bySheet.size === 0)
    return { ok: false, reason: "set needs {ref, value} or {ref, formula} (or cells: [...])" };
  const lines: string[] = [];
  const formulaText: FormulaTextCell[] = [];
  for (const [sheet, edits] of bySheet) {
    const outcome = xlsxSetCells(pkg, sheet, edits);
    if (!outcome.ok) return outcome;
    lines.push(outcome.summary);
    formulaText.push(...(outcome.formulaText ?? []));
  }
  return { ok: true, summary: lines.join("; "), formulaText };
}

export function libraryOp(name: string, op: Raw): XlsxLibraryOp | { reason: string } {
  const sheet = str(op.sheet) || undefined;
  const at = (v: unknown) =>
    typeof v === "string" && /^[A-Z]+$/i.test(v) ? v.toUpperCase() : num(v, 1);
  switch (name) {
    case "insert_rows": {
      const grid = cellGrid(op.rows);
      if ("reason" in grid) return grid;
      return {
        op: name,
        ...(sheet ? { sheet } : {}),
        at: num(op.at ?? op.row, 1),
        count: num(op.count, 1),
        rows: grid.rows
      };
    }
    case "delete_rows":
      return {
        op: name,
        ...(sheet ? { sheet } : {}),
        at: num(op.at ?? op.row, 1),
        count: num(op.count, 1)
      };
    case "insert_cols":
    case "delete_cols":
      return {
        op: name,
        ...(sheet ? { sheet } : {}),
        at: at(op.at ?? op.col ?? op.column),
        count: num(op.count, 1)
      };
    case "add_sheet": {
      const grid = cellGrid(op.rows);
      if ("reason" in grid) return grid;
      return {
        op: name,
        name: str(op.name ?? op.title),
        columns: strings(op.columns),
        rows: grid.rows
      };
    }
    case "rename_sheet":
      return { op: name, sheet: str(op.sheet ?? op.from), name: str(op.name ?? op.to) };
    case "copy_style":
      return { op: name, ...(sheet ? { sheet } : {}), from: str(op.from), to: str(op.to) };
    default:
      return {
        op: "number_format",
        ...(sheet ? { sheet } : {}),
        range: str(op.range ?? op.ref),
        numFmt: str(op.numFmt ?? op.format)
      };
  }
}
