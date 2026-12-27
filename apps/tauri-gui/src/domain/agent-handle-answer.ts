/** A `suggestAgentName` result: whether the handle asked about can be saved, else why, and a free one. */

import { isRecord } from "./is-record.js";

export interface AgentHandleAnswer {
  /** The handle asked about when it can be saved, else a free one near it (or for the title). */
  name: string;
  valid: boolean;
  /** Why not, in the runtime's words; null for a valid handle and for an empty one. */
  reason: string | null;
}

export function readHandleAnswer(result: unknown): AgentHandleAnswer | null {
  if (!isRecord(result) || result.success !== true) return null;
  const { name, reason } = result;
  if (typeof name !== "string" || name === "") return null;
  return {
    name,
    valid: result.valid !== false,
    reason: typeof reason === "string" && reason !== "" ? reason : null
  };
}
