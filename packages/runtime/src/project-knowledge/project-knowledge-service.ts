/**
 * The store's side of the protocol: opens the real `ProjectKnowledgeIndex` on
 * whatever thread this runs on (a worker, or the owner's own thread behind the
 * loopback) and maps each call onto it. The embedding model, the progress
 * tracker and the pass controls are reached through `project-knowledge-remote-ports.ts`.
 */

import { noteSuppressedError, toError } from "../utils/unknown-error.js";
import { WorkerEndpoint } from "../embeddings/worker-rpc-endpoint.js";
import type { RpcPort } from "../embeddings/worker-rpc-wire.js";
import { ProjectKnowledgeIndex } from "./project-knowledge-index.js";
import type { KnowledgeSyncOptions } from "./project-knowledge-index-types.js";
import {
  KNOWLEDGE_PROTOCOL_VERSION,
  type KnowledgeCallName,
  type KnowledgeCalls,
  type KnowledgeEvents,
  type KnowledgeNotifications,
  type KnowledgePassRef,
  type KnowledgeWorkerInit
} from "./project-knowledge-protocol.js";
import {
  RemoteEmbeddingProvider,
  RemoteProgressSink,
  RemoteSyncControl
} from "./project-knowledge-remote-ports.js";

type Handlers = {
  [M in KnowledgeCallName]: (
    args: KnowledgeCalls[M]["args"],
    context: { signal: AbortSignal }
  ) => Promise<KnowledgeCalls[M]["result"]>;
};

export interface RunningKnowledgeService {
  /** Closes the store; a thread that ends takes it down anyway, a loopback needs this. */
  dispose(): void;
}

/** Wires one index to `port`. An index that fails to open answers every call with that failure. */
export function startKnowledgeService(
  init: KnowledgeWorkerInit,
  port: RpcPort
): RunningKnowledgeService {
  if (init.protocol !== KNOWLEDGE_PROTOCOL_VERSION) {
    throw new Error(`knowledge protocol ${init.protocol} is not ${KNOWLEDGE_PROTOCOL_VERSION}`);
  }
  const endpoint = new WorkerEndpoint(port);
  let opened: ProjectKnowledgeIndex | Error;
  try {
    opened = new ProjectKnowledgeIndex({
      ...init.options,
      embeddingProvider: new RemoteEmbeddingProvider(
        endpoint,
        init.provider.id,
        init.provider.dimensions
      ),
      ...(init.migrationProgress
        ? {
            onMigrationProgress: (progress) =>
              endpoint.emit("migration", progress satisfies KnowledgeEvents["migration"])
          }
        : {})
    });
  } catch (error) {
    opened = toError(error);
  }
  const handlers: Handlers =
    opened instanceof Error ? failingHandlers(opened) : indexHandlers(opened, endpoint);
  endpoint.serve<KnowledgeCalls>(handlers, (method, args) => {
    if (method === "configure" && !(opened instanceof Error)) {
      opened.configure(args as KnowledgeNotifications["configure"]);
    }
  });
  return {
    dispose: () => {
      if (opened instanceof Error) return;
      // Already closed by a `close` call: closing the database twice throws.
      opened
        .close()
        .catch((error: unknown) =>
          noteSuppressedError("knowledge-service.dispose", error, "probe")
        );
    }
  };
}

function failingHandlers(error: Error): Handlers {
  const fail = (): Promise<never> => Promise.reject(error);
  return {
    whenReady: fail,
    status: fail,
    storage: fail,
    countFilesUnder: fail,
    isPaused: fail,
    setPaused: fail,
    clear: fail,
    sourceStatus: fail,
    sync: fail,
    syncPaths: fail,
    pruneOutside: fail,
    vectorsDrained: fail,
    searchCandidates: fail,
    searchFts: fail,
    close: () => Promise.resolve(undefined)
  };
}

/** The sink and control of a pass, or none when the owner kept both to itself. */
function passParts(
  endpoint: WorkerEndpoint,
  pass: KnowledgePassRef | undefined
): Pick<KnowledgeSyncOptions, "progress" | "control"> & { sink?: RemoteProgressSink } {
  if (!pass) return {};
  const sink = pass.progress ? new RemoteProgressSink(endpoint, pass.id) : undefined;
  return {
    ...(sink ? { progress: sink, sink } : {}),
    ...(pass.control ? { control: new RemoteSyncControl(endpoint, pass.id) } : {})
  };
}

function indexHandlers(index: ProjectKnowledgeIndex, endpoint: WorkerEndpoint): Handlers {
  return {
    whenReady: () => index.whenReady(),
    status: () => index.status(),
    storage: () => index.storage(),
    countFilesUnder: (folder) => index.countFilesUnder(folder),
    isPaused: () => index.isPaused(),
    setPaused: (paused) => index.setPaused(paused),
    clear: () => index.clear(),
    sourceStatus: (sources) => index.sourceStatus(sources),
    sync: async ({ sources, pass, ...options }, { signal }) => {
      const { sink, ...parts } = passParts(endpoint, pass);
      try {
        return await index.sync(sources, { ...options, ...parts, signal });
      } finally {
        sink?.flush();
      }
    },
    syncPaths: ({ paths, sources, ...options }) => index.syncPaths(paths, sources, options),
    pruneOutside: (roots) => index.pruneOutside(roots),
    vectorsDrained: () => index.vectorsDrained(),
    searchCandidates: (request) => index.searchCandidates(request),
    searchFts: ({ query, limit }) => index.searchFts(query, limit),
    close: () => index.close()
  };
}
