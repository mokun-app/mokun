/**
 * Runs the schema migration off the event loop and always leaves an index
 * that opens:
 *
 *   1. a worker thread with its own connection (the normal case);
 *   2. the same idempotent function in-process when no worker can be started
 *      (a source run, where only `dist/` has the worker entry) or when the
 *      worker failed — it resumes where the worker stopped;
 *   3. only if that fails too, `discardKnowledgeIndex`: the index is derived
 *      from the user's files, a rebuild by the next sync is slower than the
 *      migration but cannot be stuck, and a failing migration repeats on
 *      every start.
 */

import type { DatabaseSync } from "node:sqlite";
import { Worker } from "node:worker_threads";

import { workerEntryExists } from "../embeddings/worker-rpc-client.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";
import {
  discardKnowledgeIndex,
  migrateKnowledgeSchemaToV5
} from "./project-knowledge-migration.js";
import { initializeProjectKnowledgeSchema } from "./project-knowledge-schema.js";
import type { KnowledgeMigrationJobData } from "./project-knowledge-migration-worker.js";
import type { KnowledgeMigrationProgress } from "./project-knowledge-types.js";

export interface KnowledgeMigrationJob {
  db: DatabaseSync;
  dbPath: string;
  workspaceRoot: string;
  onProgress?: ((progress: KnowledgeMigrationProgress) => void) | undefined;
}

export interface RunningMigration {
  /** Settles once the index is usable; rejects only when even a rebuild failed. */
  done: Promise<void>;
  /** The index is closing: stop the worker (the next open resumes). */
  cancel(): void;
}

interface WorkerRun {
  done: Promise<void>;
  cancel: () => void;
}

export interface KnowledgeMigrationStrategies {
  /** null when this runtime cannot host a worker. */
  spawnWorker(job: KnowledgeMigrationJob): WorkerRun | null;
  inProcess(job: KnowledgeMigrationJob): void;
  discard(job: KnowledgeMigrationJob): void;
}

type WorkerMessage =
  | { type: "progress"; progress: KnowledgeMigrationProgress }
  | { type: "done" }
  | { type: "error"; error: string };

function spawnMigrationWorker(job: KnowledgeMigrationJob): WorkerRun | null {
  const url = new URL("./project-knowledge-migration-worker.js", import.meta.url);
  if (!workerEntryExists(url)) return null;
  const data: KnowledgeMigrationJobData = { dbPath: job.dbPath, workspaceRoot: job.workspaceRoot };
  let worker: Worker;
  try {
    worker = new Worker(url, { workerData: data });
  } catch (error) {
    console.error(
      `[project-knowledge] migration worker unavailable: ${unknownErrorMessage(error)}`
    );
    return null;
  }
  const done = new Promise<void>((resolve, reject) => {
    worker.on("message", (message: WorkerMessage) => {
      if (message.type === "progress") job.onProgress?.(message.progress);
      else if (message.type === "done") resolve();
      else reject(new Error(message.error));
    });
    worker.on("error", reject);
    // After "done" the exit changes nothing: a settled promise ignores it.
    worker.on("exit", (code) => reject(new Error(`migration worker exited with code ${code}`)));
  });
  return { done, cancel: () => void worker.terminate() };
}

const DEFAULT_STRATEGIES: KnowledgeMigrationStrategies = {
  spawnWorker: spawnMigrationWorker,
  inProcess: (job) => migrateKnowledgeSchemaToV5(job.db, job.workspaceRoot, job.onProgress),
  discard: (job) => {
    discardKnowledgeIndex(job.db);
    initializeProjectKnowledgeSchema(job.db);
  }
};

export function startKnowledgeMigration(
  job: KnowledgeMigrationJob,
  strategies: KnowledgeMigrationStrategies = DEFAULT_STRATEGIES
): RunningMigration {
  let cancelled = false;
  let cancelWorker: (() => void) | undefined;
  const done = (async () => {
    // The constructor that started this returns before any in-process work runs.
    await Promise.resolve();
    if (cancelled) return;
    const worker = strategies.spawnWorker(job);
    if (worker) {
      cancelWorker = worker.cancel;
      try {
        await worker.done;
        return;
      } catch (error) {
        if (cancelled) return;
        console.error(
          `[project-knowledge] schema migration worker failed, retrying in-process: ${unknownErrorMessage(error)}`
        );
      }
    }
    try {
      strategies.inProcess(job);
    } catch (error) {
      console.error(
        `[project-knowledge] schema migration failed, rebuilding the index: ${unknownErrorMessage(error)}`
      );
      strategies.discard(job);
    }
  })();
  return {
    done,
    cancel: () => {
      cancelled = true;
      cancelWorker?.();
    }
  };
}
