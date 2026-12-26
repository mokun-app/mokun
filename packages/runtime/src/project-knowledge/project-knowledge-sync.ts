import { stat } from "node:fs/promises";
import path from "node:path";
import type { DatabaseSync, StatementSync } from "node:sqlite";

import { isPathInsideOrSame } from "@mokun/core";

import { extractDocumentText } from "../tools/document-extractor.js";
import type { ProjectKnowledgeSource } from "./project-knowledge-types.js";
import {
  type CandidateFile,
  type FileRow,
  displayPath,
  embedsChunksOf,
  estimateTokens,
  INDEX_VERSION,
  isCloudPlaceholder,
  shouldIndexFile,
  stableFileId
} from "./project-knowledge-helpers.js";
import { chunkForKind, chunkTitle, type KnowledgeChunk } from "./project-knowledge-chunking.js";
import type { KnowledgeBudgetMonitor } from "./project-knowledge-budget.js";
import { chunkDocumentArtifactSteps } from "./project-knowledge-document-chunks.js";
import {
  sourceWithoutMachineTextSteps,
  withoutMachineTextSteps
} from "./project-knowledge-machine-chunks.js";
import type { FileOutcome } from "./project-knowledge-progress-types.js";
import { extractDocumentArtifact } from "../tools/document/extract-artifact.js";
import {
  CooperativeSlice,
  runCooperatively,
  type CooperativeSteps
} from "../utils/cooperative-slice.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";
import { redactSecretText } from "../utils/redaction.js";
import { withTransaction } from "./project-knowledge-storage.js";
import { takeFileVectors } from "./project-knowledge-vector-carry.js";
import { rowsOf } from "../utils/sqlite-file.js";

/**
 * Ids per delete statement (an FTS delete scans the whole table once per statement).
 * @provenance design
 */
const CHUNK_DELETE_BATCH = 4_000;

/** A chunk as the tables store it; everything that costs CPU is computed before the write transaction opens. */
interface PreparedChunk {
  title: string;
  text: string;
  tokenEstimate: number;
  ref: string | null;
  kind: string;
}

function* prepareChunks(
  baseTitle: string,
  chunks: readonly KnowledgeChunk[]
): CooperativeSteps<PreparedChunk[]> {
  const prepared: PreparedChunk[] = [];
  for (const chunk of chunks) {
    // Chunk text reaches the model as search hits; a pasted key must not.
    const text = redactSecretText(chunk.text);
    prepared.push({
      // The per-chunk title carries the symbol name for code chunks, so FTS,
      // the reranker and the embedded text (title + text) all see it.
      title: chunkTitle(baseTitle, chunk),
      text,
      tokenEstimate: estimateTokens(text),
      ref: chunk.ref ?? null,
      kind: chunk.kind ?? "chunk"
    });
    yield;
  }
  return prepared;
}

export class ProjectKnowledgeSyncEngine {
  private selectFileByPath: StatementSync | undefined;
  /** Bumped when the index is emptied; a file read before that is not written after. */
  private generation = 0;

  constructor(
    private readonly db: DatabaseSync,
    private readonly workspaceRoot: string,
    private readonly budget: KnowledgeBudgetMonitor
  ) {}

  invalidate(): void {
    this.generation += 1;
  }

  /**
   * Index one file lexically. Documents go through the document plane (whole
   * file, OCR of scanned pages, tables as rows-with-context, a file card); text
   * and code keep their chunkers. Vectors are not computed here: the chunks
   * join the cross-file backfill queue (`project-knowledge-embed-backfill.ts`),
   * so the file is searchable as soon as it is read. The outcome feeds the
   * progress tracker.
   */
  async indexCandidate(candidate: CandidateFile, maxFileBytes: number): Promise<FileOutcome> {
    const absolute = path.resolve(candidate.path);
    const now = Date.now();
    const fileId = stableFileId(absolute);

    let fileStat;
    try {
      fileStat = await stat(absolute);
      // An online-only file keeps its rows and is never opened (= downloaded).
      if (
        !fileStat.isFile() ||
        isCloudPlaceholder(fileStat) ||
        !shouldIndexFile(absolute, fileStat.size, maxFileBytes, candidate.kind)
      ) {
        return { status: "unchanged" };
      }
    } catch (error) {
      this.upsertFileError(fileId, candidate, now, error);
      return { status: "error", error: unknownErrorMessage(error) };
    }

    // The index version is part of the fingerprint: a chunk-shape change re-indexes.
    const fingerprint = `v${INDEX_VERSION}:${Math.round(fileStat.mtimeMs)}:${fileStat.size}`;
    this.selectFileByPath ??= this.db.prepare(
      "SELECT * FROM project_knowledge_files WHERE path = ?"
    );
    const existing = this.selectFileByPath.get(absolute) as FileRow | undefined;
    // Missing vectors of an unchanged file are the backfill's job, not a re-read.
    if (existing && existing.content_hash === fingerprint && existing.error === null)
      return { status: "unchanged" };
    // Replacing an indexed file barely grows the index; a new one needs room.
    if (!existing || existing.error !== null) {
      const verdict = this.budget.check();
      if (!verdict.admitNewFiles) {
        return { status: "skipped", limitation: verdict.reason ?? "index size budget reached" };
      }
    }

    try {
      const generation = this.generation;
      const extractStarted = Date.now();
      const slice = new CooperativeSlice();
      const extracted = await this.extractChunks(candidate, absolute, fileStat.size, slice);
      const extractMs = Date.now() - extractStarted;
      const chunks = await runCooperatively(
        prepareChunks(extracted.title, extracted.chunks),
        slice
      );
      if (generation !== this.generation) return { status: "unchanged" };
      this.replaceFile(fileId, candidate, {
        sizeBytes: fileStat.size,
        mtimeMs: fileStat.mtimeMs,
        contentHash: fingerprint,
        indexedAt: now,
        chunks
      });
      return {
        status: "indexed",
        extractMs,
        ocrPages: extracted.ocrPages,
        bytes: fileStat.size,
        chunks: chunks.length,
        chars: chunks.reduce((sum, chunk) => sum + chunk.title.length + chunk.text.length + 1, 0),
        ...(extracted.limitation ? { limitation: extracted.limitation } : {}),
        ...(extracted.generated ? { generated: true } : {})
      };
    } catch (error) {
      this.upsertFileError(fileId, candidate, now, error);
      return { status: "error", error: unknownErrorMessage(error) };
    }
  }

  private async extractChunks(
    candidate: CandidateFile,
    absolute: string,
    sizeBytes: number,
    slice: CooperativeSlice
  ): Promise<{
    title: string;
    chunks: KnowledgeChunk[];
    ocrPages: number;
    limitation?: string;
    generated?: boolean;
  }> {
    const fallbackTitle = candidate.label || path.basename(absolute);
    // A user folder reads every file through the document plane — notes and
    // calendars too — so each gets its file card (level "files"); text chunked
    // on its own had none, and "which file holds the rules?" never found
    // `Notizen/Vergaberegeln.md`. Code keeps its chunkers.
    if (candidate.kind !== "code") {
      const artifact = await extractDocumentArtifact(absolute);
      if (artifact.extractionOutcome === "unavailable" || artifact.extractionOutcome === "failed") {
        throw new Error(artifact.error ?? "document could not be read");
      }
      const machine = await runCooperatively(
        withoutMachineTextSteps(artifact, {
          label: fallbackTitle,
          kindWord: artifact.kind,
          sizeBytes
        }),
        slice
      );
      if (machine.card) {
        return generatedCard(fallbackTitle, machine.card, machine.limitation);
      }
      const chunked = await runCooperatively(
        chunkDocumentArtifactSteps(machine.artifact, fallbackTitle),
        slice
      );
      const limitation = [artifact.limitation?.message, machine.limitation, chunked.limitation]
        .filter(Boolean)
        .join(" ");
      return {
        title: fallbackTitle,
        chunks: chunked.chunks,
        ocrPages: artifact.units.filter((unit) => unit.ocr).length,
        ...(limitation ? { limitation } : {})
      };
    }
    const extracted = await extractDocumentText(absolute, { purpose: "analysis" });
    const title = candidate.label || extracted.filename || path.basename(absolute);
    const machine = await runCooperatively(
      sourceWithoutMachineTextSteps(extracted.text, {
        label: title,
        kindWord: "code",
        sizeBytes
      }),
      slice
    );
    if (machine.card) return generatedCard(title, machine.card, machine.limitation);
    const chunked = await chunkForKind(candidate.kind, absolute, machine.text, slice);
    const limitation = [machine.limitation, chunked.limitation].filter(Boolean).join(" ");
    return {
      title,
      chunks: chunked.chunks,
      ocrPages: 0,
      ...(limitation ? { limitation } : {})
    };
  }

  replaceFile(
    fileId: string,
    candidate: CandidateFile,
    payload: {
      sizeBytes: number;
      mtimeMs: number;
      contentHash: string;
      indexedAt: number;
      chunks: readonly PreparedChunk[];
    }
  ): void {
    const shownPath = displayPath(this.workspaceRoot, candidate.path);
    withTransaction(this.db, () => {
      const carry = takeFileVectors(this.db, fileId);
      this.db.prepare("DELETE FROM project_knowledge_chunks WHERE file_id = ?").run(fileId);

      this.db
        .prepare(
          `
        INSERT INTO project_knowledge_files (
          id, path, label, source_kind, size_bytes, mtime_ms, content_hash, indexed_at, error
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL)
        ON CONFLICT(path) DO UPDATE SET
          id = excluded.id,
          label = excluded.label,
          source_kind = excluded.source_kind,
          size_bytes = excluded.size_bytes,
          mtime_ms = excluded.mtime_ms,
          content_hash = excluded.content_hash,
          indexed_at = excluded.indexed_at,
          error = NULL
      `
        )
        .run(
          fileId,
          candidate.path,
          candidate.label,
          candidate.kind,
          payload.sizeBytes,
          payload.mtimeMs,
          payload.contentHash,
          payload.indexedAt
        );

      const insertChunk = this.db.prepare(`
        INSERT INTO project_knowledge_chunks (
          file_id, path, title, chunk_index, text, token_estimate, indexed_at, ref, kind, embeds
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const embeds = embedsChunksOf(candidate.path, candidate.kind);
      const insertTrigram = this.db.prepare(
        "INSERT INTO project_knowledge_trigram (rowid, title, text) VALUES (?, ?, ?)"
      );
      const insertFts = this.db.prepare(`
        INSERT INTO project_knowledge_fts (rowid, path, title, text)
        VALUES (?, ?, ?, ?)
      `);

      payload.chunks.forEach((chunk, index) => {
        const result = insertChunk.run(
          fileId,
          candidate.path,
          chunk.title,
          index,
          chunk.text,
          chunk.tokenEstimate,
          payload.indexedAt,
          chunk.ref,
          chunk.kind,
          embeds ? 1 : 0
        );
        const chunkId = Number(result.lastInsertRowid);
        insertTrigram.run(chunkId, chunk.title, chunk.text);
        insertFts.run(chunkId, shownPath, chunk.title, chunk.text);
        if (embeds) carry.give(chunkId, chunk.title, chunk.text);
      });
    });
  }

  upsertFileError(
    fileId: string,
    candidate: CandidateFile,
    indexedAt: number,
    error: unknown
  ): void {
    const message = unknownErrorMessage(error).slice(0, 500);
    this.db
      .prepare(
        `
      INSERT INTO project_knowledge_files (
        id, path, label, source_kind, size_bytes, mtime_ms, content_hash, indexed_at, error
      ) VALUES (?, ?, ?, ?, 0, 0, '', ?, ?)
      ON CONFLICT(path) DO UPDATE SET
        label = excluded.label,
        source_kind = excluded.source_kind,
        indexed_at = excluded.indexed_at,
        error = excluded.error
    `
      )
      .run(fileId, candidate.path, candidate.label, candidate.kind, indexedAt, message);
  }

  /**
   * Drop index rows the pass no longer found — but only under the sources that
   * were synced. Files indexed through another source set (a different grant,
   * a search's `refresh`) belong to that set and survive a background
   * reconcile of this one.
   */
  deleteStaleFiles(presentPaths: Set<string>, sources: readonly ProjectKnowledgeSource[]): void {
    const roots = sources.map((source) => path.resolve(source.path));
    const owned = (filePath: string) => roots.some((root) => isPathInsideOrSame(root, filePath));
    const rows = rowsOf<{ id: string; path: string }>(
      this.db.prepare("SELECT id, path FROM project_knowledge_files")
    );
    this.deleteFileRows(
      rows
        .filter((row) => {
          const resolved = path.resolve(row.path);
          return !presentPaths.has(resolved) && owned(resolved);
        })
        .map((row) => row.id)
    );
  }

  /** One batch of chunks; their text rows (trigger) and vectors (cascade) go in the same statement. */
  private deleteChunkBatch(chunkIds: readonly number[]): void {
    this.db
      .prepare("DELETE FROM project_knowledge_chunks WHERE id IN (SELECT value FROM json_each(?))")
      .run(JSON.stringify(chunkIds));
  }

  private chunkIdsOf(fileIds: readonly string[]): number[] {
    const select = this.db.prepare(
      "SELECT id FROM project_knowledge_chunks WHERE file_id IN (SELECT value FROM json_each(?))"
    );
    return batches(fileIds).flatMap((batch) =>
      rowsOf<{ id: number }>(select, JSON.stringify(batch)).map((row) => row.id)
    );
  }

  private deleteFiles(fileIds: readonly string[]): void {
    const statement = this.db.prepare(
      "DELETE FROM project_knowledge_files WHERE id IN (SELECT value FROM json_each(?))"
    );
    for (const batch of batches(fileIds)) statement.run(JSON.stringify(batch));
  }

  /** Remove files with their chunks, text rows and vectors. */
  deleteFileRows(fileIds: readonly string[]): { files: number; chunks: number } {
    const chunkIds = this.chunkIdsOf(fileIds);
    for (const batch of batches(chunkIds)) this.deleteChunkBatch(batch);
    this.deleteFiles(fileIds);
    return { files: fileIds.length, chunks: chunkIds.length };
  }

  /**
   * Delete every file row under none of `retainedRoots`. Batch by batch with a
   * yield between them, so a large prune does not stall the runtime; a file's
   * fingerprint is voided first, so a crash between batches can never leave a
   * half-deleted file that a later pass would skip as unchanged.
   */
  async pruneOutside(retainedRoots: readonly string[]): Promise<{ files: number; chunks: number }> {
    const roots = retainedRoots.map((root) => path.resolve(root));
    const rows = rowsOf<{ id: string; path: string }>(
      this.db.prepare("SELECT id, path FROM project_knowledge_files")
    );
    const orphanIds = rows
      .filter((row) => !roots.some((root) => isPathInsideOrSame(root, path.resolve(row.path))))
      .map((row) => row.id);
    if (orphanIds.length === 0) return { files: 0, chunks: 0 };

    const voided = this.db.prepare(
      "UPDATE project_knowledge_files SET content_hash = '' WHERE id IN (SELECT value FROM json_each(?))"
    );
    for (const batch of batches(orphanIds)) voided.run(JSON.stringify(batch));
    const chunkIds = this.chunkIdsOf(orphanIds);
    for (const batch of batches(chunkIds)) {
      this.deleteChunkBatch(batch);
      await new Promise<void>((resolve) => setImmediate(resolve));
    }
    this.deleteFiles(orphanIds);
    this.db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
    return { files: orphanIds.length, chunks: chunkIds.length };
  }

  /**
   * Drop specific files from the index. The watcher-driven path knows exactly
   * which files vanished, so it must not pay `deleteStaleFiles`' full table scan
   * plus directory walk to rediscover that.
   */
  deleteFilesByPath(absolutePaths: Iterable<string>): void {
    const select = this.db.prepare("SELECT id FROM project_knowledge_files WHERE path = ?");
    const ids: string[] = [];
    for (const absolute of absolutePaths) {
      const row = select.get(path.resolve(absolute)) as { id: string } | undefined;
      if (row) ids.push(row.id);
    }
    this.deleteFileRows(ids);
  }
}

/** A file that is machine output through and through: its card is all that is indexed. */
function generatedCard(title: string, card: KnowledgeChunk, limitation: string | undefined) {
  return {
    title,
    chunks: [card],
    ocrPages: 0,
    generated: true,
    ...(limitation ? { limitation } : {})
  };
}

function batches<T>(items: readonly T[]): T[][] {
  const out: T[][] = [];
  for (let from = 0; from < items.length; from += CHUNK_DELETE_BATCH) {
    out.push(items.slice(from, from + CHUNK_DELETE_BATCH));
  }
  return out;
}
