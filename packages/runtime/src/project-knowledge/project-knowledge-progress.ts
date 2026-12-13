/**
 * Folder index progress — ONE runtime-owned scalar clients render as-is.
 * Stages, counts, the current file,
 * a MEASURED ETA (null until both phases have enough samples — never
 * guessed), a structured reason clients turn into copy, per-file errors
 * (never a silent skip) and files read only partly (excluded parts named).
 *
 * Two phases run concurrently: `extracting` counts files (a file is searchable
 * once read), `embedding` counts chunks of the cross-file vector backfill
 * (`project-knowledge-embed-backfill.ts`). Model start is its own duration.
 */

import type {
  KnowledgeBudgetLevel,
  KnowledgeBudgetScope,
  KnowledgeWalkSkipped
} from "./project-knowledge-types.js";

export type FolderIndexStage =
  | "idle"
  | "scanning"
  | "extracting"
  | "embedding"
  | "ready"
  | "paused"
  | "error";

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

const ETA_WINDOW = 20;
const ETA_MIN_SAMPLES = 3;
/** Model batches before the vector rate counts as measured. */
const ETA_MIN_BATCHES = 3;
// @provenance design progress snapshots are published at most once per interval
const PUBLISH_INTERVAL_MS = 250;
const LARGE_FILE_BYTES = 5 * 1024 * 1024;
const MANY_FILES = 500;

export function idleFolderIndexProgress(now = Date.now()): FolderIndexProgress {
  return {
    stage: "idle",
    stages: {
      scanning: { done: 0, total: 0 },
      extracting: { done: 0, total: 0 },
      ocr: { done: 0, total: 0 },
      embedding: { done: 0, total: 0 }
    },
    currentFile: null,
    searchableFiles: 0,
    totalFiles: 0,
    etaSeconds: null,
    reason: null,
    errors: { count: 0, first: [] },
    partial: { count: 0, first: [] },
    skipped: {
      cloudOnlyFiles: 0,
      cloudOnlyBytes: 0,
      limitReached: false,
      maxFiles: 0,
      budgetFiles: 0,
      generatedFiles: 0
    },
    budget: null,
    durationsMs: { scanning: 0, extracting: 0, ocr: 0, embedding: 0, modelLoad: 0 },
    startedAt: null,
    updatedAt: now
  };
}

export class FolderIndexProgressTracker implements FolderIndexProgressSink {
  private state: FolderIndexProgress;
  private readonly samplesMs: number[] = [];
  private ocrFiles = 0;
  private ocrMs = 0;
  private largeFiles = 0;
  private largeBytes = 0;
  private lastPublish = 0;
  private remaining = 0;
  private embeddingsExpected = false;
  private extractionOpen = false;
  private extractedChars = 0;
  private extractedFiles = 0;
  private embedBatches = 0;
  private embedChars = 0;
  private embedMs = 0;
  private remainingChars = 0;

  constructor(
    private readonly publish: (progress: FolderIndexProgress) => void,
    private readonly now: () => number = Date.now
  ) {
    this.state = idleFolderIndexProgress(now());
  }

  snapshot(): FolderIndexProgress {
    return this.state;
  }

  /** The index was emptied: nothing read, nothing queued. */
  reset(): void {
    this.state = idleFolderIndexProgress(this.now());
    this.samplesMs.length = 0;
    this.ocrFiles = this.ocrMs = this.largeFiles = this.largeBytes = 0;
    this.extractedChars = this.extractedFiles = this.remainingChars = this.remaining = 0;
    this.extractionOpen = false;
    this.emit(true);
  }

  beginScan(): void {
    const at = this.now();
    this.state = { ...idleFolderIndexProgress(at), stage: "scanning", startedAt: at };
    this.samplesMs.length = 0;
    this.ocrFiles = this.ocrMs = this.largeFiles = this.largeBytes = 0;
    this.extractedChars = this.extractedFiles = this.remainingChars = 0;
    // The vector rate is a property of this machine and model, not of the
    // pass: a reconcile during a long backfill keeps it.
    this.extractionOpen = true;
    this.emit(true);
  }

  endScan(
    totalFiles: number,
    options: { embeddings?: boolean; skipped?: KnowledgeWalkSkipped; maxFiles?: number } = {}
  ): void {
    this.remaining = totalFiles;
    this.embeddingsExpected = options.embeddings ?? false;
    this.state = {
      ...this.state,
      stage: totalFiles > 0 ? "extracting" : "ready",
      totalFiles,
      skipped: {
        cloudOnlyFiles: options.skipped?.cloudOnlyFiles ?? 0,
        cloudOnlyBytes: options.skipped?.cloudOnlyBytes ?? 0,
        limitReached: options.skipped?.limitReached ?? false,
        maxFiles: options.maxFiles ?? 0,
        budgetFiles: 0,
        generatedFiles: 0
      },
      durationsMs: {
        ...this.state.durationsMs,
        scanning: this.state.startedAt === null ? 0 : this.now() - this.state.startedAt
      },
      stages: {
        ...this.state.stages,
        scanning: { done: totalFiles, total: totalFiles },
        extracting: { done: 0, total: totalFiles },
        embedding: { done: 0, total: 0 }
      }
    };
    this.emit(true);
  }

  fileStarted(label: string): void {
    if (this.state.stage !== "paused")
      this.state = { ...this.state, stage: "extracting", currentFile: label };
    this.emit();
  }

  /** Every file was read; vectors may still be computing. */
  extractionDone(): void {
    this.extractionOpen = false;
    this.remaining = 0;
    const pending =
      this.embeddingsExpected &&
      this.state.stages.embedding.done < this.state.stages.embedding.total;
    if (this.state.stage !== "paused") {
      this.state = {
        ...this.state,
        stage: pending ? "embedding" : this.state.stage,
        currentFile: null,
        etaSeconds: this.eta()
      };
    }
    this.emit(true);
  }

  embeddingModelReady(ms: number): void {
    this.state = {
      ...this.state,
      durationsMs: { ...this.state.durationsMs, modelLoad: this.state.durationsMs.modelLoad + ms }
    };
    this.emit(true);
  }

  embeddingBatchDone(batch: EmbeddingBatch): void {
    this.embedBatches += 1;
    this.embedChars += batch.chars;
    this.embedMs += batch.ms;
    this.remainingChars = batch.remainingChars;
    const done = this.state.stages.embedding.done + batch.chunks;
    this.state = {
      ...this.state,
      ...(this.extractionOpen || this.state.stage === "paused"
        ? {}
        : { stage: "embedding" as const }),
      stages: { ...this.state.stages, embedding: { done, total: done + batch.remainingChunks } },
      durationsMs: {
        ...this.state.durationsMs,
        embedding: this.state.durationsMs.embedding + batch.ms
      }
    };
    this.state = { ...this.state, etaSeconds: this.eta() };
    this.emit();
  }

  fileDone(label: string, outcome: FileOutcome): void {
    this.remaining = Math.max(0, this.remaining - 1);
    const stages = { ...this.state.stages };
    stages.extracting = { ...stages.extracting, done: stages.extracting.done + 1 };
    let errors = this.state.errors;
    let partial = this.state.partial;
    let searchable = this.state.searchableFiles;
    let skipped = this.state.skipped;
    if (outcome.status === "error") {
      errors = {
        count: errors.count + 1,
        first:
          errors.first.length < 5
            ? [...errors.first, `${label}: ${outcome.error ?? "failed"}`]
            : errors.first
      };
    } else if (outcome.status === "skipped") {
      skipped = { ...skipped, budgetFiles: skipped.budgetFiles + 1 };
    } else {
      searchable += 1;
      if (outcome.generated) skipped = { ...skipped, generatedFiles: skipped.generatedFiles + 1 };
    }
    if (outcome.limitation) {
      partial = {
        count: partial.count + 1,
        first:
          partial.first.length < 5
            ? [...partial.first, `${label}: ${outcome.limitation}`]
            : partial.first
      };
    }
    if (outcome.status === "indexed") {
      this.samplesMs.push(outcome.extractMs ?? 0);
      this.extractedFiles += 1;
      this.extractedChars += outcome.chars ?? 0;
      if (this.embeddingsExpected && (outcome.chunks ?? 0) > 0) {
        stages.embedding = { ...stages.embedding, total: stages.embedding.total + outcome.chunks! };
      }
      if (this.samplesMs.length > ETA_WINDOW) this.samplesMs.shift();
      if ((outcome.ocrPages ?? 0) > 0) {
        this.ocrFiles += 1;
        this.ocrMs += outcome.extractMs ?? 0;
        stages.ocr = {
          done: stages.ocr.done + outcome.ocrPages!,
          total: stages.ocr.total + outcome.ocrPages!
        };
      }
      if ((outcome.bytes ?? 0) >= LARGE_FILE_BYTES) {
        this.largeFiles += 1;
        this.largeBytes += outcome.bytes!;
      }
    }
    const ocrFile = (outcome.ocrPages ?? 0) > 0;
    const durationsMs = {
      ...this.state.durationsMs,
      extracting: this.state.durationsMs.extracting + (ocrFile ? 0 : (outcome.extractMs ?? 0)),
      ocr: this.state.durationsMs.ocr + (ocrFile ? (outcome.extractMs ?? 0) : 0)
    };
    this.state = {
      ...this.state,
      stages,
      durationsMs,
      searchableFiles: searchable,
      errors,
      partial,
      skipped,
      etaSeconds: this.eta(),
      reason: this.reason(),
      currentFile: label
    };
    this.emit();
  }

  /** The index size budget after a check; `null` when every scope is within it. */
  setBudget(budget: FolderIndexBudget | null): void {
    this.state = { ...this.state, budget };
    this.emit();
  }

  setPaused(paused: boolean): void {
    if (paused) this.state = { ...this.state, stage: "paused" };
    else if (this.state.stage === "paused") {
      const embedding =
        this.embeddingsExpected &&
        this.state.stages.embedding.done < this.state.stages.embedding.total;
      this.state = {
        ...this.state,
        stage: this.extractionOpen ? "extracting" : embedding ? "embedding" : "ready"
      };
    }
    this.emit(true);
  }

  finish(error?: string): void {
    this.extractionOpen = false;
    this.state = {
      ...this.state,
      stage: error ? "error" : "ready",
      currentFile: null,
      etaSeconds: error ? null : 0,
      ...(error
        ? {
            errors: {
              count: this.state.errors.count + 1,
              first: [...this.state.errors.first, error].slice(0, 5)
            }
          }
        : {})
    };
    this.emit(true);
  }

  /**
   * Both phases run at once, so the finish is the slower one. Reading: mean
   * recent per-file time × files left. Understanding: characters still without
   * a vector (queued, plus the measured mean per file for files not read yet)
   * ÷ the measured character rate. Null until each phase that still has work
   * has enough samples.
   */
  private eta(): number | null {
    let readMs = 0;
    if (this.remaining > 0) {
      if (this.samplesMs.length < ETA_MIN_SAMPLES) return null;
      readMs = (this.samplesMs.reduce((a, b) => a + b, 0) / this.samplesMs.length) * this.remaining;
    }
    if (!this.embeddingsExpected) return Math.round(readMs / 1000);
    const unread =
      this.extractedFiles > 0 ? (this.extractedChars / this.extractedFiles) * this.remaining : 0;
    // Before the first batch the queue size is what this pass read; after it, the database's count.
    const queued = this.embedBatches > 0 ? this.remainingChars : this.extractedChars;
    const chars = queued + unread;
    if (chars <= 0) return Math.round(readMs / 1000);
    if (this.embedBatches < ETA_MIN_BATCHES || this.embedChars === 0) return null;
    const understandMs = (chars * this.embedMs) / this.embedChars;
    return Math.round(Math.max(readMs, understandMs) / 1000);
  }

  private reason(): FolderIndexReason | null {
    const pages = this.state.stages.ocr.done;
    if (this.ocrFiles > 0 && pages > 0) {
      return {
        kind: "ocr",
        files: this.ocrFiles,
        pages,
        secPerPage: Math.round((this.ocrMs / pages / 1000) * 10) / 10
      };
    }
    if (this.largeFiles > 0)
      return { kind: "large_files", files: this.largeFiles, bytes: this.largeBytes };
    if (this.state.totalFiles >= MANY_FILES)
      return { kind: "many_files", files: this.state.totalFiles };
    return null;
  }

  private emit(force = false): void {
    const at = this.now();
    this.state = { ...this.state, updatedAt: at };
    if (!force && at - this.lastPublish < PUBLISH_INTERVAL_MS) return;
    this.lastPublish = at;
    this.publish(this.state);
  }
}
