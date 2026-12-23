/**
 * The runtime's `localEngine` snapshot field: Mokun's own engine, what it
 * downloads and which model it suggests.
 */
import type { LocalEngineStatus } from "@mokun/runtime/ipc/browser";

import { isRecord } from "./is-record.js";

export type { LocalEngineStatus };

/** Null without an engine, or from a runtime that does not know it. */
export function readLocalEngine(value: unknown): LocalEngineStatus | null {
  if (!isRecord(value) || typeof value.phase !== "string") return null;
  if (!Array.isArray(value.downloads)) return null;
  return value as unknown as LocalEngineStatus;
}
