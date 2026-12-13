/**
 * Where imported memories go and how they are written: the memory of the
 * project a client names (the Mokun Chat space is a project too), through the
 * same `createWithSemanticDedup` every other write uses.
 */
import { SHARED_CHAT_PROJECT_ID } from "../chat/chat-session-layout.js";
import type { IpcServerDeps } from "../ipc/ipc-server-deps.js";
import { normalizeMemoryTags } from "../memory/memory-store-schema.js";
import type { MemoryService } from "../memory/memory-service.js";
import type { MemoryCategory, MemorySource } from "../memory/types.js";
import { graphemeCutIndex } from "../utils/text-segmentation.js";
import { asRecord } from "../utils/unknown-record.js";
import type { ImportApp } from "./import-bundle.js";

export type MemoryDeps = Pick<
  IpcServerDeps,
  "projectMemoryFor" | "memoryService" | "workspaceHash" | "listChatProjectRecords"
>;

export interface MemoryTarget {
  root: string;
  service: MemoryService;
  workspaceHash: string;
  /** Memory runs in that project right now; false for the Mokun Chat space until the user opts in. */
  active: boolean;
}

/** Longest topic taken from a memory's own text. @provenance design */
const TOPIC_MAX_CHARS = 60;

/** The folder of the Mokun Chat space, or undefined when the runtime keeps no project index. */
export function sharedChatRoot(
  deps: Pick<IpcServerDeps, "listChatProjectRecords">
): string | undefined {
  for (const record of deps.listChatProjectRecords?.() ?? []) {
    const row = asRecord(record);
    if (row?.id === SHARED_CHAT_PROJECT_ID && typeof row.rootPath === "string") return row.rootPath;
  }
  return undefined;
}

/** The memory of the project at `root`; undefined when this runtime has no memory service at all. */
export function resolveMemoryTarget(deps: MemoryDeps, root: string): MemoryTarget | undefined {
  const named = deps.projectMemoryFor?.(root);
  const service = named?.memoryService ?? deps.memoryService ?? null;
  const workspaceHash = named?.workspaceHash ?? deps.workspaceHash;
  if (!service || !workspaceHash) return undefined;
  return { root, service, workspaceHash, active: named?.memoryService != null };
}

export interface ImportedMemoryWrite {
  text: string;
  category?: MemoryCategory | undefined;
  /** ISO date the source recorded it. */
  date?: string | undefined;
  source: MemorySource;
  app: ImportApp;
  batchId: string;
}

/** Store one memory; the new id, or undefined when it only confirmed a memory that already existed. */
export async function writeImportedMemory(
  target: MemoryTarget,
  write: ImportedMemoryWrite
): Promise<string | undefined> {
  const topic = write.text
    .slice(0, graphemeCutIndex(write.text, TOPIC_MAX_CHARS))
    .replace(/\s+/g, " ");
  const recorded = write.date ? Date.parse(write.date) : NaN;
  const result = await target.service.createWithSemanticDedup({
    workspaceHash: target.workspaceHash,
    sessionId: `import-${write.batchId}`,
    category: write.category ?? "fact",
    topic,
    content: write.text,
    source: write.source,
    tags: normalizeMemoryTags([`imported:${write.app}`, `import:${write.batchId}`]),
    ...(Number.isFinite(recorded) ? { createdAt: Math.min(recorded, Date.now()) } : {})
  });
  return result.confirmedExisting ? undefined : result.record.id;
}
