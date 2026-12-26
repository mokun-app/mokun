import { cascadeReplace, type ReplaceFailure } from "../../utils/replacers.js";
import { type ReplaceStrategy } from "../../utils/replace-strategies.js";
import { rm } from "node:fs/promises";
import { writeFileAtomicAsync } from "../../utils/atomic-write.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";

export interface ReplaceBatchEdit {
  oldText: string;
  newText: string;
  replaceAll?: boolean;
}

export type ReplaceBatchPlan =
  | {
      ok: true;
      content: string;
      strategies: ReplaceStrategy[];
      /** How many places each edit changed, index-aligned with `strategies`. */
      occurrences: number[];
      matchedIndices: number[];
      /** Some edit matched through a tolerant strategy or chrome stripping. */
      tolerant: boolean;
    }
  | {
      ok: false;
      failedIndex: number;
      failure: ReplaceFailure;
      matchedIndices: number[];
    };

/**
 * Validate and apply a same-file replacement batch entirely in memory.
 * Callers may commit the returned candidate once; failures never expose the
 * successful prefix to disk.
 */
export function planReplaceBatch(
  original: string,
  edits: readonly ReplaceBatchEdit[]
): ReplaceBatchPlan {
  let content = original;
  const strategies: ReplaceStrategy[] = [];
  const occurrences: number[] = [];
  const matchedIndices: number[] = [];
  let tolerant = false;

  for (const [index, edit] of edits.entries()) {
    const result = cascadeReplace(content, edit.oldText, edit.newText, undefined, {
      replaceAll: edit.replaceAll === true
    });
    if (!result.ok) {
      return { ok: false, failedIndex: index, failure: result, matchedIndices };
    }
    content = result.content;
    strategies.push(result.strategy);
    occurrences.push(result.occurrences);
    matchedIndices.push(index);
    if (result.editedRegion) tolerant = true;
  }

  return { ok: true, content, strategies, occurrences, matchedIndices, tolerant };
}

export interface PreparedFileCommit {
  absPath: string;
  content: Buffer | null;
  original: Buffer | null;
}

async function restorePreparedFile(absPath: string, content: Buffer | null): Promise<void> {
  if (content === null) {
    await rm(absPath, { force: true });
    return;
  }
  await writeFileAtomicAsync(absPath, content, { followSymlinks: true });
}

/** Commit a validated multi-file plan and restore every landed prefix on failure. */
export async function commitPreparedTransaction(
  entries: readonly PreparedFileCommit[]
): Promise<void> {
  const committed: PreparedFileCommit[] = [];
  try {
    for (const entry of entries) {
      await restorePreparedFile(entry.absPath, entry.content);
      committed.push(entry);
    }
  } catch (error) {
    const rollbackErrors: string[] = [];
    for (const entry of committed.reverse()) {
      try {
        await restorePreparedFile(entry.absPath, entry.original);
      } catch (rollbackError) {
        rollbackErrors.push(`${entry.absPath}: ${unknownErrorMessage(rollbackError)}`);
      }
    }
    if (rollbackErrors.length > 0) {
      throw new Error(
        `workspace transaction commit failed and rollback was incomplete: ${rollbackErrors.join("; ")}`
      );
    }
    throw error;
  }
}
