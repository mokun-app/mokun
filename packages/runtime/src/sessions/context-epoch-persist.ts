/**
 * Persisted Context Epoch snapshot: the baseline text and the values it
 * carries, and the notices the conversation opened with. A restored
 * conversation begins with those again, word for word, so a server that still
 * holds its text goes on where it ended. What was told later is left out: the
 * next submit tells what differs from the opening.
 */

import { asRecord } from "../utils/unknown-record.js";
import type { ContextSnapshot } from "../contracts/context-snapshot.js";

export const CONTEXT_EPOCH_PERSIST_SCHEMA_VERSION = 2 as const;

export interface PersistedContextEpoch {
  schemaVersion: typeof CONTEXT_EPOCH_PERSIST_SCHEMA_VERSION;
  epochId: string;
  baseline: string;
  snapshot: ContextSnapshot;
  /** When true, next admit must replace before reconcile. */
  replacePending?: boolean;
  opening?: ContextOpening;
}

/** The first notices of a conversation and the values they told, which `snapshot` leaves out. */
export interface ContextOpening {
  notices: string[];
  values: Record<string, unknown>;
}

function isContextOpening(value: unknown): value is ContextOpening {
  const { notices, values } = asRecord(value) ?? {};
  return (
    Array.isArray(notices) &&
    notices.every((notice) => typeof notice === "string") &&
    asRecord(values) !== undefined
  );
}

export function isPersistedContextEpoch(value: unknown): value is PersistedContextEpoch {
  if (!value || typeof value !== "object") return false;
  const obj = value as Record<string, unknown>;
  if (obj.schemaVersion !== CONTEXT_EPOCH_PERSIST_SCHEMA_VERSION) return false;
  if (typeof obj.epochId !== "string" || !obj.epochId) return false;
  if (typeof obj.baseline !== "string") return false;
  if (!obj.snapshot || typeof obj.snapshot !== "object") return false;
  const values = (obj.snapshot as { values?: unknown }).values;
  if (!values || typeof values !== "object") return false;
  return obj.opening === undefined || isContextOpening(obj.opening);
}
