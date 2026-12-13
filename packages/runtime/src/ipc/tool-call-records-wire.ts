/**
 * Wire projection for active-turn `toolCallRecords`.
 *
 * The GUI only needs identity + status + timestamps for reconnect/legacy rails.
 * Shipping full `arguments` / `result` bodies on every patch would duplicate
 * the hang class that messages avoid through deltas.
 */
import type { ToolCallRecord } from "../agent/tool-call-record.js";
import { truncate } from "../utils/text-utils.js";

export const MAX_TOOL_RECORD_ERROR_WIRE_CHARS = 160; // @provenance cap

export function projectToolCallRecordsLight(
  records: readonly ToolCallRecord[] | null | undefined
): ToolCallRecord[] {
  if (!records || records.length === 0) return [];
  return records.map((record) => ({
    id: record.id,
    toolName: record.toolName,
    arguments: "",
    status: record.status,
    createdAt: record.createdAt,
    ...(record.startedAt !== undefined ? { startedAt: record.startedAt } : {}),
    ...(record.finishedAt !== undefined ? { finishedAt: record.finishedAt } : {}),
    ...(record.error
      ? {
          error: truncate(record.error, MAX_TOOL_RECORD_ERROR_WIRE_CHARS, "")
        }
      : {})
  }));
}
