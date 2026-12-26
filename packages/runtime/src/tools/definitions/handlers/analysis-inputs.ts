/**
 * `run_analysis` inputs: refs such as
 * `Lizenzen.xlsx#Kosten`, `Budget.xlsx#Plan!A1:D13` or `Bericht.pdf#p=4`,
 * resolved through the grant plane into loader inputs. A folder ref
 * (`Rechnungen/`) loads every analyzable file directly inside it — the
 * fan-out shape (80 invoices, one sandbox). Tolerant of local-model shapes:
 * bare strings, `{ref, name}` objects, JSON-stringified arrays.
 */

import { existsSync, readdirSync, statSync } from "node:fs";

import { requiresDocumentExtraction } from "../../document-extractor.js";
import { parseDocumentRef, unquoteSheet, type RefAnchor } from "../../../utils/document-ref.js";
import type { AnalysisInput } from "../../run-analysis/run-analysis-load.js";
import { sheetOnlyAnchor } from "../../run-analysis/run-analysis-tables.js";
import {
  resolveGrantedReadPath,
  tryResolveGrantedReadPath,
  type GrantPathContext
} from "./sandbox-roots.js";
import { noteSuppressedError } from "../../../utils/unknown-error.js";
import { trimTrailing } from "../../../utils/char-trim.js";

export interface RequestedAnalysisInput {
  ref: string;
  name?: string;
}

function fromItem(item: unknown): RequestedAnalysisInput | null {
  if (typeof item === "string") return item.trim() ? { ref: item.trim() } : null;
  if (!item || typeof item !== "object") return null;
  const record = item as Record<string, unknown>;
  const ref = [record.ref, record.path, record.file, record.source].find(
    (value): value is string => typeof value === "string" && value.trim().length > 0
  );
  if (!ref) return null;
  const name =
    typeof record.name === "string" && record.name.trim() ? record.name.trim() : undefined;
  return { ref: ref.trim(), ...(name ? { name } : {}) };
}

/** Requested inputs from the raw argument (array, object or JSON string). */
export function parseRequestedInputs(value: unknown): RequestedAnalysisInput[] {
  let raw = value;
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
      try {
        raw = JSON.parse(trimmed) as unknown;
      } catch {
        return [{ ref: trimmed }];
      }
    } else {
      return [{ ref: trimmed }];
    }
  }
  const items = Array.isArray(raw) ? raw : raw && typeof raw === "object" ? [raw] : [];
  return items.map(fromItem).filter((item): item is RequestedAnalysisInput => item !== null);
}

/**
 * Split `file#anchor`. A tail that is not a ref anchor but names a sheet
 * (`Lizenzen.xlsx#Kosten`) selects that sheet — unless the whole string is an
 * existing file whose name contains `#`.
 */
export function splitAnalysisRef(
  ref: string,
  ctx: GrantPathContext
): { file: string; anchor: RefAnchor | null } {
  const parsed = parseDocumentRef(ref);
  const exists = (file: string) =>
    tryResolveGrantedReadPath(file, ctx, { mustExist: true }) !== null;
  // A sheet name such as `Item #2` ends in what reads as an anchor of the wrong file.
  const misread = parsed.file.includes("#") && !exists(parsed.file);
  if (!ref.includes("#") || (parsed.anchor && !misread)) return parsed;
  if (exists(ref)) return { file: ref, anchor: null };
  const found = sheetSeparator(ref, exists);
  if (found === undefined && parsed.anchor) return parsed;
  const at = found ?? ref.lastIndexOf("#");
  const file = ref.slice(0, at).trim();
  const sheet = unquoteSheet(ref.slice(at + 1));
  return { file, anchor: sheet ? sheetOnlyAnchor(sheet) : null };
}

/** The `#` that ends the file name: the first one behind an existing file, so a sheet name keeps its own. */
function sheetSeparator(ref: string, exists: (file: string) => boolean): number | undefined {
  for (let at = ref.indexOf("#"); at >= 0; at = ref.indexOf("#", at + 1)) {
    const file = ref.slice(0, at).trim();
    if (file && exists(file)) return at;
  }
  return undefined;
}

export type ResolvedInputs = { ok: true; inputs: AnalysisInput[] } | { ok: false; error: string };

/** Loaded inputs per run after folder expansion — the payload byte/row caps still apply. */
export const MAX_ANALYSIS_INPUT_FILES = 200; // @provenance contract named in the refusal text the model reads

/** Plain data/text formats the loader reads without a document decoder. */
const PLAIN_ANALYSIS_EXT_RE = /\.(?:csv|tsv|json|jsonl|ndjson|txt|md)$/i;

function isAnalyzableFile(name: string): boolean {
  return (
    !name.startsWith(".") && (requiresDocumentExtraction(name) || PLAIN_ANALYSIS_EXT_RE.test(name))
  );
}

/** Files directly inside a folder ref, in natural order (`Rechnung-2` before `-10`). */
function folderEntries(absDir: string): string[] {
  return readdirSync(absDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && isAnalyzableFile(entry.name))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}

/** Resolve requested inputs through the read grants (fail closed). */
export function resolveAnalysisInputs(
  requested: readonly RequestedAnalysisInput[],
  ctx: GrantPathContext
): ResolvedInputs {
  const inputs: AnalysisInput[] = [];
  const tooMany = (): ResolvedInputs => ({
    ok: false,
    error: `run_analysis: inputs expand to more than ${MAX_ANALYSIS_INPUT_FILES} files. Narrow the folder or split the run.`
  });
  for (const item of requested) {
    const { file, anchor } = splitAnalysisRef(item.ref, ctx);
    let absPath: string;
    try {
      absPath = resolveGrantedReadPath(file, ctx);
    } catch {
      return {
        ok: false,
        error: `run_analysis: input \`${item.ref}\` escapes the chat workspace and the folders granted to this chat.`
      };
    }
    if (!existsSync(absPath)) {
      return { ok: false, error: `run_analysis: input file not found: ${file}` };
    }
    if (!anchor && statSync(absPath).isDirectory()) {
      const folder = trimTrailing(file, "\\/");
      const names = folderEntries(absPath);
      if (names.length === 0) {
        return {
          ok: false,
          error: `run_analysis: folder ${folder}/ has no analyzable files directly inside it.`
        };
      }
      for (const name of names) {
        const childFile = `${folder}/${name}`;
        let childAbs: string;
        try {
          // Per file: a symlink inside a granted folder must not leave the grants.
          childAbs = resolveGrantedReadPath(childFile, ctx);
        } catch (error) {
          noteSuppressedError("analysis-inputs.resolveAnalysisInputs", error, "probe");
          continue;
        }
        inputs.push({ absPath: childAbs, file: childFile });
        if (inputs.length > MAX_ANALYSIS_INPUT_FILES) return tooMany();
      }
      continue;
    }
    inputs.push({
      absPath,
      file,
      ...(item.name ? { name: item.name } : {}),
      ...(anchor ? { anchor } : {})
    });
    if (inputs.length > MAX_ANALYSIS_INPUT_FILES) return tooMany();
  }
  return { ok: true, inputs };
}

/** `header_row` as a positive integer (strings tolerated), else undefined. */
export function parseHeaderRow(value: unknown): number | undefined {
  const n =
    typeof value === "string"
      ? Number(value.trim())
      : typeof value === "number"
        ? value
        : Number.NaN;
  return Number.isInteger(n) && n >= 1 ? n : undefined;
}
