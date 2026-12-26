/**
 * Embeddings of untrusted chunks — the semantic companion to the shingle
 * ledger — and the embedding work that has not landed yet.
 */

import { noteSuppressedError } from "../../utils/unknown-error.js";

/**
 * Untrusted embedding windows kept per run. A long result fills up to 48
 * windows (`semantic-provenance.ts`), so this holds about twenty such results;
 * at 768 dimensions that is ~6 MB, and a query window scans it in under 5 ms.
 * @provenance cap
 */
export const MAX_LEDGER_EMBEDDINGS = 1_024;

export class UntrustedEmbeddings {
  /** Embeddings of untrusted chunks, oldest first. */
  private readonly vectors: number[][] = [];
  /** Embedding batches started but not yet noted — every reader of the vectors settles these first. */
  private readonly pendingWork = new Set<Promise<void>>();
  private readonly deferredWork: Array<() => Promise<void>> = [];

  /**
   * Record the embedding of an untrusted chunk. Bounded FIFO, like the shingles:
   * the newest content is the content a live injected action would mirror.
   */
  note(vector: readonly number[]): void {
    if (vector.length === 0) return;
    this.vectors.push([...vector]);
    while (this.vectors.length > MAX_LEDGER_EMBEDDINGS) this.vectors.shift();
  }

  /**
   * Register embedding work that will call `note`, so the record step can start
   * it without waiting: the guard that reads the vectors settles it first. A
   * failure is best-effort — the shingle signal stays.
   */
  trackWork(work: Promise<void>): void {
    const tracked: Promise<void> = work
      .catch((error: unknown) =>
        noteSuppressedError("untrusted-embeddings.embedding-work", error, "best-effort")
      )
      .finally(() => this.pendingWork.delete(tracked));
    this.pendingWork.add(tracked);
  }

  /**
   * Embedding work for content that is not in the model's next turn (a replayed
   * history): it starts with the first reader of the vectors, so a session that
   * never reaches a sink pays nothing for it.
   */
  deferWork(start: () => Promise<void>): void {
    this.deferredWork.push(start);
  }

  /** Every vector, once all work started so far has landed. */
  async settled(): Promise<readonly number[][]> {
    for (const start of this.deferredWork.splice(0)) this.trackWork(start());
    while (this.pendingWork.size > 0) await Promise.all([...this.pendingWork]);
    return this.vectors;
  }
}
