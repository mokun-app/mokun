/**
 * The worker's stand-ins for what stays with the index's owner: the embedding
 * model, the progress tracker and the pass controls. Each forwards over the
 * endpoint, so the store code runs against the interfaces it always had.
 */

import type {
  EmbeddingKind,
  EmbeddingProvider,
  EmbedOptions
} from "../embeddings/embedding-provider.js";
import type { WorkerEndpoint } from "../embeddings/worker-rpc-endpoint.js";
import {
  unpackVectors,
  type EmbedRows,
  type KnowledgeEvents,
  type KnowledgeReverseCalls
} from "./project-knowledge-protocol.js";
import type { FolderIndexProgressSink } from "./project-knowledge-progress-types.js";
import type { ProjectKnowledgeSyncControl } from "./project-knowledge-types.js";

function callOwner<M extends keyof KnowledgeReverseCalls>(
  endpoint: WorkerEndpoint,
  method: M,
  args: KnowledgeReverseCalls[M]["args"]
): Promise<KnowledgeReverseCalls[M]["result"]> {
  return endpoint.call(method, args) as Promise<KnowledgeReverseCalls[M]["result"]>;
}

/** The owner's provider, reached by message; `id` and `dimensions` were read there at spawn. */
export class RemoteEmbeddingProvider implements EmbeddingProvider {
  private warmed = false;

  constructor(
    private readonly endpoint: WorkerEndpoint,
    readonly id: string,
    readonly dimensions: number
  ) {}

  isReady(): boolean {
    return this.warmed;
  }

  async warmup(): Promise<void> {
    await callOwner(this.endpoint, "warmup", undefined);
    this.warmed = true;
  }

  async embed(
    texts: string[],
    kind: EmbeddingKind = "document",
    options?: EmbedOptions
  ): Promise<number[][]> {
    const rows: EmbedRows = await callOwner(this.endpoint, "embed", {
      texts,
      kind,
      ...(options?.lane ? { lane: options.lane } : {})
    });
    return unpackVectors(rows);
  }
}

/**
 * Records a pass's progress calls and sends them as one `progress` event per
 * turn of the event loop; the owner replays them on its tracker, whose own
 * coalescing stays the only throttle. Of a batch only the last `fileStarted`
 * is sent: it names a file, and the next `fileDone` supersedes it.
 */
export class RemoteProgressSink implements FolderIndexProgressSink {
  private calls: Array<[string, unknown[]]> = [];
  private scheduled = false;

  constructor(
    private readonly endpoint: WorkerEndpoint,
    private readonly passId: number
  ) {}

  beginScan = (...args: Parameters<FolderIndexProgressSink["beginScan"]>) =>
    this.record("beginScan", args);
  endScan = (...args: Parameters<FolderIndexProgressSink["endScan"]>) =>
    this.record("endScan", args);
  fileStarted = (...args: Parameters<FolderIndexProgressSink["fileStarted"]>) =>
    this.record("fileStarted", args);
  fileDone = (...args: Parameters<FolderIndexProgressSink["fileDone"]>) =>
    this.record("fileDone", args);
  setBudget = (...args: Parameters<FolderIndexProgressSink["setBudget"]>) =>
    this.record("setBudget", args);
  extractionDone = (...args: Parameters<FolderIndexProgressSink["extractionDone"]>) =>
    this.record("extractionDone", args);
  embeddingModelReady = (...args: Parameters<FolderIndexProgressSink["embeddingModelReady"]>) =>
    this.record("embeddingModelReady", args);
  embeddingBatchDone = (...args: Parameters<FolderIndexProgressSink["embeddingBatchDone"]>) =>
    this.record("embeddingBatchDone", args);
  finish = (...args: Parameters<FolderIndexProgressSink["finish"]>) => this.record("finish", args);

  /** Sends what is recorded now; a request calls it before it replies, so its events precede the reply. */
  flush(): void {
    this.scheduled = false;
    if (this.calls.length === 0) return;
    const lastStarted = this.calls.findLastIndex(([method]) => method === "fileStarted");
    const calls = this.calls.filter(([method], i) => method !== "fileStarted" || i === lastStarted);
    this.calls = [];
    this.endpoint.emit("progress", {
      passId: this.passId,
      calls
    } satisfies KnowledgeEvents["progress"]);
  }

  private record(method: keyof FolderIndexProgressSink, args: unknown[]): void {
    this.calls.push([method, args]);
    if (this.scheduled) return;
    this.scheduled = true;
    setImmediate(() => this.flush());
  }
}

/** `waitIfPaused` asks the owner; the reply carries the paths that should jump the queue. */
export class RemoteSyncControl implements ProjectKnowledgeSyncControl {
  constructor(
    private readonly endpoint: WorkerEndpoint,
    private readonly passId: number
  ) {}

  async waitIfPaused(): Promise<ReadonlySet<string>> {
    const { priority } = await callOwner(this.endpoint, "control.wait", { passId: this.passId });
    return new Set(priority);
  }
}
