import type { IpcServerDeps } from "../ipc-server-deps.js";
import type { ProjectKnowledgeSourceStatus } from "../../project-knowledge/project-knowledge-types.js";
import type { IpcMethodMap } from "../protocol.js";

type KnowledgeStatus = IpcMethodMap["getProjectKnowledgeStatus"]["result"];

/** What a set of sources holds in total; the newest failure among them is the error. */
function totalsOfSources(sources: readonly ProjectKnowledgeSourceStatus[]) {
  const lastIndexedAt = sources.reduce<number | null>(
    (latest, source) =>
      source.lastIndexedAt !== null && (latest === null || source.lastIndexedAt > latest)
        ? source.lastIndexedAt
        : latest,
    null
  );
  return {
    fileCount: sources.reduce((sum, source) => sum + source.fileCount, 0),
    chunkCount: sources.reduce((sum, source) => sum + source.chunkCount, 0),
    lastIndexedAt,
    lastError: sources.flatMap((source) => source.errors)[0]?.error ?? null
  };
}

/** The Customize › Index overview: counts per folder, storage, vectors, pause. */
export async function projectKnowledgeStatus(
  deps: Pick<
    IpcServerDeps,
    "getProjectKnowledgeEnabled" | "getProjectKnowledgeIndex" | "getProjectKnowledgeSources"
  >,
  workspaceRoot?: string
): Promise<KnowledgeStatus> {
  const enabled = deps.getProjectKnowledgeEnabled?.(workspaceRoot) ?? true;
  const index = deps.getProjectKnowledgeIndex?.();
  if (!index) {
    return {
      available: false,
      enabled,
      fileCount: 0,
      chunkCount: 0,
      lastIndexedAt: null,
      lastError: null,
      sources: [],
      other: null,
      storageBytes: 0,
      embeddedChunkCount: 0,
      embeddableChunkCount: 0,
      embeddingsEnabled: false,
      paused: false
    };
  }
  const [status, breakdown, storage, paused] = await Promise.all([
    index.status(),
    index.sourceStatus((await deps.getProjectKnowledgeSources?.(workspaceRoot)) ?? []),
    index.storage(),
    index.isPaused()
  ]);
  // The index is one store shared by every project: a project named by the
  // client reports only what its own sources hold, never another chat's rows
  // or failures. Without a name it is the whole index (the overview's total).
  const own = workspaceRoot === undefined ? undefined : totalsOfSources(breakdown.sources);
  return {
    available: true,
    enabled,
    fileCount: own?.fileCount ?? status.fileCount,
    chunkCount: own?.chunkCount ?? status.chunkCount,
    lastIndexedAt: own ? own.lastIndexedAt : status.lastIndexedAt,
    lastError: own ? own.lastError : status.lastError,
    sources: breakdown.sources,
    other: own ? null : breakdown.other,
    storageBytes: storage.storageBytes,
    embeddedChunkCount: storage.embeddedChunkCount,
    embeddableChunkCount: storage.embeddableChunkCount,
    embeddingsEnabled: index.isEmbeddingsEnabled(),
    paused,
    ...(status.budget ? { budget: status.budget } : {})
  };
}

export function clearProjectKnowledgeIndex(
  deps: Pick<IpcServerDeps, "clearProjectKnowledgeIndex">,
  rebuild: boolean
): Promise<IpcMethodMap["clearProjectKnowledgeIndex"]["result"]> {
  if (!deps.clearProjectKnowledgeIndex) {
    throw new Error("clearProjectKnowledgeIndex not available");
  }
  return deps.clearProjectKnowledgeIndex({ rebuild });
}
