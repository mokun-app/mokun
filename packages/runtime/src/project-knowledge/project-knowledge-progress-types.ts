/** The folder index progress clients render, and what a pass reports into it. */

import type {
  KnowledgeBudgetLevel,
  KnowledgeBudgetScope,
  KnowledgeWalkSkipped
} from "./project-knowledge-types.js";

export type FolderIndexStage =
  "idle" | "scanning" | "extracting" | "embedding" | "ready" | "paused" | "error";

export interface FolderIndexStageCount {
  done: number;
  total: number;
}

export type FolderIndexReason =
  | { kind: "ocr"; files: number; pages: number; secPerPage: number }
  | { kind: "large_files"; files: number; bytes: number }
  | { kind: "many_files"; files: number };

/** The index size budget as the folder popover shows it: the worst scope. */
export interface FolderIndexBudget {
  level: KnowledgeBudgetLevel;
  scope: KnowledgeBudgetScope;
  bytes: number;
  /** The warn or stop threshold the scope crossed. */
  limitBytes: number;
}

export interface FolderIndexProgress {
  stage: FolderIndexStage;
  stages: {
    scanning: FolderIndexStageCount;
    extracting: FolderIndexStageCount;
    ocr: FolderIndexStageCount;
    embedding: FolderIndexStageCount;
  };
  currentFile: string | null;
  searchableFiles: number;
  totalFiles: number;
  etaSeconds: number | null;
  reason: FolderIndexReason | null;
  errors: { count: number; first: string[] };
  /**
   * What the pass left out: cloud-only files (never downloaded), the file cap,
   * new files refused because an index size budget was at its stop, and files
   * that are machine output through and through (card only).
   */
  skipped: KnowledgeWalkSkipped & {
    maxFiles: number;
    budgetFiles: number;
    generatedFiles: number;
  };
  /**
   * Files read with a limitation (e.g. embedded objects not opened, a chunk
   * cap, the size budget) — searchable but not whole, or not indexed at all.
   */
  partial: { count: number; first: string[] };
  /** Null while every index is within budget. */
  budget: FolderIndexBudget | null;
  /**
   * Measured time spent per stage (ms) — the popover shows it; clients never
   * time stages themselves. `modelLoad` is the embedding model's start, kept
   * out of `embedding` so a cold start does not read as slow understanding.
   */
  durationsMs: {
    scanning: number;
    extracting: number;
    ocr: number;
    embedding: number;
    modelLoad: number;
  };
  startedAt: number | null;
  updatedAt: number;
}

export interface FileOutcome {
  /** `skipped`: left unread on purpose (size budget); `limitation` says why. */
  status: "unchanged" | "indexed" | "skipped" | "error";
  extractMs?: number;
  ocrPages?: number;
  bytes?: number;
  /** Chunks / characters (title + text) queued for vectors. */
  chunks?: number;
  chars?: number;
  /** The document was read with a limitation (excluded parts, a chunk cap) or not at all. */
  limitation?: string;
  /** Machine output through and through: only its file card was indexed. */
  generated?: boolean;
  error?: string;
}

export interface EmbeddingBatch {
  chunks: number;
  chars: number;
  ms: number;
  remainingChunks: number;
  remainingChars: number;
}

/**
 * What an index pass reports while it runs. Every argument is plain data, so a
 * pass that runs on another thread can record these calls and the tracker's
 * owner replay them.
 */
export interface FolderIndexProgressSink {
  beginScan(): void;
  endScan(
    totalFiles: number,
    options?: { embeddings?: boolean; skipped?: KnowledgeWalkSkipped; maxFiles?: number }
  ): void;
  fileStarted(label: string): void;
  fileDone(label: string, outcome: FileOutcome): void;
  setBudget(budget: FolderIndexBudget | null): void;
  extractionDone(): void;
  embeddingModelReady(ms: number): void;
  embeddingBatchDone(batch: EmbeddingBatch): void;
  finish(error?: string): void;
}
