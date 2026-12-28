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
import { findSimilarFiles } from "../workspace-read/utils.js";
import { applyPatchHunks } from "./patch-hunks.js";
import {
  parseWorkspacePatch,
  patchError,
  type ParsedWorkspacePatch,
  type PatchHunk
} from "./patch-parse.js";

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

/** Every path the patch names, sandbox-checked for write; one file under two spellings is a conflict. */
function resolvePatchPaths(
  parsed: ParsedWorkspacePatch,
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
  parsed: ParsedWorkspacePatch,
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
  const applied = applyPatchHunks(file.text, hunks);
  if (!applied.ok) {
    throw hunkFailure(source, applied.index, hunks[applied.index]!, applied.result, offered);
  }
  return encodeEditable(await checkedText(target, applied.content, file.text, notes), file.codec);
}

/** Apply every operation in memory: the file contents the transaction would leave (null = deleted). */
async function planPatchContents(
  parsed: ParsedWorkspacePatch,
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

/** The whole transaction computed in memory: each named file's bytes now and after (null = absent). */
export async function planWorkspacePatch(raw: string, options: ApplyWorkspacePatchOptions) {
  const parsed = parseWorkspacePatch(raw);
  const mapPath = options.mapPath ?? ((value: string) => value);
  const absByLogical = resolvePatchPaths(parsed, options, mapPath);
  const originals = await readPatchOriginals(parsed, absByLogical, options, mapPath);
  const notes: PatchWriteNotes = { warnings: [], issues: [], storedDiffers: [] };
  const desired = await planPatchContents(parsed, originals, absByLogical, options, mapPath, notes);
  return { absByLogical, originals, desired, notes };
}

/** Validate the whole transaction, then commit it with rollback on commit failure. */
export async function applyWorkspacePatch(
  raw: string,
  options: ApplyWorkspacePatchOptions
): Promise<AppliedWorkspacePatch> {
  const { absByLogical, originals, desired, notes } = await planWorkspacePatch(raw, options);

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
