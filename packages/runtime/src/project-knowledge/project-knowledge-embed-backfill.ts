/**
 * Vector backfill — the semantic half of a knowledge sync.
 *
 * Lexical indexing (extract → chunks → FTS/trigram) commits each file at
 * once, so a file is searchable the moment it is read. Vectors are not
 * computed per file: every chunk without a vector for the active model is
 * one queue, drained concurrently with extraction in batches of similar
 * length. Batching across files is the point — a transformer batch is padded
 * to its longest row, so a per-file batch with one long table row made 31
 * short rows pay for it. Measured on 622 real chunks: 8.6 → 18.9 chunks/s on
 * the same CPU settings, identical vectors.
 *
 * The queue is the database itself (chunks without a vector for the model), so
 * an interrupted run, a file re-indexed mid-pass, or a model switch resume
 * without bookkeeping. It is read by chunk id in bounded spans: a read costs
 * what it scans, never the size of the index. After a model switch the
 * previous model's vectors are never read again (search filters by model), so
 * the first pass drops them in batches. One consumer per index; lexical passes
 * register as producers and the consumer ends when no producer is open and
 * nothing is left.
 */

import type { DatabaseSync } from "node:sqlite";

import type { EmbeddingProvider } from "../embeddings/embedding-provider.js";
import { toFolderIndexBudget, type KnowledgeBudgetMonitor } from "./project-knowledge-budget.js";
import type { FolderIndexProgressSink } from "./project-knowledge-progress.js";
import type { ProjectKnowledgeSyncControl } from "./project-knowledge-types.js";
import { CooperativeSlice, STEPS_PER_CLOCK_READ } from "../utils/cooperative-slice.js";
import { logRuntimeEvent } from "../utils/runtime-log.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";
import { withTransaction } from "./project-knowledge-storage.js";
import { encodeVector } from "../embeddings/vector-codec.js";
import { rowsOf } from "../utils/sqlite-file.js";

/** Rows per model call (the provider's own batch size). */
export const EMBED_BACKFILL_BATCH = 32;
/** Rows buffered per queue read once extraction has finished (no new chunks arrive). */
const EMBED_BACKFILL_WINDOW = EMBED_BACKFILL_BATCH * 8; // @provenance derived

/**
 * Chunk ids one queue read covers; a span with nothing pending costs about 6 ms at 107k chunks.
 * @provenance measured
 */
const QUEUE_SPAN = 4096;
/**
 * Longest stretch of queue reads before yielding; a span is added to it.
 * @provenance design
 */
const SLICE_MS = 10;
/**
 * Stale vectors dropped per statement, so none holds the event loop for long.
 * @provenance design
 */
const PRUNE_BATCH = 500;

interface PendingChunk {
  id: number;
  path: string;
  text: string;
  /** Length of the embedded text. */
  chars: number;
}

/** The text a chunk's vector is computed from (`c` = `project_knowledge_chunks`). */
export const EMBEDDED_TEXT_SQL = "c.title || char(10) || c.text";

/** {@link EMBEDDED_TEXT_SQL} for a chunk held in memory. */
export function embeddedChunkText(title: string, text: string): string {
  return `${title}\n${text}`;
}

const PENDING_COLUMNS = `c.id, c.path, ${EMBEDDED_TEXT_SQL} AS text,
                  length(c.title) + length(c.text) + 1 AS chars`;
/** A chunk that should have a vector for the model (`?`) and has none yet. */
const NO_VECTOR = `c.embeds = 1 AND NOT EXISTS (SELECT 1 FROM project_knowledge_embeddings e WHERE e.chunk_id = c.id AND e.model = ?)`;

export class KnowledgeEmbedBackfill {
  private producers = 0;
  private stopped = false;
  private running: Promise<void> | null = null;
  private wake: (() => void) | null = null;
  /** Chunks without a vector, for progress; null until counted, recounted when chunks arrive. */
  private pending: number | null = null;
  /** Length of every row read from the queue: the mean prices the remaining characters. */
  private sampledChars = 0;
  private sampledRows = 0;
  /**
   * Every chunk with an id up to here has a vector, sits in the buffer, or can
   * get none. Chunk ids only grow (until the table is emptied), so chunks
   * indexed later always lie beyond it and an idle check reads only those.
   */
  private cursor = 0;
  private buffer: PendingChunk[] = [];
  private progress: FolderIndexProgressSink | undefined;
  private control: ProjectKnowledgeSyncControl | undefined;
  /** Rows the model returned no vector for — skipped for this index's lifetime (ids are never reused). */
  private readonly failed = new Set<number>();
  private staleModelsPruned = false;

  constructor(
    private readonly db: DatabaseSync,
    private readonly provider: EmbeddingProvider,
    private readonly enabled: () => boolean,
    /** Settles once the index storage is in its current shape (a migration may be running). */
    private readonly storageReady: Promise<void> = Promise.resolve(),
    /** At a stop on the embeddings family or the total, a pass ends without more vectors. */
    private readonly budget?: KnowledgeBudgetMonitor
  ) {}

  /** A lexical pass starts writing chunks. Call the returned function when it ends. */
  openProducer(
    options: { progress?: FolderIndexProgressSink; control?: ProjectKnowledgeSyncControl } = {}
  ): () => void {
    this.producers += 1;
    if (options.progress) this.progress = options.progress;
    if (options.control) this.control = options.control;
    this.ensureRunning();
    let open = true;
    return () => {
      if (!open) return;
      open = false;
      this.producers -= 1;
      this.notify();
    };
  }

  /** New chunks were committed (or the priority set changed). */
  notify(): void {
    this.pending = null;
    const wake = this.wake;
    this.wake = null;
    wake?.();
  }

  /** The table was emptied: drop what was read ahead and recount. */
  reset(): void {
    this.rewind();
    this.failed.clear();
    this.notify();
  }

  /** Read the queue from its start again. */
  private rewind(): void {
    this.cursor = 0;
    this.buffer = [];
    this.pending = null;
  }

  /** Resolves once no producer is open and every chunk has a vector (or none can get one). */
  async drained(): Promise<void> {
    while (this.running) await this.running;
  }

  /** The index is closing: end after the in-flight batch, accept no new producers. */
  stop(): void {
    this.stopped = true;
    this.notify();
  }

  private ensureRunning(): void {
    if (this.running || this.stopped || !this.enabled()) return;
    const started = performance.now();
    logRuntimeEvent("project-knowledge", "vector backfill start");
    this.running = this.run()
      .catch((error: unknown) => {
        console.error(`[project-knowledge] vector backfill stopped: ${unknownErrorMessage(error)}`);
        // Rows read ahead may never have been written.
        this.rewind();
      })
      .finally(() => {
        this.running = null;
        logRuntimeEvent("project-knowledge", "vector backfill done", {
          ms: Math.round(performance.now() - started)
        });
      });
  }

  private async run(): Promise<void> {
    await this.storageReady;
    if (this.stopped) return;
    if (!this.staleModelsPruned) {
      this.staleModelsPruned = await this.pruneStaleModels();
      if (this.stopped) return;
    }
    let warmed = false;
    for (;;) {
      const priority = await this.control?.waitIfPaused();
      if (this.stopped) return;
      const verdict = this.budget?.check();
      if (verdict?.pauseVectors) {
        this.progress?.setBudget(toFolderIndexBudget(verdict));
        return;
      }
      const batch = await this.nextBatch(priority);
      if (this.stopped) return;
      if (batch.length === 0) {
        if (this.producers === 0) return;
        await new Promise<void>((resolve) => (this.wake = resolve));
        continue;
      }
      if (!warmed) {
        // Model start is measured on its own: folding it into the first batch
        // made a cold start look like hours of remaining work.
        const loadStarted = Date.now();
        await this.provider.warmup();
        this.progress?.embeddingModelReady(Date.now() - loadStarted);
        warmed = true;
      }
      const started = Date.now();
      const vectors = await this.provider.embed(
        batch.map((chunk) => chunk.text),
        "document"
      );
      const ms = Date.now() - started;
      if (this.stopped) return;
      this.write(batch, vectors);
      const remaining = this.remaining();
      this.progress?.embeddingBatchDone({
        chunks: batch.length,
        chars: batch.reduce((sum, chunk) => sum + chunk.text.length, 0),
        ms,
        remainingChunks: remaining.chunks,
        remainingChars: remaining.chars
      });
    }
  }

  /** True once no vector of another model is left; a stop ends the sweep early. */
  private async pruneStaleModels(): Promise<boolean> {
    // Two range seeks: `model <> ?` would scan every row of the index to prove nothing is stale.
    const other = `model < ?1 OR model > ?1`;
    const probe = this.db.prepare(
      `SELECT 1 FROM project_knowledge_embeddings WHERE ${other} LIMIT 1`
    );
    if (!probe.get(this.provider.id)) return true;
    const drop = this.db.prepare(
      `DELETE FROM project_knowledge_embeddings
       WHERE rowid IN (SELECT rowid FROM project_knowledge_embeddings WHERE ${other} LIMIT ?2)`
    );
    const slice = new CooperativeSlice();
    for (;;) {
      const { changes } = drop.run(this.provider.id, PRUNE_BATCH);
      if (Number(changes) < PRUNE_BATCH) return true;
      await slice.yield();
      if (this.stopped) return false;
    }
  }

  /**
   * Paths a query touched first, then the buffered window longest first:
   * batches stay length-homogeneous, and the measured rate starts on the
   * expensive rows, so the ETA errs long, not short.
   */
  private async nextBatch(priority: ReadonlySet<string> | undefined): Promise<PendingChunk[]> {
    const first = this.priorityRows(priority);
    const room = EMBED_BACKFILL_BATCH - first.length;
    if (room > 0 && this.buffer.length < room) await this.refill();
    // The window may have read rows that just went ahead of it.
    const taken = new Set(first.map((row) => row.id));
    if (taken.size > 0) this.buffer = this.buffer.filter((row) => !taken.has(row.id));
    return [...first, ...this.buffer.splice(0, room)];
  }

  /** The pending rows of the paths a query touched; empty once they all have vectors. */
  private priorityRows(priority: ReadonlySet<string> | undefined): PendingChunk[] {
    const paths = [...(priority ?? [])];
    if (paths.length === 0) return [];
    const rows = rowsOf<PendingChunk>(
      this.db.prepare(
        `SELECT ${PENDING_COLUMNS}
         FROM project_knowledge_files f
         JOIN project_knowledge_chunks c ON c.file_id = f.id
         WHERE f.path IN (SELECT value FROM json_each(?)) AND ${NO_VECTOR}
         ORDER BY chars DESC
         LIMIT ?`
      ),
      JSON.stringify(paths),
      this.provider.id,
      EMBED_BACKFILL_BATCH + this.failed.size
    );
    const wanted = rows.filter((row) => !this.failed.has(row.id)).slice(0, EMBED_BACKFILL_BATCH);
    this.sample(wanted);
    return wanted;
  }

  /**
   * Read the next pending rows by id into the buffer, span by span, yielding
   * between spans, until a window is buffered or the table's end is reached.
   * While extraction runs, new chunks arrive between batches: read one batch ahead.
   */
  private async refill(): Promise<void> {
    const target = this.producers > 0 ? EMBED_BACKFILL_BATCH : EMBED_BACKFILL_WINDOW;
    const select = this.db.prepare(
      `SELECT ${PENDING_COLUMNS}
       FROM project_knowledge_chunks c
       WHERE c.id > ? AND c.id <= ? AND ${NO_VECTOR}
       ORDER BY c.id
       LIMIT ?`
    );
    const slice = new CooperativeSlice(SLICE_MS);
    while (this.buffer.length < target) {
      const last = this.db
        .prepare("SELECT COALESCE(MAX(id), 0) AS id FROM project_knowledge_chunks")
        .get() as {
        id: number;
      };
      if (this.cursor >= last.id) break;
      const upTo = Math.min(last.id, this.cursor + QUEUE_SPAN);
      const room = target - this.buffer.length;
      const read = rowsOf<PendingChunk>(select, this.cursor, upTo, this.provider.id, room);
      this.cursor = read.length === room ? read[read.length - 1]!.id : upTo;
      const rows = read.filter((row) => !this.failed.has(row.id));
      this.sample(rows);
      this.buffer.push(...rows);
      if (slice.expired(STEPS_PER_CLOCK_READ)) {
        await slice.yield();
        if (this.stopped) return;
      }
    }
    this.buffer.sort((a, b) => b.chars - a.chars || a.id - b.id);
  }

  private sample(rows: readonly PendingChunk[]): void {
    for (const row of rows) this.sampledChars += row.chars;
    this.sampledRows += rows.length;
  }

  private write(batch: PendingChunk[], vectors: number[][]): void {
    const insert = this.db.prepare(
      `INSERT OR IGNORE INTO project_knowledge_embeddings (chunk_id, model, dimensions, vector)
       SELECT ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM project_knowledge_chunks WHERE id = ?)`
    );
    withTransaction(this.db, () => {
      batch.forEach((chunk, index) => {
        const vector = vectors[index];
        if (!vector || vector.length === 0) {
          this.failed.add(chunk.id);
          return;
        }
        // A chunk deleted by a re-index since it was read simply gets no row.
        const { changes } = insert.run(
          chunk.id,
          this.provider.id,
          vector.length,
          encodeVector(vector),
          chunk.id
        );
        if (Number(changes) > 0 && this.pending !== null) this.pending -= 1;
      });
    });
  }

  /**
   * Chunks still without a vector are counted from two cheap totals once, then
   * kept by `write` until new chunks arrive. Their characters are that count
   * times the mean length of the rows read so far: exact summing would read
   * every chunk's text, and the figure only prices the ETA.
   */
  private remaining(): { chunks: number; chars: number } {
    this.pending ??= this.countPending();
    const chunks = Math.max(0, this.pending - this.failed.size);
    const mean = this.sampledRows > 0 ? this.sampledChars / this.sampledRows : 0;
    return { chunks, chars: Math.round(chunks * mean) };
  }

  private countPending(): number {
    const row = this.db
      .prepare(
        `SELECT (SELECT COUNT(*) FROM project_knowledge_chunks WHERE embeds = 1)
              - (SELECT COUNT(*) FROM project_knowledge_embeddings WHERE model = ?) AS chunks`
      )
      .get(this.provider.id) as { chunks: number };
    return Math.max(0, row.chunks);
  }
}
