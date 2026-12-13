/**
 * Two-lane FIFO gate for the shared in-process embedding model.
 *
 * Everything embeds through one CPU-bound ONNX session (memory retrieval,
 * chat-intent fallback, session-transcript indexing, knowledge sync, tool
 * rerank). Bulk indexing jobs run for minutes on slower machines and would
 * starve the per-submit QUERY embed past its retrieval deadline, degrading
 * semantic memory to lexical.
 *
 * The scheduler serializes batches and lets the interactive lane overtake the
 * bulk lane at every batch boundary: a bulk job releases the slot between its
 * batches, so a query embed waits for at most ONE in-flight batch instead of
 * the whole job. Serialization costs no real throughput — concurrent
 * session.run calls contend for the same intra-op threadpool anyway.
 *
 * The lane is a scheduling decision, not a prompt kind: a caller whose user
 * turn waits on document embeds (contrastive prototypes, repo-map file docs)
 * picks "interactive" through `EmbedOptions.lane`. An interactive job keeps its
 * priority between its own batches, so it waits for at most one bulk batch in
 * total.
 */
export type EmbedLane = "interactive" | "bulk";

/** The lane an embed runs on: an explicit one, else queries interactive and documents bulk. */
export function resolveEmbedLane(kind: "query" | "document", lane?: EmbedLane): EmbedLane {
  return lane ?? (kind === "query" ? "interactive" : "bulk");
}

export class EmbedLaneScheduler {
  private readonly interactive: Array<() => void> = [];
  private readonly bulk: Array<() => void> = [];
  private active = false;

  /** Run one unit of work (a single model batch) on the given lane. */
  async run<T>(lane: EmbedLane, task: () => Promise<T>): Promise<T> {
    await this.acquire(lane);
    try {
      return await task();
    } finally {
      this.release();
    }
  }

  private acquire(lane: EmbedLane): Promise<void> {
    if (!this.active) {
      this.active = true;
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      (lane === "interactive" ? this.interactive : this.bulk).push(resolve);
    });
  }

  private release(): void {
    const interactive = this.interactive.shift();
    if (interactive) {
      interactive(); // hand the slot over — stays active
    } else if (this.bulk.length > 0) {
      // The batch that just finished queues its successor within this turn of
      // the event loop; without the hop a multi-batch interactive job would
      // hand the slot to a bulk batch between each pair of its own batches.
      setImmediate(() => {
        const next = this.interactive.shift() ?? this.bulk.shift();
        if (next) next();
        else this.active = false;
      });
    } else {
      this.active = false;
    }
  }
}
