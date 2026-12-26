/**
 * In-memory cosine scan over the stored vectors: every chunk is scored (no
 * unordered `LIMIT` that silently leaves chunks unscored), decoded vectors are
 * cached per model and reloaded only when the embeddings table changed. Load
 * and scoring run in time slices, so a search never holds the event loop for
 * long however many vectors there are.
 */

import type { DatabaseSync } from "node:sqlite";

import { CooperativeSlice, STEPS_PER_CLOCK_READ } from "../utils/cooperative-slice.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { decodeVector } from "../embeddings/vector-codec.js";
import { rowsOf } from "../utils/sqlite-file.js";

/**
 * Fixed-capacity selection of the best-scoring entries: a binary min-heap in
 * typed arrays (worst kept entry at the root), so a scan allocates nothing per
 * entry. Equal scores keep the lower index, like a stable descending sort.
 */
export class BoundedTopK {
  private readonly scores: Float64Array;
  private readonly indexes: Int32Array;
  private size = 0;

  constructor(private readonly capacity: number) {
    this.scores = new Float64Array(capacity);
    this.indexes = new Int32Array(capacity);
  }

  /** Entries must be offered in ascending index order. */
  offer(score: number, index: number): void {
    if (this.capacity <= 0 || Number.isNaN(score)) return;
    if (this.size < this.capacity) {
      this.place(this.size++, score, index);
      this.siftUp(this.size - 1);
    } else if (score > this.scores[0]!) {
      this.place(0, score, index);
      this.siftDown(0);
    }
  }

  /** Kept entries, best first. */
  drain(): Array<{ index: number; score: number }> {
    const out: Array<{ index: number; score: number }> = [];
    for (let i = 0; i < this.size; i++) {
      out.push({ index: this.indexes[i]!, score: this.scores[i]! });
    }
    return out.sort((a, b) => b.score - a.score || a.index - b.index);
  }

  private place(slot: number, score: number, index: number): void {
    this.scores[slot] = score;
    this.indexes[slot] = index;
  }

  private worse(a: number, b: number): boolean {
    const sa = this.scores[a]!;
    const sb = this.scores[b]!;
    return sa < sb || (sa === sb && this.indexes[a]! > this.indexes[b]!);
  }

  private swap(a: number, b: number): void {
    const score = this.scores[a]!;
    const index = this.indexes[a]!;
    this.place(a, this.scores[b]!, this.indexes[b]!);
    this.place(b, score, index);
  }

  private siftUp(slot: number): void {
    while (slot > 0) {
      const parent = (slot - 1) >> 1;
      if (!this.worse(slot, parent)) return;
      this.swap(slot, parent);
      slot = parent;
    }
  }

  private siftDown(slot: number): void {
    for (;;) {
      let worst = slot;
      for (const child of [2 * slot + 1, 2 * slot + 2]) {
        if (child < this.size && this.worse(child, worst)) worst = child;
      }
      if (worst === slot) return;
      this.swap(slot, worst);
      slot = worst;
    }
  }
}

/**
 * Longest stretch of one load or scoring pass before it yields; a page or a row is added to it.
 * @provenance design
 */
const SLICE_MS = 10;
/**
 * Rows per load statement (≈ 0.4 MB of vectors at 768 dimensions).
 * @provenance design
 */
const LOAD_PAGE = 128;
/**
 * Chunk ids per statement of the covering-index id walk.
 * @provenance design
 */
const ID_PAGE = 4096;

interface EmbeddingRow {
  rowid: number;
  chunk_id: number;
  vector: Uint8Array;
}

/**
 * Decoded vectors per model, in rowid order. A chunk id's vector never changes
 * and ids are never reused, so the cache follows the table instead of
 * rereading it:
 *
 * - Rows added since the last look have a rowid beyond the highest one held (a
 *   rowid is only reused after the highest row was deleted, which the tail
 *   check notices), so they load by keyset.
 * - Deleted rows show up as fewer rows in the table than held here; only then
 *   a walk over the chunk-id index finds them. Sync engine and cache share no
 *   channel: another connection's deletes are found the same way.
 * - Loading and scoring yield, and writes land meanwhile. Loads are serialized
 *   and replace the arrays on every removal; a scoring pass keeps the arrays it
 *   started with. It can therefore return the id of a chunk deleted since, which
 *   the caller's hydration drops, but never a wrong score: no id changes its
 *   vector. A `clear` stops a load in flight and voids a scoring pass.
 */
export class KnowledgeVectorCache {
  private model = "";
  private signal = "";
  /** Counts `clear` calls; a load or scoring pass that began before one is void. */
  private epoch = 0;
  /** Chunk id → rowid of every row held for the model, including rows whose vector could not be decoded. */
  private known = new Map<number, number>();
  private ids: number[] = [];
  private vectors: Float32Array[] = [];
  private norms: number[] = [];
  /** The highest rowid held and its chunk id. */
  private tailRowid = 0;
  private tailChunk = 0;
  private loading: Promise<void> = Promise.resolve();

  constructor(private readonly db: DatabaseSync) {}

  private changeSignal(): string {
    const written = this.db.prepare("SELECT total_changes() AS n").get() as { n: number };
    const committed = this.db.prepare("PRAGMA data_version").get() as { data_version: number };
    return `${written.n}:${committed.data_version}`;
  }

  private refresh(model: string): Promise<void> {
    const run = this.loading.then(() => this.follow(model));
    this.loading = run.catch((error: unknown) =>
      noteSuppressedError("project-knowledge-vector-cache.vector-cache", error, "best-effort")
    );
    return run;
  }

  private async follow(model: string): Promise<void> {
    const signal = this.changeSignal();
    if (model === this.model && signal === this.signal) return;
    if (model !== this.model) this.reset(model);
    const epoch = this.epoch;
    const slice = new CooperativeSlice(SLICE_MS);
    if (!this.tailIntact(model) && !(await this.reconcile(model, epoch, slice))) return;
    if (!(await this.loadSinceTail(model, epoch, slice))) return;
    if (this.rowCount(model) !== this.known.size && !(await this.reconcile(model, epoch, slice))) {
      return;
    }
    this.signal = signal;
  }

  /** Release the vectors (the table was emptied); a load in flight stops. */
  clear(): void {
    this.epoch += 1;
    this.reset("");
    this.signal = "";
  }

  private reset(model: string): void {
    this.model = model;
    this.known = new Map();
    this.ids = [];
    this.vectors = [];
    this.norms = [];
    this.tailRowid = 0;
    this.tailChunk = 0;
  }

  /**
   * Yield when the slice is used up; false if the cache was cleared meanwhile.
   * `weight` is the cost of the step just taken, in loop iterations.
   */
  private async pace(slice: CooperativeSlice, epoch: number, weight = STEPS_PER_CLOCK_READ) {
    if (slice.expired(weight)) await slice.yield();
    return epoch === this.epoch;
  }

  /** The highest row held is still where it was, so nothing was inserted below it. */
  private tailIntact(model: string): boolean {
    if (this.known.size === 0) return true;
    const row = this.db
      .prepare("SELECT chunk_id FROM project_knowledge_embeddings WHERE rowid = ? AND model = ?")
      .get(this.tailRowid, model) as { chunk_id: number } | undefined;
    return row?.chunk_id === this.tailChunk;
  }

  private rowCount(model: string): number {
    const row = this.db
      .prepare("SELECT COUNT(*) AS n FROM project_knowledge_embeddings WHERE model = ?")
      .get(model) as { n: number };
    return row.n;
  }

  private async loadSinceTail(
    model: string,
    epoch: number,
    slice: CooperativeSlice
  ): Promise<boolean> {
    const page = this.db.prepare(
      `SELECT rowid, chunk_id, vector FROM project_knowledge_embeddings
       WHERE model = ? AND rowid > ? ORDER BY rowid LIMIT ?`
    );
    for (;;) {
      const rows = rowsOf<EmbeddingRow>(page, model, this.tailRowid, LOAD_PAGE);
      this.append(rows);
      if (rows.length < LOAD_PAGE) return true;
      if (!(await this.pace(slice, epoch))) return false;
    }
  }

  /**
   * Make the held rows the table's rows: walk the chunk ids of the model (the
   * primary-key index covers them; `+model` keeps the planner on it), drop what
   * vanished and load what is not held yet.
   */
  private async reconcile(model: string, epoch: number, slice: CooperativeSlice): Promise<boolean> {
    const present = new Set<number>();
    const walk = this.db.prepare(
      `SELECT chunk_id FROM project_knowledge_embeddings
       WHERE chunk_id > ? AND +model = ? ORDER BY chunk_id LIMIT ?`
    );
    for (let after = 0; ;) {
      const rows = rowsOf<{ chunk_id: number }>(walk, after, model, ID_PAGE);
      for (const row of rows) present.add(row.chunk_id);
      if (rows.length < ID_PAGE) break;
      after = rows[rows.length - 1]!.chunk_id;
      if (!(await this.pace(slice, epoch))) return false;
    }
    if (!(await this.drop(present, epoch, slice))) return false;
    const unseen: number[] = [];
    for (const id of present) {
      if (!this.known.has(id)) unseen.push(id);
      if (!(await this.pace(slice, epoch, 1))) return false;
    }
    const load = this.db.prepare(
      `SELECT rowid, chunk_id, vector FROM project_knowledge_embeddings
       WHERE model = ? AND chunk_id IN (SELECT value FROM json_each(?))`
    );
    for (let from = 0; from < unseen.length; from += LOAD_PAGE) {
      const ids = JSON.stringify(unseen.slice(from, from + LOAD_PAGE));
      this.append(rowsOf<EmbeddingRow>(load, model, ids));
      if (!(await this.pace(slice, epoch))) return false;
    }
    return true;
  }

  /**
   * Forget the rows that are no longer in `present`. The arrays are replaced,
   * not edited, so a scoring pass in flight keeps a consistent view; the new
   * ones are built across yields and installed at once.
   */
  private async drop(
    present: ReadonlySet<number>,
    epoch: number,
    slice: CooperativeSlice
  ): Promise<boolean> {
    const gone: number[] = [];
    let tailRowid = 0;
    let tailChunk = 0;
    for (const [id, rowid] of this.known) {
      if (!present.has(id)) gone.push(id);
      else if (rowid > tailRowid) [tailRowid, tailChunk] = [rowid, id];
      if (!(await this.pace(slice, epoch, 1))) return false;
    }
    if (gone.length === 0) return true;
    const ids: number[] = [];
    const vectors: Float32Array[] = [];
    const norms: number[] = [];
    for (let slot = 0; slot < this.ids.length; slot++) {
      const id = this.ids[slot]!;
      if (present.has(id)) {
        ids.push(id);
        vectors.push(this.vectors[slot]!);
        norms.push(this.norms[slot]!);
      }
      if (!(await this.pace(slice, epoch, 1))) return false;
    }
    for (const id of gone) this.known.delete(id);
    [this.ids, this.vectors, this.norms] = [ids, vectors, norms];
    [this.tailRowid, this.tailChunk] = [tailRowid, tailChunk];
    return true;
  }

  private noteRow(chunkId: number, rowid: number): void {
    if (rowid <= this.tailRowid) return;
    this.tailRowid = rowid;
    this.tailChunk = chunkId;
  }

  private append(rows: EmbeddingRow[]): void {
    for (const entry of rows) {
      const held = this.known.has(entry.chunk_id);
      this.known.set(entry.chunk_id, entry.rowid);
      this.noteRow(entry.chunk_id, entry.rowid);
      if (held) continue;
      const vector = decodeVector(entry.vector);
      if (!vector) continue;
      let norm = 0;
      for (const v of vector) norm += v * v;
      this.ids.push(entry.chunk_id);
      this.vectors.push(vector);
      this.norms.push(Math.sqrt(norm));
    }
  }

  /** Top chunk ids by cosine similarity over ALL vectors of the model. */
  async topIds(
    model: string,
    query: Float32Array,
    limit: number
  ): Promise<Array<{ id: number; score: number }>> {
    await this.refresh(model);
    let queryNorm = 0;
    for (const v of query) queryNorm += v * v;
    queryNorm = Math.sqrt(queryNorm);
    if (queryNorm === 0) return [];
    const q = Float64Array.from(query);
    const { ids, vectors, norms, epoch } = this;
    const count = vectors.length;
    const top = new BoundedTopK(Math.min(Math.max(0, limit), count));
    const slice = new CooperativeSlice(SLICE_MS);
    for (let slot = 0; slot < count; slot++) {
      if (slice.expired()) await slice.yield();
      const norm = norms[slot]!;
      if (norm === 0) continue;
      const vector = vectors[slot]!;
      const len = Math.min(vector.length, q.length);
      let dot = 0;
      for (let i = 0; i < len; i++) dot += vector[i]! * q[i]!;
      top.offer(dot / (norm * queryNorm), slot);
    }
    if (epoch !== this.epoch) return [];
    return top.drain().map(({ index, score }) => ({ id: ids[index]!, score }));
  }
}
