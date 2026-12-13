/**
 * Persisted Context Epoch snapshot (schemaVersion 1).
 * Survives process restart for warm continue / KV slot restore.
 */

import type { ContextSnapshot } from "./types.js";

export const CONTEXT_EPOCH_PERSIST_SCHEMA_VERSION = 1 as const;

export interface PersistedContextEpoch {
  schemaVersion: typeof CONTEXT_EPOCH_PERSIST_SCHEMA_VERSION;
  epochId: string;
  baseline: string;
  snapshot: ContextSnapshot;
  /** When true, next admit must replace before reconcile. */
  replacePending?: boolean;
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
  return true;
}
