/**
 * One full pass of the index: walk the sources, read every candidate (each file
 * is searchable once committed) and let the vector backfill drain beside it.
 */

import path from "node:path";
import type { DatabaseSync } from "node:sqlite";

import { unknownErrorMessage } from "../utils/unknown-error.js";
import { toFolderIndexBudget, type KnowledgeBudgetMonitor } from "./project-knowledge-budget.js";
import type { KnowledgeEmbedBackfill } from "./project-knowledge-embed-backfill.js";
import {
  DEFAULT_MAX_DEPTH,
  DEFAULT_MAX_FILE_BYTES,
  DEFAULT_MAX_FILES
} from "./project-knowledge-helpers.js";
import type { KnowledgeSyncOptions } from "./project-knowledge-index-types.js";
import { reclaimFreePages } from "./project-knowledge-storage.js";
import type { ProjectKnowledgeSyncEngine } from "./project-knowledge-sync.js";
import type { ProjectKnowledgeSource } from "./project-knowledge-types.js";
import { walkKnowledgeSources } from "./project-knowledge-walk.js";

export interface KnowledgeSyncParts {
  db: DatabaseSync;
  syncEngine: ProjectKnowledgeSyncEngine;
  backfill: KnowledgeEmbedBackfill;
  budget: KnowledgeBudgetMonitor;
  embeddingsEnabled: boolean;
}

/**
 * `waitForVectors: false` returns once every file is readable; the backfill
 * continues and finishes the progress itself. A pass that throws finishes it too,
 * once the vectors it queued are done.
 */
export async function runKnowledgeSyncPass(
  parts: KnowledgeSyncParts,
  sources: ProjectKnowledgeSource[],
  options: KnowledgeSyncOptions
): Promise<void> {
  try {
    await indexAndSettle(parts, sources, options);
  } catch (error) {
    void settleKnowledgeVectors(parts.backfill, false, () =>
      options.progress?.finish(unknownErrorMessage(error))
    );
    throw error;
  }
}

async function indexAndSettle(
  { db, syncEngine, backfill, budget, embeddingsEnabled }: KnowledgeSyncParts,
  sources: ProjectKnowledgeSource[],
  options: KnowledgeSyncOptions
): Promise<void> {
  const maxFiles = options.maxFiles ?? DEFAULT_MAX_FILES;
  const maxDepth = options.maxDepth ?? DEFAULT_MAX_DEPTH;
  const maxFileBytes = options.maxFileBytes ?? DEFAULT_MAX_FILE_BYTES;
  budget.useOverrides(options.sizeBudget);
  options.progress?.beginScan();
  options.progress?.setBudget(toFolderIndexBudget(await budget.measure()));
  const walk = await walkKnowledgeSources(sources, { maxFiles, maxDepth, maxFileBytes });
  const { candidates } = walk;
  // Online-only files are still in the source: their rows are not stale.
  const presentPaths = new Set([
    ...candidates.map((candidate) => path.resolve(candidate.path)),
    ...walk.cloudOnlyPaths
  ]);
  options.progress?.endScan(candidates.length, {
    embeddings: embeddingsEnabled,
    skipped: walk.skipped,
    maxFiles
  });

  const closeProducer = backfill.openProducer({
    ...(options.progress ? { progress: options.progress } : {}),
    ...(options.control ? { control: options.control } : {})
  });
  try {
    const queue = [...candidates];
    while (queue.length > 0) {
      const priority = await options.control?.waitIfPaused();
      options.signal?.throwIfAborted();
      // Files a query or ref touched jump the queue.
      const index = priority?.size
        ? Math.max(
            0,
            queue.findIndex((c) => priority.has(path.resolve(c.path)))
          )
        : 0;
      const [candidate] = queue.splice(index, 1);
      options.progress?.fileStarted(candidate!.label);
      const outcome = await syncEngine.indexCandidate(candidate!, maxFileBytes);
      options.progress?.fileDone(candidate!.label, outcome);
      if (outcome.status === "indexed") backfill.notify();
      options.progress?.setBudget(toFolderIndexBudget(budget.check()));
    }
    syncEngine.deleteStaleFiles(presentPaths, sources);
  } finally {
    closeProducer();
  }
  reclaimFreePages(db);
  options.progress?.setBudget(toFolderIndexBudget(await budget.measure()));
  options.progress?.extractionDone();
  await settleKnowledgeVectors(backfill, options.waitForVectors, () => options.progress?.finish());
}

/** Waits for the backfill unless `wait` is false; either way `onDrained` runs when it has nothing left. */
export async function settleKnowledgeVectors(
  backfill: KnowledgeEmbedBackfill,
  wait: boolean | undefined,
  onDrained: () => void
): Promise<void> {
  const drained = backfill.drained().then(onDrained);
  if (wait !== false) {
    await drained;
    return;
  }
  drained.catch((error: unknown) => {
    console.error(`[project-knowledge] vector backfill failed: ${unknownErrorMessage(error)}`);
  });
}
