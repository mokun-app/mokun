/**
 * Jupyter notebook (nbformat 4) document model — parse, validate, serialize,
 * and the cell-addressed read view.
 *
 * Fidelity rule: everything the edit did not touch round-trips byte-identical.
 * Parsed key order is kept (JSON.parse preserves insertion order), the original
 * indent and trailing newline are re-applied, and a cell's `source` keeps its
 * on-disk shape (Jupyter's line list or a plain string).
 */

import { asScalarString } from "../../utils/unknown-record.js";
import { randomBytes } from "node:crypto";
import { scaleToolBudget } from "../../utils/tool-call-context.js";
import { truncate } from "../../utils/text-utils.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";

export type NotebookCellType = "code" | "markdown" | "raw";

export const NOTEBOOK_CELL_TYPES: readonly NotebookCellType[] = ["code", "markdown", "raw"];

export interface NotebookCell {
  cell_type: NotebookCellType;
  id?: string;
  metadata?: Record<string, unknown>;
  source: string | string[];
  outputs?: unknown[];
  execution_count?: number | null;
  [key: string]: unknown;
}

export interface Notebook {
  nbformat: number;
  nbformat_minor: number;
  metadata: Record<string, unknown>;
  cells: NotebookCell[];
  [key: string]: unknown;
}

export interface NotebookTextFormat {
  indent: number | string;
  trailingNewline: boolean;
}

export type NotebookParseResult =
  { ok: true; notebook: Notebook; format: NotebookTextFormat } | { ok: false; error: string };

export function isNotebookPath(filePath: string): boolean {
  return /\.ipynb$/i.test(filePath);
}

export function isNotebookCellType(value: unknown): value is NotebookCellType {
  return typeof value === "string" && (NOTEBOOK_CELL_TYPES as readonly string[]).includes(value);
}

function detectIndent(text: string): number | string {
  const match = /^[{[]\r?\n([ \t]+)\S/.exec(text);
  if (!match) return 1;
  const unit = match[1]!;
  return /^ +$/.test(unit) ? unit.length : unit;
}

/** Structural check of one cell; returns a reason or null. */
export function validateNotebookCell(cell: unknown, index: number): string | null {
  if (!cell || typeof cell !== "object" || Array.isArray(cell)) {
    return `cell ${index} is not an object`;
  }
  const row = cell as Record<string, unknown>;
  if (!isNotebookCellType(row.cell_type)) {
    return `cell ${index} has unknown cell_type ${JSON.stringify(row.cell_type)}`;
  }
  const source = row.source;
  const sourceOk =
    typeof source === "string" ||
    (Array.isArray(source) && source.every((line) => typeof line === "string"));
  if (!sourceOk) return `cell ${index} has no string/line-list source`;
  if (row.cell_type === "code" && row.outputs !== undefined && !Array.isArray(row.outputs)) {
    return `cell ${index} outputs is not a list`;
  }
  return null;
}

/** Parse and validate an nbformat 4 notebook. */
export function parseNotebook(text: string): NotebookParseResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch (error) {
    return {
      ok: false,
      error: `not valid notebook JSON (${unknownErrorMessage(error, "parse failed")})`
    };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, error: "notebook root is not a JSON object" };
  }
  const root = parsed as Record<string, unknown>;
  if (root.nbformat !== 4) {
    return {
      ok: false,
      error: `only nbformat 4 notebooks are supported (found nbformat ${JSON.stringify(root.nbformat)})`
    };
  }
  if (!Array.isArray(root.cells)) return { ok: false, error: "notebook has no cells list" };
  for (let index = 0; index < root.cells.length; index++) {
    const reason = validateNotebookCell(root.cells[index], index);
    if (reason) return { ok: false, error: reason };
  }
  if (typeof root.nbformat_minor !== "number") root.nbformat_minor = 0;
  if (!root.metadata || typeof root.metadata !== "object") root.metadata = {};
  return {
    ok: true,
    notebook: root as Notebook,
    format: { indent: detectIndent(text), trailingNewline: /\n$/.test(text) }
  };
}

export function serializeNotebook(notebook: Notebook, format: NotebookTextFormat): string {
  const body = JSON.stringify(notebook, null, format.indent);
  return format.trailingNewline ? `${body}\n` : body;
}

export function cellSourceText(cell: Pick<NotebookCell, "source">): string {
  return Array.isArray(cell.source) ? cell.source.join("") : cell.source;
}

/** Jupyter's on-disk line list: every line keeps its `\n` except the last. */
export function splitSourceLines(text: string): string[] {
  if (text === "") return [];
  const lines = text.split("\n");
  const out = lines.slice(0, -1).map((line) => `${line}\n`);
  const last = lines[lines.length - 1]!;
  if (last !== "") out.push(last);
  return out;
}

/** New source in the shape the cell already used (line list by default). */
export function toSourceField(text: string, previous?: string | string[]): string | string[] {
  return typeof previous === "string" ? text : splitSourceLines(text);
}

/** nbformat ≥ 4.5 requires a unique `id` on every cell. */
export function notebookUsesCellIds(notebook: Notebook): boolean {
  return notebook.nbformat_minor >= 5 || notebook.cells.some((cell) => typeof cell.id === "string");
}

export function newNotebookCellId(existing: ReadonlySet<string>): string {
  for (;;) {
    const id = randomBytes(4).toString("hex");
    if (!existing.has(id)) return id;
  }
}

/** A fresh cell, keys in nbformat's sorted on-disk order. */
export function buildNotebookCell(
  cellType: NotebookCellType,
  text: string,
  id: string | undefined
): NotebookCell {
  if (cellType === "code") {
    return {
      cell_type: "code",
      execution_count: null,
      ...(id ? { id } : {}),
      metadata: {},
      outputs: [],
      source: splitSourceLines(text)
    };
  }
  return {
    cell_type: cellType,
    ...(id ? { id } : {}),
    metadata: {},
    source: splitSourceLines(text)
  };
}

// ── Read view ───────────────────────────────────────────────────────────────

const OUTPUT_TEXT_CHARS = 300;
const CELL_OUTPUT_CHARS = 800;
/** Size of the model-facing notebook view at the default window; scaled to the live one. */
export const NOTEBOOK_VIEW_MAX_CHARS = 60_000; // @provenance derived scaleToolBudget scales it to the live window

function clip(text: string, max: number): string {
  return truncate(text.trimEnd(), max, "…");
}

export function joinText(value: unknown): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.filter((part) => typeof part === "string").join("");
  return "";
}

function describeOutput(output: unknown): string {
  if (!output || typeof output !== "object") return "output";
  const row = output as Record<string, unknown>;
  const type = typeof row.output_type === "string" ? row.output_type : "output";
  if (type === "stream") {
    const name = typeof row.name === "string" ? row.name : "stream";
    return `${name}: ${clip(joinText(row.text), OUTPUT_TEXT_CHARS)}`;
  }
  if (type === "error") {
    return `error ${asScalarString(row.ename)}: ${clip(asScalarString(row.evalue), OUTPUT_TEXT_CHARS)}`;
  }
  const data =
    row.data && typeof row.data === "object" ? (row.data as Record<string, unknown>) : {};
  const plain = joinText(data["text/plain"]);
  const kinds = Object.keys(data).filter((mime) => mime !== "text/plain");
  const label = type === "execute_result" ? "result" : "display";
  const parts = [
    plain ? clip(plain, OUTPUT_TEXT_CHARS) : "",
    kinds.length ? `[${kinds.join(", ")}]` : ""
  ];
  return `${label}: ${parts.filter(Boolean).join(" ")}`.trim();
}

function renderCell(cell: NotebookCell, index: number): string {
  const head = [`[${index}]`];
  if (typeof cell.id === "string") head.push(`id=${cell.id}`);
  head.push(cell.cell_type);
  if (cell.cell_type === "code" && typeof cell.execution_count === "number") {
    head.push(`exec ${cell.execution_count}`);
  }
  const lines = [`--- ${head.join(" · ")} ---`, cellSourceText(cell)];
  const outputs = Array.isArray(cell.outputs) ? cell.outputs : [];
  if (outputs.length > 0) {
    const summary = outputs.map((output) => `  > ${describeOutput(output)}`).join("\n");
    lines.push(clip(summary, CELL_OUTPUT_CHARS));
  }
  return lines.join("\n");
}

function kernelLabel(notebook: Notebook): string | null {
  const spec = notebook.metadata.kernelspec as Record<string, unknown> | undefined;
  const language = (notebook.metadata.language_info as Record<string, unknown> | undefined)?.name;
  const name = spec && typeof spec.display_name === "string" ? spec.display_name : null;
  if (!name && typeof language !== "string") return null;
  return [name, typeof language === "string" ? `(${language})` : null].filter(Boolean).join(" ");
}

/** Cell-addressed text view of a notebook for workspace reads. */
export function renderNotebookView(
  notebook: Notebook,
  logicalPath: string,
  maxChars = scaleToolBudget(NOTEBOOK_VIEW_MAX_CHARS)
): string {
  const kernel = kernelLabel(notebook);
  const header = [
    `[notebook] ${logicalPath} — nbformat ${notebook.nbformat}.${notebook.nbformat_minor}` +
      `${kernel ? ` · kernel ${kernel}` : ""} · ${notebook.cells.length} cells`,
    "Cells are addressed by id or [index] (0-based); outputs are summarized. " +
      "For the raw JSON, read again with offset/limit."
  ].join("\n");
  const blocks: string[] = [header];
  let used = header.length;
  for (let index = 0; index < notebook.cells.length; index++) {
    const block = renderCell(notebook.cells[index]!, index);
    if (used + block.length > maxChars) {
      blocks.push(
        `[truncated: ${notebook.cells.length - index} more cells from [${index}] — read the raw JSON with offset/limit]`
      );
      break;
    }
    blocks.push(block);
    used += block.length + 2;
  }
  return blocks.join("\n\n");
}

/** Rendered view of a notebook file, or null when it is not a valid nbformat 4 notebook. */
export function notebookViewFromText(text: string, logicalPath: string): string | null {
  const parsed = parseNotebook(text);
  return parsed.ok ? renderNotebookView(parsed.notebook, logicalPath) : null;
}
