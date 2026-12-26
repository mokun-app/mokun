/**
 * run_analysis loading plane — the ONE place sources become sandbox data.
 * Both engines receive this host-decoded payload; worker code never gets a
 * usable path. Spreadsheets and documents load through the document plane:
 * every sheet/table becomes a named
 * frame with its detected header and per-row source refs; CSV/TSV/JSON keep
 * the delimited/JSON loaders (encoding, preambles, duplicate headers).
 */

import { readFile, stat } from "node:fs/promises";
import path from "node:path";

import { unwrapMcpContentEnvelope } from "../../utils/mcp-content-envelope.js";
import { extractDocumentArtifact } from "../document/extract-artifact.js";
import type { RefAnchor } from "../../utils/document-ref.js";
import { assertDocumentSourceAdmissible } from "../document/source-admission.js";
import {
  looksLikeBinaryContent,
  projectArtifactText,
  requiresDocumentExtraction
} from "../document-extractor.js";
import { parseDelimitedAuto } from "./run-analysis-delimited.js";
import { decodeDelimitedBytes } from "../../utils/run-analysis-delimited-text.js";
import {
  assignTableNames,
  defaultInputName,
  tablesFromArtifact,
  type AnalysisTable
} from "./run-analysis-tables.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

export const MAX_ANALYSIS_SOURCE_BYTES = 64 * 1024 * 1024; // @provenance cap
export const MAX_ANALYSIS_ROWS = 1_000_000; // @provenance cap
export const MAX_ANALYSIS_PAYLOAD_BYTES = 96 * 1024 * 1024; // @provenance cap

const WORKBOOK_EXT_RE = /\.xls[xm]$/i;

/** One source of a run: a file, optionally narrowed by a ref anchor. */
export interface AnalysisInput {
  absPath: string;
  /** Display path (as the model named it) — refs are built from it. */
  file: string;
  /** Key prefix in `dfs` (default: the file stem). */
  name?: string;
  anchor?: RefAnchor | null;
}

export interface AnalysisDataPayload {
  /**
   * Records of a single CSV/JSON source (`df`). Document tables travel only
   * in `tables` — the sandbox derives `df` / `rows` when there is one frame.
   */
  rows: Array<Record<string, unknown>> | null;
  columns: string[] | null;
  /**
   * Decoded text of every input, keyed like `dfs` inputs (input name → text).
   * The sandbox exposes it as `texts` and derives `file_text` from it: the
   * one text of a single input, or all texts joined under `## name` headings.
   * Text-only inputs (invoices, letters) have no frame — this is their shape.
   */
  texts: Record<string, string>;
  /** Every named frame (`dfs`). */
  tables?: AnalysisTable[];
  /** `dfs` key for the record source above (single CSV/JSON input). */
  dfName?: string;
  /** Base64 workbook bytes per input name, for read-only openpyxl inspection. */
  workbooks?: Record<string, string>;
  /** The source is a document (PDF/Word/slides): profile the text too. */
  textFirst?: boolean;
}

interface LoadedSource {
  /** Records of a CSV/JSON source (its `tables` entry is the same data). */
  rows: Array<Record<string, unknown>> | null;
  columns: string[] | null;
  fileText: string;
  tables: AnalysisTable[];
  textFirst: boolean;
}

/** Promote a root JSON array of objects into sandbox rows/columns. */
function tryRowsFromJsonText(
  fileText: string,
  lines = false
): { rows: Array<Record<string, string>>; columns: string[] } | null {
  try {
    const data: unknown = lines
      ? fileText
          .split(/\r?\n/)
          .filter((line) => line.trim())
          .map((line) => JSON.parse(line) as unknown)
      : JSON.parse(fileText);
    if (
      !Array.isArray(data) ||
      !data.every((d) => d !== null && typeof d === "object" && !Array.isArray(d))
    ) {
      return null;
    }
    const rows = data as Array<Record<string, string>>;
    const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))];
    return { rows, columns };
  } catch (error) {
    noteSuppressedError("run-analysis-load.tryRowsFromJsonText", error, "probe");
    return null;
  }
}

/** Records of one frame (JS engine / legacy `rows` global). */
export function recordsOf(table: AnalysisTable): Array<Record<string, unknown>> {
  return table.rows.map((row) =>
    Object.fromEntries(table.columns.map((column, i) => [column, row[i] ?? null]))
  );
}

/**
 * Load one source. MCP CallToolResult envelopes (common in `.mokun/tool-output`
 * archives) are unwrapped first so analysis code sees the payload.
 */
async function loadSource(input: AnalysisInput, headerRow?: number): Promise<LoadedSource> {
  await assertDocumentSourceAdmissible(input.absPath);
  const ext = path.extname(input.absPath).toLowerCase();
  if (requiresDocumentExtraction(input.absPath)) {
    const artifact = await extractDocumentArtifact(input.absPath);
    if (artifact.extractionOutcome === "unavailable" || artifact.extractionOutcome === "failed") {
      throw new Error(artifact.error ?? `Could not extract "${path.basename(input.absPath)}".`);
    }
    const tables = tablesFromArtifact(artifact, input.file, {
      ...(input.anchor ? { anchor: input.anchor } : {}),
      ...(headerRow !== undefined ? { headerRow } : {})
    });
    return {
      rows: null,
      columns: null,
      fileText: projectArtifactText(artifact).trim(),
      tables,
      textFirst: artifact.kind !== "spreadsheet"
    };
  }
  const decoded = decodeDelimitedBytes(await readFile(input.absPath));
  const fileText = unwrapMcpContentEnvelope(decoded.text);
  if (looksLikeBinaryContent(fileText)) {
    throw new Error(
      "This file is binary or unsupported by the document decoders; provide a readable export for analysis."
    );
  }
  const shaped = (rows: Array<Record<string, unknown>>, columns: string[]): LoadedSource => ({
    rows,
    columns,
    fileText,
    tables: [
      {
        name: defaultInputName(input.file),
        file: input.file,
        columns,
        rows: rows.map((row) =>
          columns.map((column) => (row[column] ?? null) as string | number | boolean | null)
        ),
        refs: []
      }
    ],
    textFirst: false
  });
  if (ext === ".csv" || ext === ".tsv") {
    const parsed = parseDelimitedAuto(fileText, { ...(ext === ".tsv" ? { delimiter: "\t" } : {}) });
    return shaped(parsed.rows, parsed.columns);
  }
  const fromJson = tryRowsFromJsonText(fileText, ext === ".jsonl" || ext === ".ndjson");
  if (fromJson) return shaped(fromJson.rows, fromJson.columns);
  return { rows: null, columns: null, fileText, tables: [], textFirst: true };
}

/** `texts` keys: the input names, made unique like `dfs` names (`a`, `a_2`). */
function textsByInput(
  groups: Array<{ inputName: string; loaded: LoadedSource }>
): Record<string, string> {
  const texts: Record<string, string> = {};
  const used = new Map<string, number>();
  for (const { inputName, loaded } of groups) {
    const count = (used.get(inputName) ?? 0) + 1;
    used.set(inputName, count);
    // A single input keeps its (possibly empty) text: file_text stays "" not None.
    if (!loaded.fileText && groups.length > 1) continue;
    texts[count === 1 ? inputName : `${inputName}_${count}`] = loaded.fileText;
  }
  return texts;
}

/**
 * `file_text` as the sandbox sees it — mirrored by both engines: the text of
 * the only input, or every text under a `## name` heading.
 */
export function joinAnalysisTexts(texts: Record<string, string>): string | null {
  const entries = Object.entries(texts);
  if (entries.length === 0) return null;
  if (entries.length === 1) return entries[0]![1];
  return entries.map(([name, text]) => `## ${name}\n${text}`).join("\n\n");
}

/**
 * The self-correcting hint for text-only inputs: code that reached for frames
 * (`dfs`/`df`/`rows`) when no input had a table. Engine-neutral, host-side.
 */
export function textOnlyInputsHint(payload: AnalysisDataPayload, code: string): string | null {
  const names = Object.keys(payload.texts);
  if (names.length === 0 || payload.rows || (payload.tables?.length ?? 0) > 0) return null;
  if (!/\b(?:dfs|df|rows)\b/.test(code)) return null;
  const shown = names
    .slice(0, 3)
    .map((name) => JSON.stringify(name))
    .join(", ");
  return (
    `No input contains a table, so dfs is empty and df/rows are unset. ` +
    `The extracted text of each of the ${names.length} input(s) is in texts (input name → text; keys ${shown}${names.length > 3 ? ", …" : ""}) — ` +
    `iterate texts.items() and parse each text, e.g. with re.`
  );
}

/** Preloaded content names that only exist when an input was loaded (never common user variables). */
const PRELOADED_CONTENT_NAMES = [
  "texts",
  "dfs",
  "df",
  "file_text",
  "fileText",
  "row_refs"
] as const;

/**
 * Code over preloaded content when nothing is loaded — no inputs in this call
 * and none held by the chat's sandbox (it restarted, or never loaded any) —
 * computes over emptiness ("0.00 EUR", KeyError). Fail before the run instead.
 */
export function missingInputsError(code: string): string | null {
  const used = PRELOADED_CONTENT_NAMES.filter(
    (name) =>
      new RegExp(`\\b${name}\\b`).test(code) &&
      // A program that defines the name itself is not reading preloaded content.
      !new RegExp(`(?:^|[\\s;,(])(?:const|let|var)?\\s*${name}\\s*=(?!=)`, "m").test(code)
  );
  if (used.length === 0) return null;
  return (
    `No input is loaded in this call, so ${used.join("/")} ${used.length === 1 ? "is" : "are"} empty — ` +
    "nothing is loaded in this sandbox yet (or it restarted). Pass inputs=[...] (or file) with the code; later calls of this chat keep them."
  );
}

export type LoadAnalysisResult =
  { ok: true; payload: AnalysisDataPayload } | { ok: false; error: string };

/**
 * Load every input of a run into one payload. One input keeps its own table
 * names (`Kosten`); several are prefixed by input name (`budget.Kosten`).
 * `df` exists when exactly one frame was loaded.
 */
export async function loadAnalysisInputs(
  inputs: readonly AnalysisInput[],
  options: { headerRow?: number; includeWorkbooks?: boolean } = {}
): Promise<LoadAnalysisResult> {
  const groups: Array<{ inputName: string; loaded: LoadedSource; input: AnalysisInput }> = [];
  const workbooks: Record<string, string> = {};
  for (const input of inputs) {
    const sourceStat = await stat(input.absPath);
    if (sourceStat.size > MAX_ANALYSIS_SOURCE_BYTES) {
      return {
        ok: false,
        error: `Analysis source is ${sourceStat.size} bytes; the limit is ${MAX_ANALYSIS_SOURCE_BYTES} bytes. Split or filter the source before analysis.`
      };
    }
    const inputName = input.name?.trim() || defaultInputName(input.file);
    const loaded = await loadSource(input, options.headerRow);
    groups.push({ inputName, loaded, input });
    if (options.includeWorkbooks && WORKBOOK_EXT_RE.test(input.absPath)) {
      workbooks[inputName] = (await readFile(input.absPath)).toString("base64");
    }
  }
  const tables = assignTableNames(
    groups.map((g) => ({ inputName: g.inputName, tables: g.loaded.tables }))
  );
  const totalRows = tables.reduce((sum, table) => sum + table.rows.length, 0);
  if (totalRows > MAX_ANALYSIS_ROWS) {
    return {
      ok: false,
      error: `Analysis sources have ${totalRows} rows; the limit is ${MAX_ANALYSIS_ROWS}. Split or pre-aggregate the source.`
    };
  }
  const single = groups.length === 1 ? groups[0]!.loaded : null;
  // A single record source travels once, as records; everything else as tables.
  const recordSource = single?.rows ? single : null;
  const payload: AnalysisDataPayload = {
    rows: recordSource ? recordSource.rows : null,
    columns: recordSource ? recordSource.columns : null,
    ...(recordSource ? { dfName: tables[0]!.name } : {}),
    texts: textsByInput(groups),
    ...(tables.length && !recordSource ? { tables } : {}),
    ...(Object.keys(workbooks).length ? { workbooks } : {}),
    ...(groups.some((g) => g.loaded.textFirst) ? { textFirst: true } : {})
  };
  const payloadBytes = Buffer.byteLength(JSON.stringify(payload), "utf8");
  if (payloadBytes > MAX_ANALYSIS_PAYLOAD_BYTES) {
    return {
      ok: false,
      error: `Decoded analysis payload is ${payloadBytes} bytes; the limit is ${MAX_ANALYSIS_PAYLOAD_BYTES} bytes. Split or pre-aggregate the source.`
    };
  }
  return { ok: true, payload };
}
