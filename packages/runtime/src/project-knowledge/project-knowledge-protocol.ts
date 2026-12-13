/**
 * The messages between the knowledge index's owner (`KnowledgeIndexClient`)
 * and the thread that holds the store (`project-knowledge-service.ts`). Every
 * payload is plain data: a function, class instance or `Set` fails to clone.
 *
 * Calls and notifications ride one FIFO port, so a write the client awaited is
 * in the store before any later search reads it, and `configure` posted before
 * a `sync` is in force when that `sync` starts.
 */

import type { EmbedLane } from "../embeddings/embed-lane-scheduler.js";
import type { EmbeddingKind } from "../embeddings/embedding-provider.js";
import type { KnowledgeCandidateQuery } from "./project-knowledge-index-types.js";
import type { FolderIndexProgressSink } from "./project-knowledge-progress.js";
import type {
  KnowledgeMigrationProgress,
  ProjectKnowledgeIndexOptions,
  ProjectKnowledgeSearchResult,
  ProjectKnowledgeSource,
  ProjectKnowledgeSourceBreakdown,
  ProjectKnowledgeStatus,
  ProjectKnowledgeStorage,
  ProjectKnowledgeSyncOptions
} from "./project-knowledge-types.js";

export const KNOWLEDGE_PROTOCOL_VERSION = 1;

/** What a (re)spawned worker needs to open the store; rebuilt from the client's state at every spawn. */
export interface KnowledgeWorkerInit {
  protocol: number;
  options: Pick<
    ProjectKnowledgeIndexOptions,
    "workspaceRoot" | "dbPath" | "embeddingsEnabled" | "sizeBudget" | "documentCacheDir"
  >;
  /** The one provider stays with the owner; the worker only needs to know whose vectors it stores. */
  provider: { id: string; dimensions: number };
  /** The owner listens for `migration` events. */
  migrationProgress: boolean;
}

/** A pass's progress sink and control stay with the owner; the worker refers to them by id. */
export interface KnowledgePassRef {
  id: number;
  progress: boolean;
  control: boolean;
}

export type KnowledgeSyncWire = ProjectKnowledgeSyncOptions & {
  waitForVectors?: boolean;
};

export interface KnowledgeCalls {
  whenReady: { args: void; result: void };
  status: { args: void; result: ProjectKnowledgeStatus };
  storage: { args: void; result: ProjectKnowledgeStorage };
  countFilesUnder: { args: string; result: number };
  isPaused: { args: void; result: boolean };
  setPaused: { args: boolean; result: void };
  clear: { args: void; result: void };
  sourceStatus: { args: ProjectKnowledgeSource[]; result: ProjectKnowledgeSourceBreakdown };
  sync: {
    args: { sources: ProjectKnowledgeSource[]; pass?: KnowledgePassRef } & KnowledgeSyncWire;
    result: ProjectKnowledgeStatus;
  };
  syncPaths: {
    args: { paths: string[]; sources: ProjectKnowledgeSource[] } & KnowledgeSyncWire;
    result: ProjectKnowledgeStatus;
  };
  pruneOutside: { args: string[]; result: { files: number; chunks: number } };
  vectorsDrained: { args: void; result: void };
  searchCandidates: { args: KnowledgeCandidateQuery; result: ProjectKnowledgeSearchResult[] };
  searchFts: { args: { query: string; limit: number }; result: ProjectKnowledgeSearchResult[] };
  close: { args: void; result: void };
}

export type KnowledgeCallName = keyof KnowledgeCalls;

/** Owner → worker, no answer. */
export interface KnowledgeNotifications {
  configure: { embeddingsEnabled: boolean };
}

/** Worker → owner, no answer. */
export interface KnowledgeEvents {
  /** The sink calls a pass made since the last batch, in order. */
  progress: { passId: number; calls: Array<[method: string, args: unknown[]]> };
  migration: KnowledgeMigrationProgress;
}

export interface EmbedRows {
  /** Length of each row; 0 for a row the model returned nothing for. */
  lengths: number[];
  data: Float32Array;
}

/** Worker → owner, the owner answers. */
export interface KnowledgeReverseCalls {
  embed: {
    args: { texts: string[]; kind: EmbeddingKind; lane?: EmbedLane };
    result: EmbedRows;
  };
  warmup: { args: void; result: void };
  /** Resolves when the pass may go on; `priority` jumps the queue. */
  "control.wait": { args: { passId: number }; result: { priority: string[] } };
}

/** A key per sink method: a method added to the sink fails to compile until it is listed. */
const SINK_METHODS: Record<keyof FolderIndexProgressSink, true> = {
  beginScan: true,
  endScan: true,
  fileStarted: true,
  fileDone: true,
  setBudget: true,
  extractionDone: true,
  embeddingModelReady: true,
  embeddingBatchDone: true,
  finish: true
};

export function isProgressSinkMethod(name: string): name is keyof FolderIndexProgressSink {
  return Object.hasOwn(SINK_METHODS, name);
}

export function packVectors(rows: readonly (readonly number[])[]): EmbedRows {
  const lengths = rows.map((row) => row.length);
  const data = new Float32Array(lengths.reduce((sum, length) => sum + length, 0));
  let offset = 0;
  for (const row of rows) {
    data.set(row, offset);
    offset += row.length;
  }
  return { lengths, data };
}

export function unpackVectors({ lengths, data }: EmbedRows): number[][] {
  let offset = 0;
  return lengths.map((length) => {
    const row = Array.from(data.subarray(offset, offset + length));
    offset += length;
    return row;
  });
}
