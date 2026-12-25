import { readFile as readFileAsync } from "node:fs/promises";
import { commitPreparedTransaction } from "./batch.js";
import { NO_CHANGE_NOTE, countLineChanges } from "./diff-preview.js";
import { ensureEditable, recordWritten } from "./edit-preflight.js";
import { FileLock, type ReadStateTracker } from "../../workspace/guards.js";
import { canonicalizeFsPath } from "../../utils/path-identity.js";
import type { OfferedTools } from "../tool-result/tool-diagnostic-envelope.js";
import { buildReplaceDiagnosticError } from "./replace-diagnostic-error.js";
import { cascadeReplace } from "../../utils/replacers.js";
import { assertJsonAppendAllowed, assessWriteStructure } from "./structural-validation.js";
import { encodeEditable, readTextFile } from "../../utils/text-file-codec.js";
import { prepareWriteContent, storedDiffersField } from "./write-content.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

export interface FileEdit {
  oldText: string;
  newText: string;
  replaceAll?: boolean;
}

export interface FileEditBatch {
  relativePath: string;
  edits: FileEdit[];
}

export interface ReplaceAcrossFilesResult {
  success: true;
  files: Array<{
    path: string;
    additions: number;
    deletions: number;
    edits_applied: number;
    strategy?: string;
    /** The file is byte-identical after the edit; `warning` says so. */
    unchanged?: true;
    warning?: string;
    stored_differs?: string[];
  }>;
  edits_requested: number;
  edits_applied: number;
}

/** What a replace needs from its host: path resolution and the read record. */
export interface ReplaceAcrossFilesHost {
  resolvePath(relativePath: string): string;
  tracker: ReadStateTracker | undefined;
  offered?: OfferedTools;
}

interface PreparedFile {
  relativePath: string;
  absPath: string;
  oldContent: string;
  newContent: string;
  /** The file's bytes before the edit and the bytes the edit writes. */
  oldBytes: Buffer;
  newBytes: Buffer;
  strategies: string[];
  edits: FileEdit[];
  structure: { warning?: string; issues: string[] };
  storedDiffers: string[];
}

/** Run one file's edits in memory, in order (later edits see earlier ones). */
async function prepareFile(
  host: ReplaceAcrossFilesHost,
  batch: FileEditBatch
): Promise<PreparedFile> {
  assertJsonAppendAllowed(batch.relativePath, "", host.offered);
  const absPath = host.resolvePath(batch.relativePath);
  await ensureEditable(host.tracker, absPath, batch.relativePath);

  const file = await readTextFile(absPath);
  const oldContent = file.text;
  let content = oldContent;
  const strategies: string[] = [];

  for (const [index, edit] of batch.edits.entries()) {
    const result = cascadeReplace(content, edit.oldText, edit.newText, undefined, {
      replaceAll: edit.replaceAll === true
    });
    if (!result.ok) {
      const label =
        result.kind === "ambiguous"
          ? `ambiguous old_string in ${batch.relativePath}`
          : `old_string not found in ${batch.relativePath}`;
      throw buildReplaceDiagnosticError({
        relativePath: batch.relativePath,
        label: `workspace_replace failed at edits[${index}] (${batch.relativePath}): ${label}`,
        kind: result.kind === "ambiguous" ? "ambiguous_match" : "match_miss",
        oldString: edit.oldText,
        diagnosis: result.diagnosis,
        preview: result.preview,
        ...(result.suggestedOldString !== undefined
          ? { suggestedOldString: result.suggestedOldString }
          : {}),
        ...(result.mismatch ? { mismatch: result.mismatch } : {}),
        ...(host.offered ? { offered: host.offered } : {}),
        failedIndex: index,
        editsRequested: batch.edits.length
      });
    }
    content = result.content;
    strategies.push(result.strategy);
  }

  const preparedWrite = prepareWriteContent(batch.relativePath, content, oldContent);
  const structure = await assessWriteStructure(
    batch.relativePath,
    oldContent,
    preparedWrite.content,
    "replace"
  );
  return {
    relativePath: batch.relativePath,
    absPath,
    oldContent,
    newContent: preparedWrite.content,
    oldBytes: file.bytes,
    newBytes: encodeEditable(preparedWrite.content, file.codec),
    strategies,
    edits: batch.edits,
    structure,
    storedDiffers: preparedWrite.storedDiffers
  };
}

/** Write every changed file in one transaction, then record them as read. */
async function commitPrepared(
  tracker: ReadStateTracker | undefined,
  prepared: PreparedFile[]
): Promise<ReplaceAcrossFilesResult> {
  const files: ReplaceAcrossFilesResult["files"] = [];
  let editsRequested = 0;
  let editsApplied = 0;

  await commitPreparedTransaction(
    prepared
      .filter((item) => item.newContent !== item.oldContent)
      .map((item) => ({
        absPath: item.absPath,
        content: item.newBytes,
        original: item.oldBytes
      }))
  );

  for (const item of prepared) {
    await recordWritten(tracker, item.absPath);
    const stats = countLineChanges(item.oldContent, item.newContent);
    const unchanged = item.oldContent === item.newContent;
    editsRequested += item.edits.length;
    if (!unchanged) editsApplied += item.edits.length;
    files.push({
      path: item.relativePath,
      additions: stats.additions,
      deletions: stats.deletions,
      edits_applied: unchanged ? 0 : item.edits.length,
      strategy: item.strategies.join("+"),
      ...storedDiffersField(item.storedDiffers),
      ...(unchanged ? { unchanged: true as const, warning: NO_CHANGE_NOTE } : {})
    });
  }

  return {
    success: true,
    files,
    edits_requested: editsRequested,
    edits_applied: editsApplied
  };
}

/** Edit batches naming one file under different spellings become one batch, edits in order. */
function mergeBatchesByFile(
  host: ReplaceAcrossFilesHost,
  batches: FileEditBatch[]
): FileEditBatch[] {
  const byIdentity = new Map<string, FileEditBatch>();
  for (const batch of batches) {
    const { key } = canonicalizeFsPath(host.resolvePath(batch.relativePath));
    const known = byIdentity.get(key);
    if (known) known.edits.push(...batch.edits);
    else byIdentity.set(key, { relativePath: batch.relativePath, edits: [...batch.edits] });
  }
  return [...byIdentity.values()];
}

/** The lock is held and the bytes must still be the ones the edits were computed against. */
async function assertUnchangedSincePrepare(prepared: PreparedFile[]): Promise<void> {
  for (const item of prepared) {
    const current = await readFileAsync(item.absPath).catch((error: unknown) => {
      noteSuppressedError("replace-across-files.assertUnchangedSincePrepare", error, "probe");
      return null;
    });
    if (!current?.equals(item.oldBytes)) {
      throw new Error(
        `workspace_replace conflict before commit: ${item.relativePath} changed while the edits were prepared. Re-read the file and retry.`
      );
    }
  }
}

/**
 * Apply batched search/replace edits across multiple files in one tool call.
 *
 * Validates every file in memory first; only writes when all files match.
 * Cross-file coordinated refactors and same-file replaceMany are atomic.
 */
export async function replaceManyAcrossFiles(
  host: ReplaceAcrossFilesHost,
  batches: FileEditBatch[]
): Promise<ReplaceAcrossFilesResult> {
  if (batches.length === 0) {
    throw new Error("workspace_replace failed: edits array is empty");
  }

  const prepared: PreparedFile[] = [];
  for (const batch of mergeBatchesByFile(host, batches)) {
    prepared.push(await prepareFile(host, batch));
  }

  return FileLock.withLocks(
    prepared.map((item) => item.absPath),
    async () => {
      await assertUnchangedSincePrepare(prepared);
      return commitPrepared(host.tracker, prepared);
    }
  );
}
