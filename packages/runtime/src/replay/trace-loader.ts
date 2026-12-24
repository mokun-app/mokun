import { readFile } from "node:fs/promises";

import { REPLAY_TRACE_VERSION, type ReplayTraceEventV1 } from "../agent/trace/types.js";

/**
 * Session events JSONL is mixed: replay owns `type`, usage ledger owns
 * `kind: "usage"`. Readers filter by their discriminator — do not mint a
 * second sidecar for usage.
 */
export function isReplayTraceEvent(parsed: unknown): parsed is ReplayTraceEventV1 {
  if (!parsed || typeof parsed !== "object") return false;
  const record = parsed as { type?: unknown; kind?: unknown };
  if (record.kind === "usage") return false;
  return typeof record.type === "string" && record.type.length > 0;
}

export async function loadReplayTrace(filePath: string): Promise<ReplayTraceEventV1[]> {
  const text = await readFile(filePath, "utf8");
  const lines = text.split("\n");
  const events: ReplayTraceEventV1[] = [];
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]?.trim();
    if (!line) continue;
    try {
      const parsed: unknown = JSON.parse(line);
      if (!isReplayTraceEvent(parsed)) continue;
      events.push(parsed);
    } catch (error) {
      const isTrailingPartial = index === lines.length - 1 && !text.endsWith("\n");
      if (isTrailingPartial) break;
      throw new Error(`Invalid replay trace JSON on line ${index + 1}: ${String(error)}`);
    }
  }
  const header = events[0];
  if (!header || header.type !== "trace_header" || header.version !== REPLAY_TRACE_VERSION) {
    throw new Error(`Unsupported replay trace (expected version ${REPLAY_TRACE_VERSION})`);
  }
  let previous = 0;
  for (const event of events.slice(1)) {
    if (!("sequence" in event) || event.sequence <= previous) {
      throw new Error("Replay trace sequence is missing or not strictly increasing");
    }
    previous = event.sequence;
  }
  return events;
}
