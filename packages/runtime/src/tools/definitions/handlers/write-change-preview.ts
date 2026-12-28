/**
 * What a file-writing call would change, computed in memory before it runs.
 * Each tool's own planning step turns the current text and the arguments into
 * the new text; nothing here matches or splices on its own, and nothing is
 * written. A call whose result cannot be told in full throws.
 */

import { lstat, stat, readFile } from "node:fs/promises";

import { planAnchoredEdits, anchoredFileEdits } from "../../anchored-edit.js";
import { coerceNotebookEdits, editNotebookSource } from "../../notebook/notebook-edit.js";
import { isNotebookPath } from "../../notebook/notebook-document.js";
import type { WriteTargetProfile } from "../../artifact/write-target.js";
import { appendedText } from "../../workspace/workspace-write.js";
import { planReplaceBatch } from "../../workspace-write/batch.js";
import { planWorkspacePatch } from "../../workspace-write/patch.js";
import { parseWorkspacePatch } from "../../workspace-write/patch-parse.js";
import {
  groupReplaceEditsByPath,
  parseReplaceEdits,
  readReplaceForm,
  replaceEditsArgIsMalformed,
  replacePairOf,
  type ReplaceEdit
} from "../../workspace-write/replace-args.js";
import { assertJsonAppendAllowed } from "../../workspace-write/structural-validation.js";
import { prepareWriteContent } from "../../workspace-write/write-content.js";
import { coerceSymbolReplacements } from "../../workspace-write/symbol-replacement-args.js";
import { looksBinary } from "../../workspace-read/utils.js";
import { planFileReplacement } from "../../../symbols/symbol-edit.js";
import { AnchorStateManager } from "../../../workspace/anchor-state-manager.js";
import { cascadeReplace } from "../../../utils/replacers.js";
import { canonicalizeFsPath } from "../../../utils/path-identity.js";
import { coerceFileContentArg } from "../../../utils/tool-arg-utils.js";
import { decodedText, decodeTextFile, type LineEnding } from "../../../utils/text-file-codec.js";
import { chooseAppendSource } from "./workspace-append-source.js";
import { collectPaths } from "./workspace-remove-tool-handlers.js";

/** A larger file gets no preview: the question must not wait for it. */
const MAX_PREVIEW_SOURCE_BYTES = 2 * 1024 * 1024; // @provenance cap
/** A call naming more files than this gets no preview. */
const MAX_PREVIEW_FILES = 32; // @provenance cap

export interface FileChange {
  /** The path the diff header names: never absolute. */
  label: string;
  /** null: the file does not exist yet. */
  before: string | null;
  after: string;
}

export interface PreviewTarget {
  /** The path the write tool resolves to (workspace-relative or granted). */
  path: string;
  abs: string;
  label: string;
}

/** The host's side of a preview: where a call writes, and what it may read. */
export interface PreviewAccess {
  workspaceRoot: string;
  writeRoots: string[];
  /** Session whose anchors an anchored edit addresses. */
  sessionId: string | undefined;
  /** The write target of `requested`; throws when it may not be written or read. */
  target(requested: string, profile: WriteTargetProfile, content?: string): PreviewTarget;
  /** The text of an append's `from` file; throws when it may not be read. */
  sourceText(from: string, slots: Readonly<Record<string, string>>): Promise<string>;
}

class NoPreview extends Error {}

function refuse(why: string): never {
  throw new NoPreview(why);
}

function stringArg(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** The file's text and line ending; null when there is none. Binary, oversized and odd files refuse. */
async function currentFile(abs: string): Promise<{ text: string; eol: LineEnding } | null> {
  let size: number;
  try {
    const info = await stat(abs);
    if (!info.isFile()) refuse("not a regular file");
    size = info.size;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
  if (size > MAX_PREVIEW_SOURCE_BYTES) refuse("file too large");
  const decoded = decodeTextFile(await readFile(abs));
  if (!decoded.ok || looksBinary(decoded.text)) refuse("not a text file");
  return { text: decoded.text, eol: decoded.codec.eol };
}

async function existingFile(abs: string): Promise<{ text: string; eol: LineEnding }> {
  return (await currentFile(abs)) ?? refuse("file does not exist");
}

async function createChanges(
  args: Record<string, unknown>,
  access: PreviewAccess
): Promise<FileChange[]> {
  const content = coerceFileContentArg(args.content).content ?? "";
  const target = access.target(stringArg(args.path), "author", content);
  const before = (await currentFile(target.abs))?.text ?? null;
  const after = prepareWriteContent(target.path, content).content;
  return [{ label: target.label, before, after }];
}

async function appendChanges(
  args: Record<string, unknown>,
  access: PreviewAccess
): Promise<FileChange[]> {
  const source = chooseAppendSource(args, coerceFileContentArg(args.content).content ?? "");
  if (source.kind === "refused") refuse("append refused");
  const content =
    source.kind === "text" ? source.text : await access.sourceText(source.from, source.slots);
  if (!content.trim()) refuse("nothing to append");
  const target = access.target(
    typeof args.path === "string" ? args.path : "",
    "author",
    source.kind === "text" ? content : undefined
  );
  const before = (await currentFile(target.abs))?.text ?? null;
  assertJsonAppendAllowed(target.path, before ?? "");
  return [{ label: target.label, before, after: appendedText(before ?? "", content).combined }];
}

async function patchChanges(patch: string, access: PreviewAccess): Promise<FileChange[]> {
  const targets = new Map<string, PreviewTarget>();
  for (const operation of parseWorkspacePatch(patch).operations) {
    const moveTo = operation.kind === "update" ? operation.moveTo : undefined;
    for (const named of moveTo ? [operation.path, moveTo] : [operation.path]) {
      const target = access.target(named, "author");
      // A missing source sends the patch planner searching the whole workspace for a namesake.
      const found = await currentFile(target.abs);
      if (!found && named === operation.path && operation.kind !== "add") refuse("no source");
      targets.set(target.path, target);
    }
  }
  if (targets.size > MAX_PREVIEW_FILES) refuse("too many files");
  const plan = await planWorkspacePatch(patch, {
    workspaceRoot: access.workspaceRoot,
    extraRoots: access.writeRoots,
    mapPath: (named) => access.target(named, "author").path
  });
  const text = (bytes: Buffer | null) => (bytes ? decodedText(bytes) : null);
  return [...plan.desired].map(([logical, bytes]) => ({
    label: targets.get(logical)?.label ?? refuse("unknown patch path"),
    before: text(plan.originals.get(logical) ?? null),
    after: text(bytes) ?? ""
  }));
}

/** `edits[]`, grouped as the handler groups them; spellings of one file share its edits. */
async function batchChanges(
  rawPath: string,
  batch: ReplaceEdit[],
  access: PreviewAccess
): Promise<FileChange[]> {
  const grouped = groupReplaceEditsByPath(rawPath, batch);
  if (!grouped.ok) refuse("edits without a file");
  if (grouped.groups.size > MAX_PREVIEW_FILES) refuse("too many files");
  const files = new Map<string, { target: PreviewTarget; edits: ReplaceEdit[] }>();
  for (const [named, edits] of grouped.groups) {
    const target = access.target(named, "author");
    const { key } = canonicalizeFsPath(target.abs);
    const known = files.get(key);
    if (known) known.edits.push(...edits);
    else files.set(key, { target, edits: [...edits] });
  }
  const changes: FileChange[] = [];
  for (const { target, edits } of files.values()) {
    const before = (await existingFile(target.abs)).text;
    const plan = planReplaceBatch(before, edits);
    if (!plan.ok) refuse("an edit does not match");
    const after = prepareWriteContent(target.path, plan.content, before).content;
    changes.push({ label: target.label, before, after });
  }
  return changes;
}

async function replaceChanges(
  args: Record<string, unknown>,
  access: PreviewAccess
): Promise<FileChange[]> {
  const rawPath = stringArg(args.path);
  const { patch, classicKeys } = readReplaceForm(args);
  if (patch) {
    return classicKeys.length > 0 ? refuse("patch beside edits") : patchChanges(patch, access);
  }
  const { edits: batch, invalid } = parseReplaceEdits(args.edits);
  const pair = replacePairOf(args);
  if (invalid.length > 0 || (replaceEditsArgIsMalformed(args.edits, batch.length) && !pair)) {
    refuse("unusable edits");
  }
  if (batch.length > 0) return batchChanges(rawPath, batch, access);
  if (!rawPath || !pair) refuse("no replacement pair");
  const target = access.target(rawPath, "author");
  const before = (await existingFile(target.abs)).text;
  const result = cascadeReplace(before, pair.oldText, pair.newText, undefined, {
    replaceAll: args.replace_all === true || args.replaceAll === true
  });
  if (!result.ok) refuse("the edit does not match");
  const after = prepareWriteContent(target.path, result.content, before).content;
  return [{ label: target.label, before, after }];
}

async function anchoredChanges(
  args: Record<string, unknown>,
  access: PreviewAccess
): Promise<FileChange[]> {
  const files = anchoredFileEdits(args);
  if (files.length > MAX_PREVIEW_FILES) refuse("too many files");
  const seen = new Set<string>();
  const changes: FileChange[] = [];
  for (const file of files) {
    const target = access.target(stringArg(file.path), "edit");
    if (seen.has(target.abs)) refuse("one file twice");
    seen.add(target.abs);
    const current = await existingFile(target.abs);
    const lines = current.text.split(/\r?\n/);
    const anchors = AnchorStateManager.peek(target.abs, lines, access.sessionId);
    if (!anchors) refuse("anchors are stale");
    const planned = await planAnchoredEdits(lines, anchors, file.edits ?? [], target.abs);
    // Edits that resolve are written even when others fail, so they are what changes.
    if (planned.resolved.length === 0) continue;
    const after = planned.finalLines.join(current.eol);
    changes.push({ label: target.label, before: current.text, after });
  }
  return changes;
}

async function symbolChanges(
  args: Record<string, unknown>,
  access: PreviewAccess
): Promise<FileChange[]> {
  const batches = new Map<
    string,
    { target: PreviewTarget; entries: ReturnType<typeof coerceSymbolReplacements>["replacements"] }
  >();
  for (const replacement of coerceSymbolReplacements(args).replacements) {
    const target = access.target(replacement.path, "edit");
    const batch = batches.get(target.abs) ?? { target, entries: [] };
    batch.entries.push({ ...replacement, path: target.abs });
    batches.set(target.abs, batch);
  }
  if (batches.size > MAX_PREVIEW_FILES) refuse("too many files");
  const changes: FileChange[] = [];
  for (const { target, entries } of batches.values()) {
    const before = (await existingFile(target.abs)).text;
    const planned = await planFileReplacement(access.workspaceRoot, target.abs, entries);
    if (planned.conflict) refuse("conflicting replacements");
    if (!planned.plan) continue;
    changes.push({ label: target.label, before, after: planned.plan.rewrite(before) });
  }
  return changes;
}

async function notebookChanges(
  args: Record<string, unknown>,
  access: PreviewAccess
): Promise<FileChange[]> {
  const rawPath = stringArg(args.path);
  const coerced = coerceNotebookEdits(args);
  if (!isNotebookPath(rawPath) || !coerced.ok) refuse("not a notebook edit");
  const target = access.target(rawPath, "edit");
  const before = (await existingFile(target.abs)).text;
  const next = editNotebookSource(before, target.path, coerced.ops);
  if ("error" in next) refuse(next.error);
  return [{ label: target.label, before, after: next.content }];
}

async function deleteChanges(
  args: Record<string, unknown>,
  access: PreviewAccess
): Promise<FileChange[]> {
  const paths = collectPaths(args);
  if (paths.length > MAX_PREVIEW_FILES) refuse("too many files");
  const changes: FileChange[] = [];
  for (const requested of paths) {
    const target = access.target(requested, "entry");
    const info = await lstat(target.abs).catch((error: unknown) => {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    });
    if (!info) continue;
    // A folder or a link has no text of its own to show as removed.
    if (!info.isFile()) refuse("not a plain file");
    const before = (await existingFile(target.abs)).text;
    changes.push({ label: target.label, before, after: "" });
  }
  return changes;
}

const PREVIEWS = new Map<
  string,
  (args: Record<string, unknown>, access: PreviewAccess) => Promise<FileChange[]>
>([
  ["workspace_create", createChanges],
  ["workspace_append", appendChanges],
  ["workspace_replace", replaceChanges],
  ["workspace_edit_anchored", anchoredChanges],
  ["workspace_replace_symbol", symbolChanges],
  ["notebook_edit", notebookChanges],
  ["workspace_delete", deleteChanges]
]);

export function hasChangePreview(toolName: string): boolean {
  return PREVIEWS.has(toolName);
}

/** The files a call would change; throws when that cannot be told. `args` are the handler's. */
export async function previewFileChanges(
  toolName: string,
  args: Record<string, unknown>,
  access: PreviewAccess
): Promise<FileChange[]> {
  const preview = PREVIEWS.get(toolName);
  return preview ? preview(args, access) : [];
}
