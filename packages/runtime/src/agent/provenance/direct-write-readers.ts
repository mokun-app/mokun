/**
 * Per write tool, the (target path, written text) pairs its arguments carry,
 * read through the parsers the handlers use.
 */

import { anchoredEditText } from "../../tools/anchored-edit.js";
import type { WriteSite } from "../../tools/workspace-write/write-site.js";
import { appendCopyWrites, movedPatchWrites, moveWrites } from "./direct-write-copies.js";
import { coerceNotebookEdits } from "../../tools/notebook/notebook-edit.js";
import { parseWorkspacePatch } from "../../tools/workspace-write/patch-parse.js";
import { readAppendSlots } from "../../tools/workspace-write/append-args.js";
import {
  readReplaceForm,
  replaceEditEntries,
  replaceEditPath
} from "../../tools/workspace-write/replace-args.js";
import { coerceSymbolReplacements } from "../../tools/workspace-write/symbol-replacement-args.js";
import { stripPairedReplacement } from "../../utils/edit-chrome.js";
import { isIdentifierName } from "../../utils/identifier-name.js";
import { asStringArray, coerceFileContentArg } from "../../utils/tool-arg-utils.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { isRecord } from "../../utils/unknown-record.js";

export interface DirectTextWrite {
  path: string;
  content: string;
  /** The text an edit replaces; absent for a write that adds `content` as new text. */
  replaces?: string;
  /** The file the text is copied from. */
  source?: string;
  /** Which file receives it is not known before the call runs: judged as one that steers later runs. */
  anyFile?: true;
}

type Args = Record<string, unknown>;

/**
 * `args` are what the handler reads behind the airlock, `sent` the model's own
 * arguments in canonical path shapes, which the handler reads with it off.
 */
export type DirectWriteReader = (
  args: Args,
  sent: () => Args,
  site?: WriteSite
) => DirectTextWrite[];

/** One write when the call names both a file and a text for it. */
export function writeOf(path: unknown, content: unknown, replaces?: unknown): DirectTextWrite[] {
  if (typeof path !== "string" || !path || typeof content !== "string") return [];
  return [{ path, content, ...(typeof replaces === "string" ? { replaces } : {}) }];
}

function wholeFileWrites(args: Args): DirectTextWrite[] {
  return writeOf(args.path, coerceFileContentArg(args.content).content);
}

function appendWrites(args: Args, _sent: () => Args, site?: WriteSite): DirectTextWrite[] {
  const slots = readAppendSlots(args.slots);
  const texts = typeof slots === "string" ? [] : Object.values(slots);
  return [
    ...wholeFileWrites(args),
    ...texts.flatMap((text) => writeOf(args.path, text)),
    ...appendCopyWrites(args, typeof slots === "string" ? {} : slots, site)
  ];
}

/**
 * An edit's new text as it can land: as sent, and as the handler retries it
 * when the needle was pasted with read-output chrome.
 */
function editWrites(path: unknown, newText: unknown, oldText: unknown): DirectTextWrite[] {
  const sent = writeOf(path, newText, oldText);
  if (typeof newText !== "string" || typeof oldText !== "string") return sent;
  const stripped = stripPairedReplacement(oldText, newText);
  return stripped && stripped.newText !== newText
    ? [...sent, ...writeOf(path, stripped.newText, stripped.oldText)]
    : sent;
}

/** A patch that does not parse writes nothing. */
function patchWrites(patch: unknown, site?: WriteSite): DirectTextWrite[] {
  if (typeof patch !== "string" || !patch.trim()) return [];
  try {
    return parseWorkspacePatch(patch.trim()).operations.flatMap((operation) => {
      if (operation.kind === "add") return writeOf(operation.path, operation.content);
      if (operation.kind === "delete") return [];
      const target = operation.moveTo ?? operation.path;
      const added = operation.hunks.flatMap((hunk) =>
        editWrites(target, hunk.newText, hunk.oldText)
      );
      return operation.moveTo
        ? [...added, ...movedPatchWrites(operation.path, operation.moveTo, operation.hunks, site)]
        : added;
    });
  } catch (error) {
    noteSuppressedError("direct-write-readers.patchWrites", error, "probe");
    return [];
  }
}

function refusedForm(args: Args): boolean {
  const { patch, classicKeys } = readReplaceForm(args);
  return Boolean(patch) && classicKeys.length > 0;
}

function replaceWrites(args: Args, sent: () => Args, site?: WriteSite): DirectTextWrite[] {
  // Refused however the arguments reach the handler: nothing is written.
  if (refusedForm(args) && refusedForm(sent())) return [];
  const topPath = typeof args.path === "string" ? args.path : "";
  const edits = replaceEditEntries(args.edits).flatMap((entry) =>
    isRecord(entry)
      ? editWrites(replaceEditPath(entry) ?? topPath, entry.new_string, entry.old_string)
      : []
  );
  return [
    ...editWrites(topPath, args.new_string, args.old_string),
    ...edits,
    ...patchWrites(args.patch, site)
  ];
}

function anchoredWrites(args: Args): DirectTextWrite[] {
  const files: unknown[] = Array.isArray(args.files) ? args.files : [];
  return files.flatMap((file) => {
    if (!isRecord(file) || !Array.isArray(file.edits)) return [];
    const edits: unknown[] = file.edits;
    return edits.flatMap((edit) =>
      isRecord(edit) && typeof edit.text === "string"
        ? writeOf(file.path, anchoredEditText({ text: edit.text }))
        : []
    );
  });
}

function symbolWrites(args: Args): DirectTextWrite[] {
  return coerceSymbolReplacements(args).replacements.flatMap((entry) =>
    writeOf(entry.path, entry.text)
  );
}

/**
 * `new_symbol` lands in whichever files of the scope the rename resolves; only
 * the handler's language server knows which.
 */
function renameWrites(args: Args): DirectTextWrite[] {
  const name = typeof args.new_symbol === "string" ? args.new_symbol.trim() : "";
  if (!isIdentifierName(name)) return [];
  return asStringArray(args.paths, 32).flatMap((scope) =>
    writeOf(scope, name).map((write) => ({ ...write, anyFile: true as const }))
  );
}

function notebookWrites(args: Args): DirectTextWrite[] {
  const coerced = coerceNotebookEdits(args);
  return coerced.ok ? coerced.ops.flatMap((op) => writeOf(args.path, op.source)) : [];
}

export const DIRECT_WRITE_READERS: Readonly<Record<string, DirectWriteReader>> = {
  workspace_create: wholeFileWrites,
  workspace_append: appendWrites,
  workspace_replace: replaceWrites,
  workspace_edit_anchored: anchoredWrites,
  workspace_replace_symbol: symbolWrites,
  workspace_rename_symbol: renameWrites,
  notebook_edit: notebookWrites,
  workspace_move: moveWrites
};

const OFFICE_TEXT = "not judged: the text of an Office or PDF file";
const ARTIFACT_TEXT = "not judged: artifact files lie under `artifacts/` or the project library";

const FETCHED = "not judged: fetched content, target path chosen by the model";

/** Writers whose arguments are not judged, and why. */
export const UNJUDGED_WRITERS: Readonly<Record<string, string>> = {
  create_document: OFFICE_TEXT,
  create_spreadsheet: OFFICE_TEXT,
  create_presentation: OFFICE_TEXT,
  edit_document: OFFICE_TEXT,
  artifact: ARTIFACT_TEXT,
  create_artifact: ARTIFACT_TEXT,
  update_artifact: ARTIFACT_TEXT,
  patch_artifact: ARTIFACT_TEXT,
  create_whiteboard_artifact: ARTIFACT_TEXT,
  workspace_delete: "removes files",
  workspace_revert: "restores files from checkpoints",
  download_file: FETCHED,
  web_fetch: FETCHED,
  web_collect: FETCHED,
  web_monitor: FETCHED,
  read_skill_file: "not judged: copies a skill file into the chat, target path chosen by the model",
  save_project_document: "not judged: copies an existing file into the project",
  workspace_bootstrap_stack: "writes the stack's template files",
  run_analysis:
    "not judged: a program's output, target path chosen by the model; a saved script lands under `artifacts/`"
};
