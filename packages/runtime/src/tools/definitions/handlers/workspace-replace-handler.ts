/** `workspace_replace`: a patch, a batch of exact edits, or one old/new pair. */

import { getWriteTools } from "../../workspace/workspace-tools.js";
import {
  parseReplaceEdits,
  readReplaceForm,
  replacePairOf,
  type ReplaceEdit
} from "../../workspace-write/replace-args.js";
import type { EditFileResult } from "../../workspace-write/write-results.js";
import { formatTargetKeys, toolTargetKeys } from "../../tool-arg-targets.js";
import { type WorkspaceWriteToolDeps, targetFor } from "./workspace-write-target.js";

/** Refuse a batch holding an entry that cannot be applied. */
function unusableEntriesError(invalid: number[], applicable: number): string {
  return JSON.stringify({
    success: false,
    error: `${invalid.map((index) => `edits[${index}]`).join(", ")} lacks a non-empty old_string with a new_string, so nothing was written. Fix or remove it and send the whole call again.`,
    edits_requested: applicable + invalid.length,
    edits_applied: 0
  });
}

function groupReplaceEditsByPath(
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
function replaceEditsArgIsMalformed(value: unknown, parsedLength: number): boolean {
  if (parsedLength > 0) return false;
  if (value === undefined || value === null || value === "") return false;
  if (Array.isArray(value) && value.length === 0) return false;
  if (typeof value === "string" && value.trim() === "[]") return false;
  return true;
}

function singleReplaceResponse(result: EditFileResult): Record<string, unknown> {
  return {
    success: result.success,
    path: result.path,
    additions: result.additions,
    deletions: result.deletions,
    ...(result.strategy ? { strategy: result.strategy } : {}),
    ...(result.stored_differs ? { stored_differs: result.stored_differs } : {}),
    ...(result.warning ? { warning: result.warning } : {}),
    ...(result.structure_issues ? { structure_issues: result.structure_issues } : {}),
    ...(result.edited_region ? { edited_region: result.edited_region } : {}),
    ...(result.unchanged ? { unchanged: true } : {}),
    edits_requested: 1,
    edits_applied: result.unchanged ? 0 : 1
  };
}

/** The keys of a classic (non-patch) call: the tool's declared targets without `patch`, plus the single-pair keys. */
function classicEditKeys(): string[] {
  const targets = (toolTargetKeys("workspace_replace") ?? []).filter((key) => key !== "patch");
  return [...targets, "old_string", "new_string"];
}

/** `workspace_replace` with a `patch`: one atomic transaction over its own paths. */
async function applyPatchCall(
  patch: string,
  deps: WorkspaceWriteToolDeps,
  writeTools: ReturnType<typeof getWriteTools>
): Promise<string> {
  const result = await writeTools.applyPatch(
    patch,
    (patchPath) => targetFor(patchPath, deps, "author").path,
    deps.offeredTools
  );
  return JSON.stringify(result);
}

/** `edits[]`: one transaction over one file, or over every file the entries name. */
async function applyReplaceBatch(
  rawPath: string,
  batch: ReplaceEdit[],
  invalid: number[],
  deps: WorkspaceWriteToolDeps,
  writeTools: ReturnType<typeof getWriteTools>
): Promise<string> {
  if (invalid.length > 0) return unusableEntriesError(invalid, batch.length);
  const grouped = groupReplaceEditsByPath(rawPath, batch);
  if (!grouped.ok) {
    return JSON.stringify({
      success: false,
      error: grouped.error,
      edits_requested: batch.length,
      edits_applied: 0
    });
  }
  const multiFile = grouped.groups.size > 1 || batch.some((edit) => edit.path !== undefined);
  if (multiFile) {
    const scopedBatches = [...grouped.groups.entries()].map(([editPath, editList]) => {
      return {
        relativePath: targetFor(editPath, deps, "author").path,
        edits: editList.map(({ oldText, newText, replaceAll }) => ({
          oldText,
          newText,
          ...(replaceAll ? { replaceAll: true } : {})
        }))
      };
    });
    const result = await writeTools.replaceManyAcrossFiles(scopedBatches, deps.offeredTools);
    return JSON.stringify({
      success: true,
      files: result.files.map((file) => ({
        ...file,
        path: file.path
      })),
      edits_requested: result.edits_requested,
      edits_applied: result.edits_applied
    });
  }

  const singlePath = [...grouped.groups.keys()][0] ?? rawPath;
  const filePath = targetFor(singlePath, deps, "author").path;
  const singleEdits = grouped.groups.get(singlePath) ?? batch;
  const result = await writeTools.replaceMany(
    filePath,
    singleEdits.map(({ oldText, newText, replaceAll }) => ({
      oldText,
      newText,
      ...(replaceAll ? { replaceAll: true } : {})
    })),
    { offered: deps.offeredTools }
  );
  return JSON.stringify({
    ...result,
    path: result.path
  });
}

/** A single `old_string` / `new_string` replacement in the file at `path`. */
async function replaceOnce(
  rawPath: string,
  args: Record<string, unknown>,
  deps: WorkspaceWriteToolDeps,
  writeTools: ReturnType<typeof getWriteTools>
): Promise<string> {
  if (!rawPath) {
    return JSON.stringify({
      success: false,
      error: "path is required for a single old_string/new_string replacement.",
      edits_requested: 0,
      edits_applied: 0
    });
  }
  const filePath = targetFor(rawPath, deps, "author").path;
  const pair = replacePairOf(args);
  if (!pair) {
    return JSON.stringify({
      success: false,
      error:
        "Provide either old_string + new_string for one replacement, or edits[] with {old_string, new_string} entries for several.",
      edits_requested: 0,
      edits_applied: 0
    });
  }
  const result = await writeTools.replace(filePath, pair.oldText, pair.newText, {
    replaceAll: args.replace_all === true || args.replaceAll === true,
    offered: deps.offeredTools
  });
  return JSON.stringify(singleReplaceResponse(result));
}

/** Replace text in one or several files. */
export async function replaceInFiles(
  args: Record<string, unknown>,
  deps: WorkspaceWriteToolDeps,
  writeTools: ReturnType<typeof getWriteTools>
): Promise<string> {
  const rawPath = typeof args.path === "string" ? args.path.trim() : "";
  const { patch, classicKeys } = readReplaceForm(args);
  if (patch && classicKeys.length > 0) {
    return JSON.stringify({
      success: false,
      committed: false,
      error: `workspace_replace got \`patch\` together with ${classicKeys.map((key) => `\`${key}\``).join(" and ")}: a call carries either \`patch\` or ${formatTargetKeys(classicEditKeys())} — resend it with only one of them.`
    });
  }
  if (patch) return applyPatchCall(patch, deps, writeTools);
  const { edits: batch, invalid } = parseReplaceEdits(args.edits);
  if (replaceEditsArgIsMalformed(args.edits, batch.length) && !replacePairOf(args)) {
    return JSON.stringify({
      success: false,
      error:
        "edits was provided but no valid entries were found. Each entry needs non-empty old_string + new_string (aliases: oldText/newText, search/replace). Pass edits as an array — a single {old_string,new_string} object is also accepted.",
      edits_requested: 0,
      edits_applied: 0
    });
  }
  if (batch.length > 0) {
    return applyReplaceBatch(rawPath, batch, invalid, deps, writeTools);
  }
  return replaceOnce(rawPath, args, deps, writeTools);
}
