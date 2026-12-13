/**
 * Worker-thread entry for the schema migration: its own connection to the
 * index file, so the minutes it takes never block the runtime's event loop
 * (which also serves IPC). Progress and the outcome go to the parent as
 * messages; see `project-knowledge-migration-host.ts`.
 */

import { DatabaseSync } from "node:sqlite";
import { parentPort, workerData, type MessagePort } from "node:worker_threads";

import { unknownErrorMessage } from "../utils/unknown-error.js";
import { migrateKnowledgeSchemaToV5 } from "./project-knowledge-migration.js";

export interface KnowledgeMigrationJobData {
  dbPath: string;
  workspaceRoot: string;
}

/**
 * The parent holds read transactions only briefly; VACUUM waits for them instead of failing.
 * @provenance design
 */
const BUSY_TIMEOUT_MS = 60_000;

function runMigrationJob(port: MessagePort, job: KnowledgeMigrationJobData): void {
  let db: DatabaseSync | undefined;
  try {
    db = new DatabaseSync(job.dbPath);
    db.exec(`PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS};`);
    migrateKnowledgeSchemaToV5(db, job.workspaceRoot, (progress) =>
      port.postMessage({ type: "progress", progress })
    );
    port.postMessage({ type: "done" });
  } catch (error) {
    port.postMessage({ type: "error", error: unknownErrorMessage(error) });
  } finally {
    db?.close();
  }
}

if (parentPort) runMigrationJob(parentPort, workerData as KnowledgeMigrationJobData);
