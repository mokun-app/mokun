/**
 * Worker thread entry: holds the project knowledge index for
 * `project-knowledge-worker-host.ts`. SQLite, extraction, chunking and vector
 * scoring run here, so none of them occupies the runtime's main thread. The
 * index spawns its migration and checkpoint workers from this thread.
 */

import { parentPort, workerData } from "node:worker_threads";

import { startKnowledgeService } from "./project-knowledge-service.js";
import type { KnowledgeWorkerInit } from "./project-knowledge-protocol.js";

if (!parentPort) throw new Error("project-knowledge-worker must run as a worker thread");
startKnowledgeService(workerData as KnowledgeWorkerInit, parentPort);
