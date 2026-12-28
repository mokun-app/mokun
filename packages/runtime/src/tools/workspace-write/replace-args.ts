/**
 * The arguments of `workspace_replace` as the handler reads them; the
 * provenance check reads the same form and rows.
 */

import { coerceJsonArray, isNullSpelling } from "../../utils/tool-arg-utils.js";
import { patchNamesAFile } from "./patch-parse.js";

export interface ReplaceEdit {
  path?: string;
  oldText: string;
  newText: string;
  replaceAll?: boolean;
}

/** The canonical replace pair; the airlock has already named aliases and typed the text. */
export function replacePairOf(
  args: Record<string, unknown>
): { oldText: string; newText: string } | undefined {
  const { old_string: oldText, new_string: newText } = args;
  if (typeof oldText !== "string" || !oldText || typeof newText !== "string") return undefined;
  return { oldText, newText };
}

/**
 * The entries of `edits`: an array, a JSON-stringified array, or a single edit
 * object (models omit the wrapping `[]`).
 */
export function replaceEditEntries(value: unknown): unknown[] {
  const entries = coerceJsonArray(value);
  if (entries.length === 0 && value && typeof value === "object" && !Array.isArray(value)) {
    return [value];
  }
  return entries;
}

/** The file one edit names for itself, if any. */
export function replaceEditPath(row: Record<string, unknown>): string | undefined {
  return typeof row.path === "string" && row.path.trim() ? row.path.trim() : undefined;
}

/** An entry naming no text on either side is a forced-open slot, not an edit. */
function isStubEntry(entry: unknown): boolean {
  if (entry === null || entry === undefined) return true;
  if (typeof entry !== "object") return entry === "";
  const { old_string: oldText, new_string: newText } = entry as Record<string, unknown>;
  return !oldText && !newText;
}

/**
 * Normalize `workspace_replace.edits`. An entry that names text but no usable
 * pair is listed in `invalid`, never dropped: the batch is one transaction. Key
 * aliases go through the shared edit-arg plane.
 */
export function parseReplaceEdits(value: unknown): { edits: ReplaceEdit[]; invalid: number[] } {
  const edits: ReplaceEdit[] = [];
  const invalid: number[] = [];
  replaceEditEntries(value).forEach((entry, index) => {
    const row = (entry && typeof entry === "object" ? entry : {}) as Record<string, unknown>;
    const pair = replacePairOf(row);
    if (!pair) {
      if (!isStubEntry(entry)) invalid.push(index);
      return;
    }
    const replaceAll =
      row.replace_all === true || row.replaceAll === true || row.replace_all === "true";
    const editPath = replaceEditPath(row);
    edits.push({
      ...pair,
      ...(editPath ? { path: editPath } : {}),
      ...(replaceAll ? { replaceAll: true } : {})
    });
  });
  return { edits, invalid };
}

/** The call's patch text; a slot spelled "None" is no patch, so the call is judged by the fields it does carry. */
function patchOf(args: Record<string, unknown>): string {
  return typeof args.patch === "string" && !isNullSpelling(args.patch) ? args.patch.trim() : "";
}

/**
 * Which of the two forms a call takes. A call with a `patch` and classic keys
 * is refused whole: a call carries one or the other.
 */
export function readReplaceForm(args: Record<string, unknown>): {
  patch: string;
  classicKeys: string[];
} {
  const rawPath = typeof args.path === "string" ? args.path.trim() : "";
  const classicKeys = [
    ...(rawPath ? ["path"] : []),
    ...(parseReplaceEdits(args.edits).edits.length > 0 ? ["edits"] : []),
    ...(replacePairOf(args) !== undefined ? ["old_string", "new_string"] : []),
    ...(args.replace_all === true ? ["replace_all"] : [])
  ];
  // Beside classic fields, a patch that names no file is a stub (a grammar can force the
  // slot open), so the call is judged by the fields it does carry.
  const rawPatch = patchOf(args);
  const patch = classicKeys.length > 0 && !patchNamesAFile(rawPatch) ? "" : rawPatch;
  return { patch, classicKeys };
}

/** A batch's edits under the file each one changes (its own `path`, else the call's). */
export function groupReplaceEditsByPath(
  topLevelPath: string,
  edits: Array<{ path?: string; oldText: string; newText: string; replaceAll?: boolean }>
): { ok: true; groups: Map<string, typeof edits> } | { ok: false; error: string } {
  const groups = new Map<string, typeof edits>();
  for (const [index, edit] of edits.entries()) {
    const targetPath = edit.path ?? topLevelPath;
    if (!targetPath) {
      return {
        ok: false,
        error: `edits[${index}] names no file and the call has no top-level path: add \`path\` (top level for one file, or on each edit for several).`
      };
    }
    const bucket = groups.get(targetPath) ?? [];
    bucket.push(edit);
    groups.set(targetPath, bucket);
  }
  return { ok: true, groups };
}

/** Empty `edits: []` is absent (schema noise). Non-empty junk without pairs is malformed. */
export function replaceEditsArgIsMalformed(value: unknown, parsedLength: number): boolean {
  if (parsedLength > 0) return false;
  if (value === undefined || value === null || value === "") return false;
  if (Array.isArray(value) && value.length === 0) return false;
  if (typeof value === "string" && value.trim() === "[]") return false;
  return true;
}
