import { readFile, stat } from "node:fs/promises";

import { commitPreparedTransaction } from "./batch.js";
import { recordWritten } from "./edit-preflight.js";
import { assessWriteStructure } from "./structural-validation.js";
import { decodeEditable, encodeEditable } from "../../utils/text-file-codec.js";
import { prepareWriteContent, storedDiffersField } from "./write-content.js";
import { FileLock, type ReadStateTracker, validateSandbox } from "../../workspace/guards.js";
import { canonicalizeFsPath } from "../../utils/path-identity.js";
import { buildReplaceDiagnosticError } from "./replace-diagnostic-error.js";
import { cascadeReplace } from "../../utils/replacers.js";
import type { OfferedTools } from "../tool-result/tool-diagnostic-envelope.js";
import { truncate } from "../../utils/text-utils.js";
import { findSimilarFiles } from "../workspace-read/utils.js";

interface PatchHunk {
  oldText: string;
  newText: string;
}

export type WorkspacePatchOperation =
  | { kind: "add"; path: string; content: string }
  | { kind: "delete"; path: string }
  | { kind: "update"; path: string; hunks: PatchHunk[]; moveTo?: string };

export interface ParsedWorkspacePatch {
  operations: WorkspacePatchOperation[];
}

const BEGIN = "*** Begin Patch";
const END = "*** End Patch";
const OP_HEADER_RE = /^\*\*\* (Add|Delete|Update) File:\s*(.+)$/;
const MOVE_RE = /^\*\*\* Move to:\s*(.+)$/;

const OPERATION_FORMS =
  "`*** Add File: <path>` (+ content lines), `*** Delete File: <path>`, or `*** Update File: <path>` followed by `@@` hunks";

/** Longest offending line quoted back to the model. @provenance design */
const QUOTED_LINE_CHARS = 120;

/**
 * The one shape of a patch failure: what is wrong, where (path, 1-based patch
 * line or hunk), the offending text, and the form that is accepted.
 */
function patchError(
  problem: string,
  where: { path?: string; line?: number; hunk?: number; text?: string; expected?: string }
): Error {
  const at = [
    where.path !== undefined ? `file ${where.path}` : "",
    where.hunk !== undefined ? `hunk ${where.hunk}` : "",
    where.line !== undefined ? `patch line ${where.line}` : ""
  ].filter(Boolean);
  const quoted = where.text !== undefined ? `: "${truncate(where.text, QUOTED_LINE_CHARS)}"` : "";
  return new Error(
    `workspace_replace patch ${problem}${at.length ? ` (${at.join(", ")}${quoted})` : ""}.` +
      (where.expected ? ` Expected: ${where.expected}.` : "")
  );
}

function cleanPatchPath(value: string, line: number, raw: string): string {
  const cleaned = value.trim().replace(/^['"]|['"]$/g, "");
  if (!cleaned) {
    throw patchError("contains an empty path", {
      line,
      text: raw,
      expected: "a file path after the colon"
    });
  }
  return cleaned;
}

/** `firstLine`: 1-based patch line of `lines[0]`, so every failure can name its line. */
function parseUpdateBody(
  lines: string[],
  firstLine: number,
  path: string
): { hunks: PatchHunk[]; moveTo?: string } {
  let moveTo: string | undefined;
  const body: Array<{ text: string; line: number }> = [];
  for (const [offset, line] of lines.entries()) {
    const move = MOVE_RE.exec(line);
    if (move?.[1]) {
      if (moveTo) {
        throw patchError("has more than one Move to directive", {
          path,
          line: firstLine + offset,
          text: line,
          expected: "at most one `*** Move to: <path>` per update"
        });
      }
      moveTo = cleanPatchPath(move[1], firstLine + offset, line);
      continue;
    }
    body.push({ text: line, line: firstLine + offset });
  }

  const hunkGroups: Array<{ lines: string[]; line: number }> = [];
  let current: { lines: string[]; line: number } | null = null;
  for (const { text, line } of body) {
    if (text.startsWith("@@")) {
      current = { lines: [], line };
      hunkGroups.push(current);
      continue;
    }
    if (!current) {
      if (text.trim()) {
        throw patchError("update content must start with @@", {
          path,
          line,
          text,
          expected: "an `@@` line before the first context, `-` or `+` line"
        });
      }
      continue;
    }
    current.lines.push(text);
  }

  const hunks = hunkGroups.map((group, hunkIndex) => {
    const oldLines: string[] = [];
    const newLines: string[] = [];
    for (const line of group.lines) {
      if (line === "\\ No newline at end of file") continue;
      if (line.startsWith("+")) newLines.push(line.slice(1));
      else if (line.startsWith("-")) oldLines.push(line.slice(1));
      else {
        const context = line.startsWith(" ") ? line.slice(1) : line;
        oldLines.push(context);
        newLines.push(context);
      }
    }
    const oldText = oldLines.join("\n");
    const newText = newLines.join("\n");
    if (!oldText) {
      throw patchError("update hunk has nothing to match", {
        path,
        hunk: hunkIndex + 1,
        line: group.line,
        expected: "at least one context (space-prefixed) or `-` removed line after `@@`"
      });
    }
    return { oldText, newText };
  });

  if (hunks.length === 0 && !moveTo) {
    throw patchError("update needs at least one @@ hunk or a Move to", {
      path,
      line: firstLine - 1,
      expected: "`@@` then context / `-` / `+` lines, or `*** Move to: <path>`"
    });
  }
  return { hunks, ...(moveTo ? { moveTo } : {}) };
}

/** Whether a patch text names at least one file operation; a bare envelope or header stub carries no edit. */
export function patchNamesAFile(raw: string): boolean {
  return raw.split(/\r?\n/).some((line) => OP_HEADER_RE.test(line));
}

/** Parse the deterministic Begin/End Patch envelope without touching disk. */
export function parseWorkspacePatch(raw: string): ParsedWorkspacePatch {
  const lines = raw.trimEnd().replace(/\r\n?/g, "\n").split("\n");
  if (lines[0]?.trim() !== BEGIN || lines.at(-1)?.trim() !== END) {
    throw patchError(`must start with "${BEGIN}" and end with "${END}"`, {
      line: lines[0]?.trim() !== BEGIN ? 1 : lines.length,
      text: lines[0]?.trim() !== BEGIN ? (lines[0] ?? "") : (lines.at(-1) ?? ""),
      expected: `first line "${BEGIN}", last line "${END}"`
    });
  }

  const operations: WorkspacePatchOperation[] = [];
  let index = 1;
  while (index < lines.length - 1) {
    if (!lines[index]?.trim()) {
      index += 1;
      continue;
    }
    const header = OP_HEADER_RE.exec(lines[index] ?? "");
    if (!header?.[1] || !header[2]) {
      throw patchError("has an invalid operation header", {
        line: index + 1,
        text: lines[index] ?? "",
        expected: OPERATION_FORMS
      });
    }
    const kind = header[1].toLowerCase() as "add" | "delete" | "update";
    const target = cleanPatchPath(header[2], index + 1, lines[index] ?? "");
    index += 1;
    const bodyStart = index + 1;
    const body: string[] = [];
    while (index < lines.length - 1 && !OP_HEADER_RE.test(lines[index] ?? "")) {
      body.push(lines[index] ?? "");
      index += 1;
    }

    if (kind === "add") {
      const invalid = body.findIndex((line) => line.length > 0 && !line.startsWith("+"));
      if (invalid >= 0) {
        throw patchError("add lines must start with +", {
          path: target,
          line: bodyStart + invalid,
          text: body[invalid] ?? "",
          expected: "every content line of an Add File prefixed with `+`"
        });
      }
      operations.push({
        kind,
        path: target,
        content: body.map((line) => (line.startsWith("+") ? line.slice(1) : line)).join("\n")
      });
      continue;
    }
    if (kind === "delete") {
      if (body.some((line) => line.trim())) {
        const stray = body.findIndex((line) => line.trim());
        throw patchError("delete must not contain body lines", {
          path: target,
          line: bodyStart + stray,
          text: body[stray] ?? "",
          expected: "`*** Delete File: <path>` alone; use Update File to change content"
        });
      }
      operations.push({ kind, path: target });
      continue;
    }
    operations.push({ kind, path: target, ...parseUpdateBody(body, bodyStart, target) });
  }
  if (operations.length === 0) {
    throw patchError("contains no operations", { expected: OPERATION_FORMS });
  }
  return { operations };
}

export function workspacePatchPaths(parsed: ParsedWorkspacePatch): string[] {
  const paths: string[] = [];
  for (const operation of parsed.operations) {
    paths.push(operation.path);
    if (operation.kind === "update" && operation.moveTo) paths.push(operation.moveTo);
  }
  return [...new Set(paths)];
}

async function exists(absPath: string): Promise<boolean> {
  try {
    await stat(absPath);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}

export interface ApplyWorkspacePatchOptions {
  workspaceRoot: string;
  extraRoots?: string[];
  tracker?: ReadStateTracker;
  mapPath?: (patchPath: string) => string;
  /** Tools this request offers; the failed-hunk next actions name only these. */
  offered?: OfferedTools;
}

/** A source that does not exist: name the closest existing file so the path typo is one retry. */
async function missingSourceError(
  workspaceRoot: string,
  source: string,
  absPath: string,
  kind: "update" | "delete"
): Promise<Error> {
  const similar = await findSimilarFiles(workspaceRoot, absPath);
  return patchError(`${kind} source does not exist`, {
    path: source,
    expected:
      `an existing path${similar.length > 0 ? ` — did you mean ${similar.join(", ")}?` : ""}` +
      (kind === "update" ? ` (to create a new file use \`*** Add File: ${source}\`)` : "")
  });
}

/** A hunk the cascade could not place, in the same envelope a single-file replace fails with. */
function hunkFailure(
  source: string,
  hunkIndex: number,
  hunk: PatchHunk,
  result: Extract<ReturnType<typeof cascadeReplace>, { ok: false }>,
  offered: OfferedTools
): Error {
  const what = result.kind === "ambiguous" ? "matched more than once" : "did not match";
  return buildReplaceDiagnosticError({
    relativePath: source,
    label: `workspace_replace patch failed: hunk ${hunkIndex + 1} ${what} in ${source}; nothing was written`,
    kind: result.kind === "ambiguous" ? "ambiguous_match" : "match_miss",
    oldString: hunk.oldText,
    diagnosis: result.diagnosis,
    preview: result.preview,
    failedHunk: hunkIndex + 1,
    ...(result.suggestedOldString !== undefined
      ? { suggestedOldString: result.suggestedOldString }
      : {}),
    ...(result.mismatch ? { mismatch: result.mismatch } : {}),
    ...(result.kind === "ambiguous"
      ? {
          remedies: {
            nextAction: "targeted_workspace_read" as const,
            alternateActions: ["add context lines to the hunk until it matches exactly once"]
          }
        }
      : {}),
    offered
  });
}

type ParsedPatch = ReturnType<typeof parseWorkspacePatch>;

/** Every path the patch names, sandbox-checked for write; one file under two spellings is a conflict. */
function resolvePatchPaths(
  parsed: ParsedPatch,
  options: ApplyWorkspacePatchOptions,
  mapPath: (value: string) => string
): Map<string, string> {
  const declaredPaths = parsed.operations.flatMap((operation) => [
    operation.path,
    ...(operation.kind === "update" && operation.moveTo ? [operation.moveTo] : [])
  ]);
  const absByLogical = new Map<string, string>();
  const identities = new Set<string>();
  for (const logicalPath of declaredPaths.map(mapPath)) {
    const absPath = validateSandbox(options.workspaceRoot, logicalPath, options.extraRoots, {
      access: "write"
    });
    const { key } = canonicalizeFsPath(absPath);
    if (identities.has(key)) {
      throw patchError("names one file twice (duplicate or conflicting paths)", {
        path: logicalPath,
        expected: "one operation per file; fold the hunks into a single Update File"
      });
    }
    identities.add(key);
    absByLogical.set(logicalPath, absPath);
  }
  return absByLogical;
}

const sameBytes = (a: Buffer | null, b: Buffer | null): boolean =>
  a === null || b === null ? a === b : a.equals(b);

/** The current bytes of every named file (null when absent). */
async function readPatchOriginals(
  parsed: ParsedPatch,
  absByLogical: Map<string, string>,
  options: ApplyWorkspacePatchOptions,
  mapPath: (value: string) => string
): Promise<Map<string, Buffer | null>> {
  const deletedPaths = new Set(
    parsed.operations
      .filter((operation) => operation.kind === "delete")
      .map((op) => mapPath(op.path))
  );
  const originals = new Map<string, Buffer | null>();
  for (const [logicalPath, absPath] of absByLogical) {
    // Hunks match the file's current bytes; only a delete acts on content it never compared.
    if (deletedPaths.has(logicalPath) && options.tracker?.isExternallyModified(absPath)) {
      throw new Error(
        `Safety Guard: File "${logicalPath}" was modified outside the agent. Call workspace_read before deleting.`
      );
    }
    originals.set(logicalPath, (await exists(absPath)) ? await readFile(absPath) : null);
  }
  return originals;
}

/** What the write checks found, over every file of one patch. */
interface PatchWriteNotes {
  warnings: string[];
  issues: string[];
  storedDiffers: string[];
}

/** The same preflight a create or replace runs on the text it is about to store. */
async function checkedText(
  target: string,
  content: string,
  before: string | undefined,
  notes: PatchWriteNotes
): Promise<string> {
  const prepared = prepareWriteContent(target, content, before);
  const structure = await assessWriteStructure(
    target,
    before,
    prepared.content,
    before === undefined ? "create" : "replace"
  );
  if (structure.warning) notes.warnings.push(structure.warning);
  notes.issues.push(...structure.issues.map((issue) => `${target}: ${issue}`));
  notes.storedDiffers.push(...prepared.storedDiffers.map((note) => `${target}: ${note}`));
  return prepared.content;
}

/** The file's bytes after its hunks, in the encoding it already has. */
async function applyHunks(
  source: string,
  target: string,
  before: Buffer,
  hunks: PatchHunk[],
  offered: OfferedTools,
  notes: PatchWriteNotes
): Promise<Buffer> {
  // A pure move carries the bytes over untouched, whatever they hold.
  if (hunks.length === 0) return before;
  const file = decodeEditable(before);
  let content = file.text;
  for (const [hunkIndex, hunk] of hunks.entries()) {
    const result = cascadeReplace(content, hunk.oldText, hunk.newText);
    if (!result.ok) throw hunkFailure(source, hunkIndex, hunk, result, offered);
    content = result.content;
  }
  return encodeEditable(await checkedText(target, content, file.text, notes), file.codec);
}

/** Apply every operation in memory: the file contents the transaction would leave (null = deleted). */
async function planPatchContents(
  parsed: ParsedPatch,
  originals: Map<string, Buffer | null>,
  absByLogical: Map<string, string>,
  options: ApplyWorkspacePatchOptions,
  mapPath: (value: string) => string,
  notes: PatchWriteNotes
): Promise<Map<string, Buffer | null>> {
  const desired = new Map(originals);
  for (const operation of parsed.operations) {
    const source = mapPath(operation.path);
    const before = desired.get(source) ?? null;
    if (operation.kind === "add") {
      if (before !== null) {
        throw patchError("add target already exists", {
          path: source,
          expected: `\`*** Update File: ${source}\` with @@ hunks to change it`
        });
      }
      const lines = operation.content;
      const ended = lines === "" || lines.endsWith("\n") ? lines : `${lines}\n`;
      const text = await checkedText(source, ended, undefined, notes);
      desired.set(source, Buffer.from(text, "utf8"));
      continue;
    }
    if (before === null) {
      throw await missingSourceError(
        options.workspaceRoot,
        source,
        absByLogical.get(source)!,
        operation.kind
      );
    }
    if (operation.kind === "delete") {
      desired.set(source, null);
      continue;
    }
    const content = await applyHunks(
      source,
      operation.moveTo ? mapPath(operation.moveTo) : source,
      before,
      operation.hunks,
      options.offered,
      notes
    );
    if (operation.moveTo) {
      const destination = mapPath(operation.moveTo);
      if ((desired.get(destination) ?? null) !== null) {
        throw patchError("move target already exists", {
          path: destination,
          expected: "a Move to path that does not exist yet"
        });
      }
      desired.set(source, null);
      desired.set(destination, content);
    } else {
      desired.set(source, content);
    }
  }
  return desired;
}

export interface AppliedWorkspacePatch {
  success: true;
  mode: "patch";
  writtenPaths: string[];
  warning?: string;
  structure_issues?: string[];
  stored_differs?: string[];
}

/** Validate the whole transaction, then commit it with rollback on commit failure. */
export async function applyWorkspacePatch(
  raw: string,
  options: ApplyWorkspacePatchOptions
): Promise<AppliedWorkspacePatch> {
  const parsed = parseWorkspacePatch(raw);
  const mapPath = options.mapPath ?? ((value: string) => value);
  const absByLogical = resolvePatchPaths(parsed, options, mapPath);
  const originals = await readPatchOriginals(parsed, absByLogical, options, mapPath);
  const notes: PatchWriteNotes = { warnings: [], issues: [], storedDiffers: [] };
  const desired = await planPatchContents(parsed, originals, absByLogical, options, mapPath, notes);

  const changed = [...desired.keys()].filter((logicalPath) => {
    return !sameBytes(desired.get(logicalPath) ?? null, originals.get(logicalPath) ?? null);
  });
  const lockPaths = changed.map((logicalPath) => absByLogical.get(logicalPath)!);
  return FileLock.withLocks(lockPaths, async () => {
    for (const logicalPath of changed) {
      const absPath = absByLogical.get(logicalPath)!;
      const current = (await exists(absPath)) ? await readFile(absPath) : null;
      if (!sameBytes(current, originals.get(logicalPath) ?? null)) {
        throw patchError("conflict before commit: the file changed while the patch was prepared", {
          path: logicalPath,
          expected: "re-read the file, then send the patch again"
        });
      }
    }

    await commitPreparedTransaction(
      changed.map((logicalPath) => ({
        absPath: absByLogical.get(logicalPath)!,
        content: desired.get(logicalPath) ?? null,
        original: originals.get(logicalPath) ?? null
      }))
    );

    if (options.tracker) {
      for (const logicalPath of changed) {
        const absPath = absByLogical.get(logicalPath)!;
        if ((desired.get(logicalPath) ?? null) === null) {
          options.tracker.clearExternalModification(absPath);
        } else await recordWritten(options.tracker, absPath);
      }
    }
    return {
      success: true as const,
      mode: "patch" as const,
      writtenPaths: changed,
      ...(notes.warnings.length > 0 ? { warning: notes.warnings.join(" ") } : {}),
      ...(notes.issues.length > 0 ? { structure_issues: notes.issues } : {}),
      ...storedDiffersField(notes.storedDiffers)
    };
  });
}
