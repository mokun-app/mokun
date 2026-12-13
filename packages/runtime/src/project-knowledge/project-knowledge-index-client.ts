/**
 * The owner's side of the knowledge index: implements `KnowledgeIndex` by
 * talking to the thread that holds the store. What stays here is what must not
 * be duplicated or blocked: the one embedding model (query embeds, and the
 * worker's document embeds by reverse call), the reranker, the progress
 * tracker and the pass controls of the caller.
 *
 * Ordering: calls and `configure` share one FIFO port and the store answers
 * after it committed, so `await syncPaths(...)` followed by `search(...)` sees
 * the write, exactly as with the in-process class.
 */

import { getLocalEmbeddingProvider } from "../embeddings/local-embedding-provider.js";
import type { EmbeddingProvider } from "../embeddings/embedding-provider.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { KnowledgeIndexClosedError } from "./project-knowledge-errors.js";
import type {
  KnowledgeCandidateQuery,
  KnowledgeIndex,
  KnowledgeSearchOptions,
  KnowledgeSyncOptions
} from "./project-knowledge-index-types.js";
import type { FolderIndexProgressSink } from "./project-knowledge-progress.js";
import {
  isProgressSinkMethod,
  KNOWLEDGE_PROTOCOL_VERSION,
  packVectors,
  type KnowledgeCallName,
  type KnowledgeCalls,
  type KnowledgeEvents,
  type KnowledgePassRef,
  type KnowledgeReverseCalls,
  type KnowledgeSyncWire,
  type KnowledgeWorkerInit
} from "./project-knowledge-protocol.js";
import { searchKnowledge } from "./project-knowledge-query.js";
import type { KnowledgeHostHooks, KnowledgeTransport } from "./project-knowledge-worker-host.js";
import type {
  KnowledgeMigrationProgress,
  ProjectKnowledgeIndexOptions,
  ProjectKnowledgeRerankerConfig,
  ProjectKnowledgeRetrievalConfig,
  ProjectKnowledgeSearchResult,
  ProjectKnowledgeSource,
  ProjectKnowledgeSyncControl,
  ProjectKnowledgeSyncOptions
} from "./project-knowledge-types.js";

/** What the owner keeps for a pass while the worker may still call back into it. */
interface PassEntry {
  progress: FolderIndexProgressSink | undefined;
  control: ProjectKnowledgeSyncControl | undefined;
  /** The `sync` call returned; the vector backfill may still report. */
  settled: boolean;
}

export type KnowledgeTransportFactory = (hooks: KnowledgeHostHooks) => KnowledgeTransport;

function syncWire(
  options: ProjectKnowledgeSyncOptions & { waitForVectors?: boolean }
): KnowledgeSyncWire {
  const { maxFiles, maxDepth, maxFileBytes, sizeBudget, waitForVectors } = options;
  return {
    ...(maxFiles !== undefined ? { maxFiles } : {}),
    ...(maxDepth !== undefined ? { maxDepth } : {}),
    ...(maxFileBytes !== undefined ? { maxFileBytes } : {}),
    ...(sizeBudget ? { sizeBudget } : {}),
    ...(waitForVectors !== undefined ? { waitForVectors } : {})
  };
}

export class KnowledgeIndexClient implements KnowledgeIndex {
  private readonly provider: EmbeddingProvider;
  private readonly transport: KnowledgeTransport;
  private readonly passes = new Map<number, PassEntry>();
  private nextPassId = 1;
  private embeddingsEnabled: boolean;
  private reranker: ProjectKnowledgeRerankerConfig | undefined;
  private folderRerank = false;
  private closed = false;

  constructor(
    private readonly options: ProjectKnowledgeIndexOptions,
    makeTransport: KnowledgeTransportFactory
  ) {
    this.provider = options.embeddingProvider ?? getLocalEmbeddingProvider();
    this.embeddingsEnabled = options.embeddingsEnabled ?? false;
    this.reranker = options.reranker;
    this.transport = makeTransport({
      init: () => this.init(),
      onEvent: (event, data) => this.onEvent(event, data),
      onRequest: (method, args) => this.onReverseCall(method, args),
      onDown: () => this.onWorkerDown()
    });
  }

  private init(): KnowledgeWorkerInit {
    const { workspaceRoot, dbPath, sizeBudget, documentCacheDir } = this.options;
    return {
      protocol: KNOWLEDGE_PROTOCOL_VERSION,
      options: {
        workspaceRoot,
        embeddingsEnabled: this.embeddingsEnabled,
        ...(dbPath ? { dbPath } : {}),
        ...(sizeBudget ? { sizeBudget } : {}),
        ...(documentCacheDir ? { documentCacheDir } : {})
      },
      provider: { id: this.provider.id, dimensions: this.provider.dimensions },
      migrationProgress: this.options.onMigrationProgress !== undefined
    };
  }

  whenReady(): Promise<void> {
    return this.call("whenReady", undefined);
  }

  configure(config: ProjectKnowledgeRetrievalConfig): void {
    this.embeddingsEnabled = config.embeddingsEnabled ?? false;
    this.folderRerank = config.folderRerank ?? false;
    this.reranker = config.reranker;
    if (!this.closed) {
      this.transport.notify("configure", { embeddingsEnabled: this.embeddingsEnabled });
    }
  }

  isEmbeddingsEnabled(): boolean {
    return this.embeddingsEnabled;
  }

  async close(): Promise<void> {
    this.closed = true;
    this.passes.clear();
    await this.transport.close();
  }

  status() {
    return this.call("status", undefined);
  }

  storage() {
    return this.call("storage", undefined);
  }

  countFilesUnder(folder: string) {
    return this.call("countFilesUnder", folder);
  }

  isPaused() {
    return this.call("isPaused", undefined);
  }

  setPaused(paused: boolean) {
    return this.call("setPaused", paused);
  }

  clear() {
    return this.call("clear", undefined);
  }

  sourceStatus(sources: readonly ProjectKnowledgeSource[]) {
    return this.call("sourceStatus", [...sources]);
  }

  async sync(sources: ProjectKnowledgeSource[], options: KnowledgeSyncOptions = {}) {
    const pass = this.openPass(options);
    try {
      return await this.call(
        "sync",
        { sources, ...syncWire(options), ...(pass ? { pass: pass.ref } : {}) },
        options.signal
      );
    } catch (error) {
      if (pass) this.passes.delete(pass.ref.id);
      throw error;
    } finally {
      if (pass) pass.entry.settled = true;
    }
  }

  syncPaths(
    paths: Iterable<string>,
    sources: ProjectKnowledgeSource[],
    options: ProjectKnowledgeSyncOptions & { waitForVectors?: boolean } = {}
  ) {
    return this.call("syncPaths", { paths: [...paths], sources, ...syncWire(options) });
  }

  pruneOutside(retainedRoots: readonly string[]) {
    return this.call("pruneOutside", [...retainedRoots]);
  }

  vectorsDrained() {
    return this.call("vectorsDrained", undefined);
  }

  search(query: string, limit = 8, options: KnowledgeSearchOptions = {}) {
    return searchKnowledge(
      (request) => this.searchCandidates(request),
      this.provider,
      {
        embeddingsEnabled: this.embeddingsEnabled,
        reranker: this.reranker,
        folderRerank: this.folderRerank
      },
      query,
      limit,
      options
    );
  }

  searchFts(query: string, limit: number) {
    return this.call("searchFts", { query, limit });
  }

  private searchCandidates(
    request: KnowledgeCandidateQuery
  ): Promise<ProjectKnowledgeSearchResult[]> {
    // The vector is the caller's own copy; moving it saves the clone.
    const transfer = request.queryVector ? [request.queryVector.buffer as ArrayBuffer] : [];
    return this.call("searchCandidates", request, undefined, transfer);
  }

  private call<M extends KnowledgeCallName>(
    method: M,
    args: KnowledgeCalls[M]["args"],
    signal?: AbortSignal,
    transfer?: ArrayBuffer[]
  ): Promise<KnowledgeCalls[M]["result"]> {
    if (this.closed) return Promise.reject(new KnowledgeIndexClosedError());
    return this.transport.call(method, args, {
      ...(signal ? { signal } : {}),
      ...(transfer ? { transfer } : {})
    });
  }

  /**
   * The sink and control stay here and the worker names them by id. A pass the
   * vector backfill still reports on outlives its `sync` call, so an entry goes
   * when its `finish` is replayed, or when a newer pass makes it obsolete.
   */
  private openPass(
    options: KnowledgeSyncOptions
  ): { ref: KnowledgePassRef; entry: PassEntry } | undefined {
    const { progress, control } = options;
    if (!progress && !control) return undefined;
    for (const [id, entry] of this.passes) if (entry.settled) this.passes.delete(id);
    const ref = {
      id: this.nextPassId++,
      progress: progress !== undefined,
      control: control !== undefined
    };
    const entry: PassEntry = { progress, control, settled: false };
    this.passes.set(ref.id, entry);
    return { ref, entry };
  }

  /** A pass the vector backfill was still reporting on ends with the worker: its tracker must not wait for a `finish` that cannot come. */
  private onWorkerDown(): void {
    const passes = [...this.passes.values()];
    this.passes.clear();
    for (const { progress } of passes) progress?.finish("The index worker stopped");
  }

  private onEvent(event: string, data: unknown): void {
    if (event === "progress") this.replayProgress(data as KnowledgeEvents["progress"]);
    else if (event === "migration") {
      this.options.onMigrationProgress?.(data as KnowledgeMigrationProgress);
    }
  }

  private replayProgress({ passId, calls }: KnowledgeEvents["progress"]): void {
    const sink = this.passes.get(passId)?.progress;
    if (!sink) return;
    for (const [method, args] of calls) {
      if (!isProgressSinkMethod(method)) continue;
      try {
        (sink[method] as (...replayed: unknown[]) => void)(...args);
      } catch (error) {
        noteSuppressedError("knowledge-client.progress", error, "best-effort");
      }
      if (method === "finish") this.passes.delete(passId);
    }
  }

  private async onReverseCall(method: string, args: unknown) {
    switch (method) {
      case "embed": {
        const { texts, kind, lane } = args as KnowledgeReverseCalls["embed"]["args"];
        const rows = packVectors(
          await this.provider.embed(texts, kind, lane ? { lane } : undefined)
        );
        return { result: rows, transfer: [rows.data.buffer as ArrayBuffer] };
      }
      case "warmup":
        await this.provider.warmup();
        return { result: undefined };
      case "control.wait": {
        const { passId } = args as KnowledgeReverseCalls["control.wait"]["args"];
        const control = this.passes.get(passId)?.control;
        const priority = (await control?.waitIfPaused()) ?? new Set<string>();
        return { result: { priority: [...priority] } };
      }
      default:
        throw new Error(`unknown reverse call "${method}"`);
    }
  }
}
