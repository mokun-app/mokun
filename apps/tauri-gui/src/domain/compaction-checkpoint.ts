/**
 * Compaction checkpoint on a `context_compacted` row (runtime
 * `sessions/compaction-checkpoint-types.ts`): the stored side of a committed
 * context bridge. The row's `text` is already in the UI language.
 */
import { isRecord } from "./is-record.js";

export type CompactionStatus = "running" | "completed" | "failed";

/** One headed group of the digest card; `code` items are paths or identifiers drawn as chips. */
export interface CompactionDigestSection {
  heading: string;
  items: string[];
  code?: true;
}

export interface CompactionCheckpointView {
  status: CompactionStatus;
  /** `auto` | `manual` | `overflow` */
  trigger: string;
  /** The bridge text the model continued from; only a completed checkpoint has one. */
  summary?: string;
  /** The same bridge as headed sections; only a completed checkpoint has one, with at least one section. */
  digest?: CompactionDigestSection[];
  boundaryOrder?: number;
  replacedMessages?: number;
}

const STATUSES: ReadonlySet<string> = new Set(["running", "completed", "failed"]);

function readDigest(value: unknown): CompactionDigestSection[] {
  if (!Array.isArray(value)) return [];
  const sections: CompactionDigestSection[] = [];
  for (const entry of value) {
    if (!isRecord(entry) || typeof entry.heading !== "string" || !Array.isArray(entry.items)) {
      continue;
    }
    const items = entry.items
      .filter((item): item is string => typeof item === "string")
      .map((item) => item.trim())
      .filter((item) => item !== "");
    if (items.length === 0) continue;
    sections.push({
      heading: entry.heading.trim(),
      items,
      ...(entry.code === true ? { code: true as const } : {})
    });
  }
  return sections;
}

export function readCompactionCheckpoint(value: unknown): CompactionCheckpointView | null {
  if (!isRecord(value)) return null;
  if (typeof value.status !== "string" || !STATUSES.has(value.status)) return null;
  const checkpoint: CompactionCheckpointView = {
    status: value.status as CompactionStatus,
    trigger: typeof value.trigger === "string" ? value.trigger : "auto"
  };
  const summary = typeof value.summary === "string" ? value.summary.trim() : "";
  if (checkpoint.status === "completed" && summary) checkpoint.summary = summary;
  const digest = readDigest(value.digest);
  if (checkpoint.status === "completed" && digest.length > 0) checkpoint.digest = digest;
  if (typeof value.boundaryOrder === "number") checkpoint.boundaryOrder = value.boundaryOrder;
  if (typeof value.replacedMessages === "number") {
    checkpoint.replacedMessages = value.replacedMessages;
  }
  return checkpoint;
}
