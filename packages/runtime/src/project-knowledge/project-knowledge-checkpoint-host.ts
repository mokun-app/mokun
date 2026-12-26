/**
 * Moves WAL checkpoints (and the family-size page scan) off the writers' path.
 *
 * SQLite checkpoints inside the COMMIT that crosses `wal_autocheckpoint`, so
 * an embed or ingest commit pays for copying the WAL into the file. While the
 * worker (own connection, `project-knowledge-checkpoint-worker.ts`) runs
 * `wal_checkpoint(PASSIVE)` while the log grows, the main connection turns
 * auto-checkpointing off, and caps the WAL file the writer restarts with
 * `journal_size_limit`.
 *
 * `synchronous = NORMAL` in WAL mode survives a process crash but a power loss
 * can drop the last commits; the index is derived from the user's files and a
 * sync re-reads what is missing, so the cheaper commit is the right trade.
 *
 * Without a worker (a source run has no `dist/` entry), or once it dies, the
 * connection returns to its previous settings and checkpoints the usual way —
 * the WAL never depends on the worker staying alive.
 */

import type { DatabaseSync } from "node:sqlite";
import { Worker } from "node:worker_threads";

import { workerEntryExists } from "../embeddings/worker-rpc-client.js";
import { noteSuppressedError, unknownErrorMessage } from "../utils/unknown-error.js";
import type {
  KnowledgeCheckpointJobData,
  KnowledgeCheckpointReply,
  KnowledgeCheckpointRequest
} from "./project-knowledge-checkpoint-worker.js";
import type { KnowledgeFamilyBytes } from "./project-knowledge-types.js";

/**
 * The WAL file a writer restarts is cut back to this size.
 * @provenance design
 */
const JOURNAL_SIZE_LIMIT_BYTES = 64 * 1024 * 1024;
const SYNCHRONOUS_NORMAL = 1;

export interface CheckpointWorkerRun {
  /** Resolves once the worker's connection is open; rejects when it could not boot. */
  ready: Promise<void>;
  /** Resolves when the thread is gone, whatever the reason. */
  exited: Promise<void>;
  terminate(): void;
  readFamilies(): Promise<KnowledgeFamilyBytes | null>;
}

export interface KnowledgeCheckpointStrategies {
  /** null when this runtime cannot host a worker. */
  spawn(dbPath: string): CheckpointWorkerRun | null;
}

interface PendingRead {
  resolve(families: KnowledgeFamilyBytes | null): void;
  reject(error: Error): void;
}

const WORKER_ENTRY = new URL("./project-knowledge-checkpoint-worker.js", import.meta.url);

export function spawnCheckpointWorker(
  dbPath: string,
  url: URL = WORKER_ENTRY
): CheckpointWorkerRun | null {
  if (!workerEntryExists(url)) return null;
  const data: KnowledgeCheckpointJobData = { dbPath };
  let worker: Worker;
  try {
    worker = new Worker(url, { workerData: data });
  } catch (error) {
    console.error(
      `[project-knowledge] checkpoint worker unavailable: ${unknownErrorMessage(error)}`
    );
    return null;
  }
  // The worker serves the index; it must not keep a process alive that is done with it.
  worker.unref();
  const pending = new Map<number, PendingRead>();
  let nextId = 1;
  let resolveReady!: () => void;
  let rejectReady!: (error: Error) => void;
  const ready = new Promise<void>((resolve, reject) => {
    resolveReady = resolve;
    rejectReady = reject;
  });
  const exited = new Promise<void>((resolve) => {
    const gone = (error: Error) => {
      rejectReady(error);
      for (const read of pending.values()) read.reject(error);
      pending.clear();
      resolve();
    };
    worker.on("error", (error) => gone(error));
    worker.on("exit", (code) => gone(new Error(`checkpoint worker exited with code ${code}`)));
  });
  worker.on("message", (reply: KnowledgeCheckpointReply) => {
    if (reply.type === "ready") resolveReady();
    else if (reply.type === "error") {
      const failed = reply.id === undefined ? undefined : pending.get(reply.id);
      if (failed) failed.reject(new Error(reply.error));
      else rejectReady(new Error(reply.error));
    } else {
      pending.get(reply.id)?.resolve(reply.families);
      pending.delete(reply.id);
    }
  });
  return {
    ready,
    exited,
    terminate: () =>
      void worker
        .terminate()
        .catch((error: unknown) =>
          noteSuppressedError("project-knowledge-checkpoint-host.terminate", error, "best-effort")
        ),
    readFamilies: () =>
      new Promise((resolve, reject) => {
        const id = nextId++;
        pending.set(id, { resolve, reject });
        worker.postMessage({ type: "families", id } satisfies KnowledgeCheckpointRequest);
      })
  };
}

interface PriorSettings {
  autoCheckpoint: number;
  synchronous: number;
  journalSizeLimit: number;
}

function pragmaValue(db: DatabaseSync, name: string): number {
  const row = db.prepare(`PRAGMA ${name}`).get() as Record<string, number>;
  return Number(row[name] ?? Object.values(row)[0]);
}

export class KnowledgeCheckpointWorker {
  private run: CheckpointWorkerRun | null = null;
  private prior: PriorSettings | null = null;
  private closed = false;

  constructor(
    private readonly db: DatabaseSync,
    private readonly dbPath: string,
    private readonly strategies: KnowledgeCheckpointStrategies = { spawn: spawnCheckpointWorker }
  ) {}

  /** True while a worker owns the checkpoints. */
  get active(): boolean {
    return this.prior !== null;
  }

  start(): void {
    if (this.closed || this.run) return;
    const run = this.strategies.spawn(this.dbPath);
    if (!run) return;
    this.run = run;
    run.ready.then(
      () => this.tune(run),
      (error: unknown) => {
        console.error(
          `[project-knowledge] checkpoint worker failed: ${unknownErrorMessage(error)}`
        );
        this.release(run);
      }
    );
    void run.exited.then(() => this.release(run));
  }

  /** Back to the connection's own checkpoints; `start()` may run again. */
  stop(): void {
    const run = this.run;
    if (!run) return;
    this.release(run);
    run.terminate();
  }

  close(): void {
    this.closed = true;
    this.stop();
  }

  /** The family sizes read on the worker's connection; null when no worker runs (read them inline). */
  readFamilies(): Promise<KnowledgeFamilyBytes | null> | null {
    return this.run?.readFamilies() ?? null;
  }

  private tune(run: CheckpointWorkerRun): void {
    if (this.run !== run || this.prior) return;
    try {
      this.prior = {
        autoCheckpoint: pragmaValue(this.db, "wal_autocheckpoint"),
        synchronous: pragmaValue(this.db, "synchronous"),
        journalSizeLimit: pragmaValue(this.db, "journal_size_limit")
      };
      this.db.exec(
        `PRAGMA wal_autocheckpoint = 0; PRAGMA synchronous = ${SYNCHRONOUS_NORMAL}; PRAGMA journal_size_limit = ${JOURNAL_SIZE_LIMIT_BYTES};`
      );
    } catch (error) {
      noteSuppressedError("project-knowledge-checkpoint-host.tune", error, "best-effort");
      this.release(run);
      run.terminate();
    }
  }

  private release(run: CheckpointWorkerRun): void {
    if (this.run !== run) return;
    this.run = null;
    const prior = this.prior;
    this.prior = null;
    if (!prior) return;
    try {
      this.db.exec(
        `PRAGMA wal_autocheckpoint = ${prior.autoCheckpoint}; PRAGMA synchronous = ${prior.synchronous}; PRAGMA journal_size_limit = ${prior.journalSizeLimit};`
      );
    } catch (error) {
      // The connection is already closed: nothing left to restore.
      noteSuppressedError("project-knowledge-checkpoint-host.restore", error, "probe");
    }
  }
}
