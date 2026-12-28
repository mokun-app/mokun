/**
 * Cell-addressed notebook edits (`notebook_edit`): replace / insert / delete /
 * set_type, applied in order on a copy — all-or-nothing.
 *
 * An edited or retyped code cell loses its outputs and execution count (they
 * described the old source); untouched cells keep theirs.
 */

import {
  buildNotebookCell,
  isNotebookCellType,
  newNotebookCellId,
  notebookUsesCellIds,
  parseNotebook,
  serializeNotebook,
  toSourceField,
  validateNotebookCell,
  type Notebook,
  type NotebookCell,
  type NotebookCellType
} from "./notebook-document.js";
import { unknownErrorMessage, noteSuppressedError } from "../../utils/unknown-error.js";

export type NotebookEditMode = "replace" | "insert" | "delete" | "set_type";

export interface NotebookEditOp {
  mode: NotebookEditMode;
  /** Cell id, or a 0-based index (number or digit string). */
  cell?: string | number;
  source?: string;
  cellType?: NotebookCellType;
  /** Insert position relative to `cell` (default after; no cell → end). */
  where?: "before" | "after";
}

export type NotebookEditApplyResult =
  | { ok: true; notebook: Notebook; applied: string[] }
  | { ok: false; error: string; failedEdit: number };

const MODE_ALIASES: Record<string, NotebookEditMode> = {
  replace: "replace",
  edit: "replace",
  update: "replace",
  insert: "insert",
  add: "insert",
  delete: "delete",
  remove: "delete",
  set_type: "set_type",
  change_type: "set_type",
  convert: "set_type"
};

function parseObject(value: unknown): Record<string, unknown> | null {
  if (typeof value === "string") {
    try {
      return parseObject(JSON.parse(value));
    } catch (error) {
      noteSuppressedError("notebook-edit.parseObject", error, "probe");
      return null;
    }
  }
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function readCellRef(row: Record<string, unknown>): string | number | undefined {
  for (const key of ["cell", "cell_id", "cellId", "index", "cell_index"]) {
    const value = row[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return undefined;
}

function readSource(row: Record<string, unknown>): string | undefined {
  for (const key of ["source", "new_source", "content", "text"]) {
    const value = row[key];
    if (typeof value === "string") return value;
    if (Array.isArray(value) && value.every((line) => typeof line === "string")) {
      return value.join("");
    }
  }
  return undefined;
}

function coerceOne(row: Record<string, unknown>): NotebookEditOp | string {
  const rawMode = row.mode ?? row.edit_mode ?? row.op ?? row.action;
  const cellType = row.cell_type ?? row.cellType ?? row.type;
  const source = readSource(row);
  let mode: NotebookEditMode | undefined;
  if (typeof rawMode === "string") {
    mode = MODE_ALIASES[rawMode.trim().toLowerCase()];
    if (!mode) return `unknown mode ${JSON.stringify(rawMode)} (replace, insert, delete, set_type)`;
  } else {
    // No mode: a source edits, a bare type retypes.
    mode = source !== undefined ? "replace" : cellType !== undefined ? "set_type" : undefined;
  }
  if (!mode) return "each edit needs a mode (replace, insert, delete, set_type)";
  if (cellType !== undefined && !isNotebookCellType(cellType)) {
    return `cell_type must be code, markdown, or raw (got ${JSON.stringify(cellType)})`;
  }
  const where = row.where ?? row.position;
  const cell = readCellRef(row);
  return {
    mode,
    ...(cell !== undefined ? { cell } : {}),
    ...(source !== undefined ? { source } : {}),
    ...(cellType !== undefined ? { cellType: cellType } : {}),
    ...(where === "before" || where === "after" ? { where } : {})
  };
}

/** Flat call or `edits[]` (array, single object, or JSON string of either). */
export function coerceNotebookEdits(
  args: Record<string, unknown>
): { ok: true; ops: NotebookEditOp[] } | { ok: false; error: string } {
  let rows: Record<string, unknown>[];
  const rawEdits = args.edits;
  if (rawEdits !== undefined && rawEdits !== null && rawEdits !== "") {
    let list: unknown = rawEdits;
    if (typeof list === "string") {
      try {
        list = JSON.parse(list);
      } catch {
        return { ok: false, error: "edits is not valid JSON" };
      }
    }
    const items = Array.isArray(list) ? list : [list];
    rows = items.map(parseObject).filter((row): row is Record<string, unknown> => row !== null);
    if (rows.length === 0 || rows.length !== items.length) {
      return { ok: false, error: "edits must be a list of edit objects" };
    }
  } else {
    rows = [args];
  }
  const ops: NotebookEditOp[] = [];
  for (const [index, row] of rows.entries()) {
    const op = coerceOne(row);
    if (typeof op === "string") {
      return { ok: false, error: rows.length > 1 ? `edit ${index}: ${op}` : op };
    }
    ops.push(op);
  }
  return { ok: true, ops };
}

function describeCells(notebook: Notebook): string {
  const count = notebook.cells.length;
  if (count === 0) return "the notebook has no cells";
  const ids = notebook.cells
    .map((cell) => cell.id)
    .filter((id): id is string => typeof id === "string")
    .slice(0, 8);
  return (
    `the notebook has ${count} cells (indices 0..${count - 1})` +
    (ids.length ? `; ids: ${ids.join(", ")}${count > ids.length ? ", …" : ""}` : "")
  );
}

function resolveCellIndex(notebook: Notebook, ref: string | number): number | string {
  if (typeof ref === "string") {
    const byId = notebook.cells.findIndex((cell) => cell.id === ref);
    if (byId >= 0) return byId;
  }
  const asIndex =
    typeof ref === "number"
      ? ref
      : /^\[?\d+\]?$/.test(ref)
        ? Number(ref.replace(/[[\]]/g, ""))
        : NaN;
  if (Number.isInteger(asIndex) && asIndex >= 0 && asIndex < notebook.cells.length) return asIndex;
  return `cell ${JSON.stringify(ref)} not found — ${describeCells(notebook)}`;
}

/** Retype a cell in place, keeping only fields valid for the new type. */
function retype(cell: NotebookCell, cellType: NotebookCellType): void {
  if (cell.cell_type === cellType) return;
  cell.cell_type = cellType;
  if (cellType === "code") {
    delete cell.attachments;
    cell.execution_count = null;
    cell.outputs = [];
  } else {
    delete cell.execution_count;
    delete cell.outputs;
  }
}

function clearRunState(cell: NotebookCell): void {
  if (cell.cell_type !== "code") return;
  cell.execution_count = null;
  cell.outputs = [];
}

function label(cell: NotebookCell, index: number): string {
  return typeof cell.id === "string" ? `[${index}] id=${cell.id}` : `[${index}]`;
}

function applyOne(notebook: Notebook, op: NotebookEditOp): string {
  if (op.mode === "insert") {
    if (op.source === undefined) throw new Error("insert needs source");
    let at = notebook.cells.length;
    if (op.cell !== undefined) {
      const anchor = resolveCellIndex(notebook, op.cell);
      if (typeof anchor === "string") throw new Error(anchor);
      at = op.where === "before" ? anchor : anchor + 1;
    }
    const ids = new Set(notebook.cells.map((cell) => cell.id).filter((id): id is string => !!id));
    const cell = buildNotebookCell(
      op.cellType ?? "code",
      op.source,
      notebookUsesCellIds(notebook) ? newNotebookCellId(ids) : undefined
    );
    notebook.cells.splice(at, 0, cell);
    return `inserted ${cell.cell_type} ${label(cell, at)}`;
  }
  if (op.cell === undefined) throw new Error(`${op.mode} needs cell (id or 0-based index)`);
  const index = resolveCellIndex(notebook, op.cell);
  if (typeof index === "string") throw new Error(index);
  const cell = notebook.cells[index]!;
  if (op.mode === "delete") {
    notebook.cells.splice(index, 1);
    return `deleted ${cell.cell_type} ${label(cell, index)}`;
  }
  if (op.mode === "set_type") {
    if (!op.cellType) throw new Error("set_type needs cell_type (code, markdown, raw)");
    const from = cell.cell_type;
    retype(cell, op.cellType);
    if (op.source !== undefined) cell.source = toSourceField(op.source, cell.source);
    return `retyped ${label(cell, index)} ${from} → ${cell.cell_type}`;
  }
  if (op.source === undefined) throw new Error("replace needs source");
  if (op.cellType) retype(cell, op.cellType);
  cell.source = toSourceField(op.source, cell.source);
  clearRunState(cell);
  return `replaced ${cell.cell_type} ${label(cell, index)}`;
}

/** Apply edits in order to a copy; any failure leaves the input untouched. */
export function applyNotebookEdits(
  notebook: Notebook,
  ops: readonly NotebookEditOp[]
): NotebookEditApplyResult {
  const draft = structuredClone(notebook);
  const applied: string[] = [];
  for (const [index, op] of ops.entries()) {
    try {
      applied.push(applyOne(draft, op));
    } catch (error) {
      return {
        ok: false,
        error: unknownErrorMessage(error),
        failedEdit: index
      };
    }
  }
  for (const [index, cell] of draft.cells.entries()) {
    const reason = validateNotebookCell(cell, index);
    if (reason) return { ok: false, error: reason, failedEdit: ops.length - 1 };
  }
  return { ok: true, notebook: draft, applied };
}

/** A notebook file's text after the edits, or why nothing may be written; touches nothing. */
export function editNotebookSource(
  current: string,
  target: string,
  ops: NotebookEditOp[]
): { content: string; value: { applied: string[]; cells: number } } | { error: string } {
  const parsed = parseNotebook(current);
  if (!parsed.ok) return { error: `${target}: ${parsed.error}` };
  const edited = applyNotebookEdits(parsed.notebook, ops);
  if (!edited.ok) {
    return {
      error:
        ops.length > 1
          ? `edit ${edited.failedEdit}: ${edited.error} (nothing was written)`
          : edited.error
    };
  }
  return {
    content: serializeNotebook(edited.notebook, parsed.format),
    value: { applied: edited.applied, cells: edited.notebook.cells.length }
  };
}
