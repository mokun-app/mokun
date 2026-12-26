/**
 * Worker-thread entry that keeps the knowledge database's WAL short and does
 * the page scans no statement on the main thread should: its own connection
 * runs `wal_checkpoint(PASSIVE)` on a timer, so the checkpoint never lands in
 * a writer's COMMIT, and answers family-size reads (`dbstat`). See
 * `project-knowledge-checkpoint-host.ts`.
 */

import { DatabaseSync } from "node:sqlite";
import { parentPort, workerData, type MessagePort } from "node:worker_threads";

import { noteSuppressedError, unknownErrorMessage } from "../utils/unknown-error.js";
import { isRecord } from "../utils/unknown-record.js";
import { readKnowledgeFamilies } from "./project-knowledge-families.js";
import type { KnowledgeFamilyBytes } from "./project-knowledge-types.js";

export interface KnowledgeCheckpointJobData {
  dbPath: string;
}

export type KnowledgeCheckpointRequest = { type: "families"; id: number };

export type KnowledgeCheckpointReply =
  | { type: "ready" }
  | { type: "families"; id: number; families: KnowledgeFamilyBytes | null }
  | { type: "error"; id?: number; error: string };

/**
 * Readers (a vector scan, a pass) wait this long instead of failing the checkpoint.
 * @provenance design
 */
const BUSY_TIMEOUT_MS = 5_000;

/**
 * Pause between checkpoints while a writer is appending. The WAL only restarts
 * (and so only shrinks to `journal_size_limit`) when a writer begins a
 * transaction on a log that is fully copied, which needs checkpoints to land
 * between its commits: measured over an 11.7k-chunk ingest, the WAL peaked at
 * 163 MB with 500 ms between checkpoints, 61 MB with 100 ms and 6 MB with 25 ms.
 * @provenance measured
 */
export const ACTIVE_CHECKPOINT_INTERVAL_MS = 25;
/**
 * Pause once the WAL stopped growing and is fully copied.
 * @provenance design
 */
export const IDLE_CHECKPOINT_INTERVAL_MS = 250;

interface CheckpointProgress {
  log: number;
  checkpointed: number;
}

function isCheckpointProgress(row: unknown): row is CheckpointProgress {
  return isRecord(row) && typeof row.log === "number" && typeof row.checkpointed === "number";
}

/** One PASSIVE checkpoint: copies what no reader needs, never waits for a writer or reader. */
export function checkpointPassive(db: DatabaseSync): CheckpointProgress | null {
  try {
    const row = db.prepare("PRAGMA wal_checkpoint(PASSIVE)").get();
    return isCheckpointProgress(row) ? row : null;
  } catch (error) {
    noteSuppressedError("project-knowledge-checkpoint-worker.passive", error, "best-effort");
    return null;
  }
}

/**
 * Checkpoints until the returned stop function runs: often while the log still
 * grows or is not fully copied, rarely once it stands still.
 */
export function startCheckpointLoop(
  db: DatabaseSync,
  intervals = { active: ACTIVE_CHECKPOINT_INTERVAL_MS, idle: IDLE_CHECKPOINT_INTERVAL_MS }
): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  let lastLog = -1;
  const tick = () => {
    const progress = checkpointPassive(db);
    const busy = !progress || progress.log !== lastLog || progress.checkpointed < progress.log;
    lastLog = progress?.log ?? lastLog;
    if (!stopped) timer = setTimeout(tick, busy ? intervals.active : intervals.idle);
  };
  tick();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}

function runCheckpointWorker(port: MessagePort, job: KnowledgeCheckpointJobData): void {
  let db: DatabaseSync;
  try {
    db = new DatabaseSync(job.dbPath);
    db.exec(`PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS}; PRAGMA wal_autocheckpoint = 0;`);
  } catch (error) {
    port.postMessage({ type: "error", error: unknownErrorMessage(error) });
    return;
  }
  startCheckpointLoop(db);
  port.on("message", (request: KnowledgeCheckpointRequest) => {
    const reply: KnowledgeCheckpointReply = {
      type: "families",
      id: request.id,
      families: readKnowledgeFamilies(db)?.families ?? null
    };
    port.postMessage(reply);
  });
  port.postMessage({ type: "ready" } satisfies KnowledgeCheckpointReply);
}

if (parentPort) runCheckpointWorker(parentPort, workerData as KnowledgeCheckpointJobData);
