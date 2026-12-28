import { constants } from "node:fs";
import { access, readFile } from "node:fs/promises";
import { stripHashes } from "../utils/line-hashing.js";
import { AnchorStateManager } from "../workspace/anchor-state-manager.js";
import { resolveAnchorTarget } from "./anchored-edit-resolve.js";
import { resolveBlockRange } from "../symbols/block-range.js";
import { FileLock } from "../workspace/guards.js";
import { decodeTextFile, encodeTextFile } from "../utils/text-file-codec.js";
import { writeFileAtomicAsync } from "../utils/atomic-write.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";

export type AnchoredEditType =
  | "replace"
  | "insert_after"
  | "insert_before"
  /**
   * Block ops: ONE anchor on the construct's opening line; tree-sitter
   * resolves the closing line unless the model gave it as end_anchor. Removes the class of edits that corrupt a file
   * because the model miscounted where a function or block ended.
   */
  | "replace_block"
  | "delete_block"
  | "insert_after_block";

const BLOCK_EDIT_TYPES = new Set<AnchoredEditType>([
  "replace_block",
  "delete_block",
  "insert_after_block"
]);

export function isBlockEditType(editType: AnchoredEditType | undefined): boolean {
  return editType !== undefined && BLOCK_EDIT_TYPES.has(editType);
}

export interface AnchoredEdit {
  edit_type?: AnchoredEditType;
  anchor: string;
  end_anchor?: string;
  text?: string;
}

export interface AnchoredFileEdit {
  path: string;
  edits: AnchoredEdit[];
}

interface ResolvedEdit {
  lineIdx: number;
  endIdx: number;
  edit: AnchoredEdit;
  normalizations: string[];
}

interface FailedEdit {
  edit: AnchoredEdit;
  error: string;
}

/** A missing `text` is a forgotten field, never a request to delete: only `""` asks for that. */
function missingTextError(edit: AnchoredEdit): string | null {
  const editType = edit.edit_type ?? "replace";
  if (editType === "delete_block" || typeof edit.text === "string") return null;
  return (
    `This ${editType} edit has no "text", so nothing was applied for it. Send the new content as "text"; ` +
    `"text": "" deletes the lines of a replace, and delete_block removes a whole block.`
  );
}

interface EndResolution {
  normalizedLineHashes: string[];
  lines: string[];
  absPath: string;
  diagnostics: string[];
  normalizations: string[];
}

/**
 * The last line an edit covers. An explicit end_anchor is the model's own
 * range and wins for every type that spans lines; a block type without one
 * asks tree-sitter. An unresolvable block is a hard failure: silently
 * degrading to a single-line edit would apply a completely different change
 * than the one that was asked for.
 */
async function resolveEndIndex(
  edit: AnchoredEdit,
  lineIdx: number,
  ctx: EndResolution
): Promise<number> {
  const editType = edit.edit_type ?? "replace";
  const spansLines = editType === "replace" || isBlockEditType(editType);
  if (!spansLines) return lineIdx;
  if (edit.end_anchor?.trim()) {
    const end = resolveAnchorTarget(
      "end_anchor",
      edit.end_anchor,
      ctx.normalizedLineHashes,
      ctx.lines
    );
    if (end.error) ctx.diagnostics.push(end.error);
    if (end.normalization) ctx.normalizations.push(end.normalization);
    if (isBlockEditType(editType) && end.index !== -1) {
      ctx.normalizations.push(`${editType} spans anchor to the explicit end_anchor`);
    }
    return end.index;
  }
  if (lineIdx === -1) return -1;
  if (editType === "replace") {
    // Local models routinely omit end_anchor for one-line swaps.
    ctx.normalizations.push("end_anchor defaulted to anchor (single-line replace)");
    return lineIdx;
  }
  const block = await resolveBlockRange(ctx.absPath, lineIdx);
  if (!block) {
    ctx.diagnostics.push(
      `No multi-line block begins at the anchored line, or this file type has no syntax tree. Point the anchor at the construct's OPENING line, or give its closing line as end_anchor.`
    );
    return lineIdx;
  }
  ctx.normalizations.push(
    `${editType} resolved ${block.nodeType} spanning lines ${block.startLine + 1}-${block.endLine + 1}`
  );
  return block.endLine;
}

async function resolveEdits(
  edits: AnchoredEdit[],
  lines: string[],
  lineHashes: string[],
  absPath: string
): Promise<{ resolvedEdits: ResolvedEdit[]; failedEdits: FailedEdit[] }> {
  const failedEdits: FailedEdit[] = [];
  const resolvedEdits: ResolvedEdit[] = [];
  const normalizedLineHashes = lineHashes.map((h) => h.trim());

  for (const edit of edits) {
    const diagnostics: string[] = [];
    const normalizations: string[] = [];

    const start = resolveAnchorTarget("anchor", edit.anchor, normalizedLineHashes, lines);
    if (start.error) diagnostics.push(start.error);
    if (start.normalization) normalizations.push(start.normalization);
    const lineIdx = start.index;

    const endIdx = await resolveEndIndex(edit, lineIdx, {
      normalizedLineHashes,
      lines,
      absPath,
      diagnostics,
      normalizations
    });

    if (lineIdx !== -1 && endIdx !== -1 && endIdx < lineIdx) {
      diagnostics.push("Range error: anchor must precede or equal end_anchor.");
    }
    const missingText = missingTextError(edit);
    if (missingText) diagnostics.push(missingText);

    if (diagnostics.length > 0) {
      failedEdits.push({ edit, error: diagnostics.join(" ") });
    } else {
      resolvedEdits.push({ lineIdx, endIdx, edit, normalizations });
    }
  }

  return { resolvedEdits, failedEdits };
}

/** One edit as a splice of the ORIGINAL file: remove `del` lines at `start`, insert `lines`. */
interface LineSplice {
  start: number;
  del: number;
  lines: string[];
}

/** The `files` of an anchored edit call. */
export function anchoredFileEdits(args: Record<string, unknown>): AnchoredFileEdit[] {
  return Array.isArray(args.files) ? (args.files as AnchoredFileEdit[]) : [];
}

/** The text an edit puts into the file: `text` without pasted hash-line markers. */
export function anchoredEditText(edit: { text?: string }): string {
  return stripHashes(edit.text || "");
}

function toSplice({ lineIdx, endIdx, edit }: ResolvedEdit): LineSplice {
  const editType = edit.edit_type ?? "replace";
  const cleanText = anchoredEditText(edit);
  const lines = cleanText === "" ? [] : cleanText.split(/\r?\n/);
  switch (editType) {
    case "insert_after":
      return { start: lineIdx + 1, del: 0, lines };
    case "insert_before":
      return { start: lineIdx, del: 0, lines };
    // After the block's END — sibling depth, outside the construct. To append
    // INSIDE it, anchor the last inner line with insert_after.
    case "insert_after_block":
      return { start: endIdx + 1, del: 0, lines };
    case "delete_block":
      return { start: lineIdx, del: endIdx - lineIdx + 1, lines: [] };
    default:
      return { start: lineIdx, del: endIdx - lineIdx + 1, lines };
  }
}

/**
 * Two edits conflict when their original-file footprints collide: removed
 * ranges overlap, or an insertion lands between lines another edit removes.
 * Applying either order would silently lose or misplace one of them.
 */
function spliceConflict(a: LineSplice, b: LineSplice): boolean {
  if (a.del > 0 && b.del > 0) return a.start < b.start + b.del && b.start < a.start + a.del;
  const [removal, insertion] = a.del > 0 ? [a, b] : [b, a];
  if (removal.del === 0) return false;
  return insertion.start > removal.start && insertion.start < removal.start + removal.del;
}

/** Keep edits in request order; move each one that collides with an earlier kept edit to `failed`. */
function rejectConflictingEdits(resolved: ResolvedEdit[], failed: FailedEdit[]): ResolvedEdit[] {
  const kept: { edit: ResolvedEdit; splice: LineSplice }[] = [];
  for (const edit of resolved) {
    const splice = toSplice(edit);
    const clash = kept.find((k) => spliceConflict(k.splice, splice));
    if (clash) {
      failed.push({
        edit: edit.edit,
        error: `Conflicts with another edit in this call that touches the same lines (anchor line ${clash.edit.lineIdx + 1}); this edit was not applied. Merge them into one edit or send it separately.`
      });
    } else {
      kept.push({ edit, splice });
    }
  }
  return kept.map((k) => k.edit);
}

/**
 * Splices are expressed against the original file and never overlap, so they
 * apply bottom-up. At one position the removal goes first (an insertion there
 * lands before the replacement); equal insertions keep request order.
 */
function applyEdits(lines: string[], resolvedEdits: ResolvedEdit[]): string[] {
  const ordered = resolvedEdits
    .map((r, seq) => ({ ...toSplice(r), seq }))
    .sort((a, b) => b.start - a.start || b.del - a.del || b.seq - a.seq);
  const newLines = [...lines];
  for (const { start, del, lines: replacement } of ordered) {
    newLines.splice(start, del, ...replacement);
  }
  return newLines;
}

export interface AnchoredEditFileResult {
  path: string;
  success: boolean;
  applied?: number;
  failed?: FailedEdit[];
  error?: string;
  /** Recoveries applied so small models see what the harness accepted. */
  normalizations?: string[];
}

/** What the edits make of a file's lines; touches nothing. */
export async function planAnchoredEdits(
  lines: string[],
  anchors: string[],
  edits: AnchoredEdit[],
  absPath: string
): Promise<{ finalLines: string[]; resolved: ResolvedEdit[]; failed: FailedEdit[] }> {
  const resolution = await resolveEdits(edits, lines, anchors, absPath);
  const failed = resolution.failedEdits;
  const resolved = rejectConflictingEdits(resolution.resolvedEdits, failed);
  return { finalLines: applyEdits(lines, resolved), resolved, failed };
}

export async function applyAnchoredEditsToFile(
  absPath: string,
  relativePath: string,
  edits: AnchoredEdit[],
  taskId?: string
): Promise<AnchoredEditFileResult> {
  await FileLock.acquire(absPath);
  try {
    let bytes: Buffer;
    try {
      bytes = await readFile(absPath);
    } catch (err) {
      return { path: relativePath, success: false, error: unknownErrorMessage(err) };
    }
    const decoded = decodeTextFile(bytes);
    if (!decoded.ok) return { path: relativePath, success: false, error: decoded.error };

    const lines = decoded.text.split(/\r?\n/);
    const anchors = AnchorStateManager.reconcile(absPath, lines, taskId);
    const planned = await planAnchoredEdits(lines, anchors, edits, absPath);
    const { finalLines, resolved: resolvedEdits, failed: failedEdits } = planned;

    if (resolvedEdits.length === 0) {
      return {
        path: relativePath,
        success: false,
        failed: failedEdits,
        error: failedEdits.map((f) => f.error).join("; ") || "No valid edits"
      };
    }

    const encoded = encodeTextFile(finalLines.join(decoded.codec.eol), decoded.codec);
    if (!encoded.ok) return { path: relativePath, success: false, error: encoded.error };
    try {
      // The atomic rename would replace a file the user made read-only.
      await access(absPath, constants.W_OK);
      await writeFileAtomicAsync(absPath, encoded.bytes, { followSymlinks: true });
    } catch (err) {
      return { path: relativePath, success: false, error: unknownErrorMessage(err) };
    }
    AnchorStateManager.reconcile(absPath, finalLines, taskId);

    const normalizations = resolvedEdits.flatMap((e) => e.normalizations);
    return {
      path: relativePath,
      success: failedEdits.length === 0,
      applied: resolvedEdits.length,
      ...(failedEdits.length > 0 ? { failed: failedEdits } : {}),
      ...(normalizations.length > 0 ? { normalizations } : {})
    };
  } finally {
    FileLock.release(absPath);
  }
}

export async function applyAnchoredEditsBatch(
  files: AnchoredFileEdit[],
  resolvePath: (rel: string) => string,
  taskId?: string
): Promise<AnchoredEditFileResult[]> {
  const results: AnchoredEditFileResult[] = [];
  for (const file of files) {
    // Earlier files are already written, so a failure is this file's result, never a throw.
    try {
      const edits = file.edits ?? [];
      if (!Array.isArray(edits)) throw new Error('"edits" must be an array of edit objects.');
      const absPath = resolvePath(file.path);
      results.push(await applyAnchoredEditsToFile(absPath, file.path, edits, taskId));
    } catch (error) {
      results.push({ path: file.path, success: false, error: unknownErrorMessage(error) });
    }
  }
  return results;
}
