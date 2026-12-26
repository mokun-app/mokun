/**
 * Resolve `from` refs in raw tool arguments: `{chart: {type: "bar", from: "Lizenzen.xlsx#Kosten!A3:C5"}}` loads
 * that table through the document plane (read grants, fail closed) and fills
 * categories / series / source before the spec normalizers run; a workbook
 * sheet `{name, from}` takes its columns and rows from the file. A ref that
 * cannot be bound leaves `fromError`, which the normalizer reports verbatim.
 * Data crosses tool boundaries by reference: the model names the file once,
 * every deliverable reads the same bytes instead of a re-typed copy.
 */

import { asScalarString } from "../../utils/unknown-record.js";
import { extractDocumentArtifact } from "../document/extract-artifact.js";
import { formatRefAnchor } from "../../utils/document-ref.js";
import { splitAnalysisRef } from "../definitions/handlers/analysis-inputs.js";
import {
  resolveGrantedReadPath,
  type GrantPathContext
} from "../definitions/handlers/sandbox-roots.js";
import { tablesFromArtifact, type AnalysisTable } from "../run-analysis/run-analysis-tables.js";
import { checkRowSources, type RowSourceCheck } from "../document/row-source-check.js";
import { chartDataFromTable } from "./chart-spec.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";

const MAX_DEPTH = 6; // @provenance cap

function parseJson(value: unknown): unknown {
  if (typeof value !== "string") return value;
  const trimmed = value.trim();
  if (!(trimmed.startsWith("{") || trimmed.startsWith("["))) return value;
  try {
    return JSON.parse(trimmed) as unknown;
  } catch {
    return value;
  }
}

export type SpecRefTable =
  | { ok: true; table: AnalysisTable; file: string; source: string; sourceHash?: string }
  | { ok: false; error: string };

/**
 * Load the first table a `file#anchor` ref names through the document plane
 * (read grants, fail closed) — the one ref loader for spec renderers
 * (charts here).
 */
export async function loadSpecRefTable(
  from: string,
  ctx: GrantPathContext,
  field = "from"
): Promise<SpecRefTable> {
  const { file, anchor } = splitAnalysisRef(from, ctx);
  let abs: string;
  try {
    abs = resolveGrantedReadPath(file, ctx);
  } catch {
    return {
      ok: false,
      error: `${field} ${from} is outside the chat workspace and the granted folders.`
    };
  }
  let artifact: Awaited<ReturnType<typeof extractDocumentArtifact>>;
  try {
    artifact = await extractDocumentArtifact(abs);
  } catch (error) {
    // A missing or unreadable file is a reportable spec problem, never a crash.
    return { ok: false, error: `${field} ${from}: ${unknownErrorMessage(error)}` };
  }
  const table = tablesFromArtifact(artifact, file, anchor ? { anchor } : {})[0];
  if (!table) {
    return {
      ok: false,
      error: `${field} ${from}: no table found there (${artifact.error ?? "the ref has no tabular data"}).`
    };
  }
  return {
    ok: true,
    table,
    file,
    source: anchor ? `${file} · ${formatRefAnchor(anchor)}` : file,
    ...(artifact.source.sourceHash ? { sourceHash: artifact.source.sourceHash } : {})
  };
}

/** Columns the spec names (by header, any case) in its order — all columns when it names none that exist. */
export function selectTableColumns(
  table: AnalysisTable,
  wanted: unknown
): { columns: string[]; rows: AnalysisTable["rows"] } {
  const byName = (name: unknown) =>
    table.columns.findIndex(
      (column) => column.trim().toLowerCase() === asScalarString(name).trim().toLowerCase()
    );
  const picked = Array.isArray(wanted) ? wanted.map(byName).filter((index) => index >= 0) : [];
  const indexes = picked.length > 0 ? picked : table.columns.map((_, index) => index);
  return {
    columns: indexes.map((index) => table.columns[index]!),
    rows: table.rows.map((row) => indexes.map((index) => row[index] ?? null))
  };
}

/**
 * One spec target (sheet, table section, KPI) bound to a file — reported in the
 * tool result so two deliverables can be traced to the same bytes (same hash).
 */
export interface RefSourceBinding {
  target: string;
  from: string;
  rows: number;
  sourceHash?: string;
  /** The call also sent inline rows; the file's rows were used. */
  inlineRowsIgnored?: boolean;
  /** Rows that cite a source file, checked against it (once per file per call). */
  rowSources?: RowSourceCheck;
}

/**
 * The row-source check for a bound table, once per data file in one call —
 * a chart set binding the same file three times reports it once.
 */
export async function rowSourcesOnce(
  loaded: Extract<SpecRefTable, { ok: true }>,
  ctx: GrantPathContext,
  seen: Set<string>
): Promise<RowSourceCheck | undefined> {
  if (seen.has(loaded.file)) return undefined;
  seen.add(loaded.file);
  return (await checkRowSources(loaded.table, ctx)) ?? undefined;
}

async function bindSheet(
  sheet: Record<string, unknown>,
  ctx: GrantPathContext,
  seen: Set<string>
): Promise<RefSourceBinding | null> {
  const from = typeof sheet.from === "string" ? sheet.from.trim() : "";
  if (!from) return null;
  delete sheet.from;
  const loaded = await loadSpecRefTable(from, ctx, "sheet.from");
  if (!loaded.ok) {
    sheet.fromError = loaded.error;
    return null;
  }
  const inlineRowsIgnored = Array.isArray(sheet.rows) && sheet.rows.length > 0;
  const selected = selectTableColumns(loaded.table, sheet.columns);
  sheet.columns = selected.columns;
  sheet.rows = selected.rows;
  const name =
    typeof sheet.name === "string" && sheet.name.trim() ? sheet.name.trim() : loaded.table.name;
  const rowSources = await rowSourcesOnce(loaded, ctx, seen);
  return {
    target: name,
    from,
    rows: selected.rows.length,
    ...(loaded.sourceHash ? { sourceHash: loaded.sourceHash } : {}),
    ...(inlineRowsIgnored ? { inlineRowsIgnored } : {}),
    ...(rowSources ? { rowSources } : {})
  };
}

/** Resolve `from` on every workbook sheet in `sheets[]` and `patch[].sheet` (in place). */
export async function resolveSheetSources(
  args: Record<string, unknown>,
  ctx: GrantPathContext
): Promise<RefSourceBinding[]> {
  const bindings: RefSourceBinding[] = [];
  const seen = new Set<string>();
  const visit = async (entry: unknown, assign: (value: unknown) => void) => {
    const sheet = parseJson(entry);
    if (!sheet || typeof sheet !== "object" || Array.isArray(sheet)) return;
    const binding = await bindSheet(sheet as Record<string, unknown>, ctx, seen);
    if (binding) bindings.push(binding);
    assign(sheet);
  };
  const sheets = parseJson(args.sheets);
  if (Array.isArray(sheets)) {
    for (let i = 0; i < sheets.length; i++) await visit(sheets[i], (value) => (sheets[i] = value));
    args.sheets = sheets;
  }
  for (const key of ["patch", "patches"] as const) {
    const patches = parseJson(args[key]);
    if (!Array.isArray(patches)) continue;
    for (let i = 0; i < patches.length; i++) {
      const record = parseJson(patches[i]);
      if (!record || typeof record !== "object" || Array.isArray(record)) continue;
      const holder = record as Record<string, unknown>;
      if (holder.sheet !== undefined) await visit(holder.sheet, (value) => (holder.sheet = value));
      patches[i] = holder;
    }
    args[key] = patches;
  }
  return bindings;
}

/**
 * Categories and EVERY numeric column (or the ones `chart.columns` names) of a
 * loaded table as the chart's series, plus the source caption. Leaves
 * `fromError` instead when the table has nothing to chart.
 */
export function fillChartFromTable(
  chart: Record<string, unknown>,
  loaded: Extract<SpecRefTable, { ok: true }>,
  from: string
): void {
  const columns = Array.isArray(chart.columns) ? chart.columns.map(String) : undefined;
  const data = chartDataFromTable(loaded.table, columns);
  if ("error" in data) {
    chart.fromError = `chart.from ${from}: ${data.error}`;
    return;
  }
  chart.categories = data.categories;
  chart.series = data.series;
  if (typeof chart.source !== "string" || !chart.source.trim()) chart.source = loaded.source;
}

async function fillChart(chart: Record<string, unknown>, ctx: GrantPathContext): Promise<void> {
  const from = typeof chart.from === "string" ? chart.from.trim() : "";
  if (!from) return;
  delete chart.from;
  const loaded = await loadSpecRefTable(from, ctx, "chart.from");
  if (!loaded.ok) {
    chart.fromError = loaded.error;
    return;
  }
  fillChartFromTable(chart, loaded, from);
}

async function walk(node: unknown, ctx: GrantPathContext, depth: number): Promise<unknown> {
  if (depth > MAX_DEPTH) return node;
  // Only the top-level argument may arrive JSON-stringified; nested strings
  // are content (a paragraph "[1, 2]" must stay text).
  const value = depth === 0 ? parseJson(node) : node;
  if (Array.isArray(value)) {
    const items = value as unknown[];
    for (let i = 0; i < items.length; i++) {
      // A slide/block may itself arrive as a JSON object string.
      const entry = items[i];
      const item =
        typeof entry === "string" && entry.trim().startsWith("{") ? parseJson(entry) : entry;
      items[i] = await walk(item, ctx, depth + 1);
    }
    return items;
  }
  if (!value || typeof value !== "object") return node;
  const record = value as Record<string, unknown>;
  for (const [key, child] of Object.entries(record)) {
    if (key === "chart") {
      const chart = parseJson(child);
      if (chart && typeof chart === "object" && !Array.isArray(chart)) {
        await fillChart(chart as Record<string, unknown>, ctx);
        record[key] = chart;
      }
      continue;
    }
    if (child && typeof child === "object") record[key] = await walk(child, ctx, depth + 1);
  }
  return record;
}

/** Resolve every `chart.from` inside `args[key]` for the given keys (in place). */
export async function resolveChartSources(
  args: Record<string, unknown>,
  keys: readonly string[],
  ctx: GrantPathContext
): Promise<void> {
  for (const key of keys) {
    if (args[key] !== undefined) args[key] = await walk(args[key], ctx, 0);
  }
}
