/**
 * The structured contract of a write result: which paths it reports as written,
 * and whether it changed anything.
 */

import { noteSuppressedError } from "../utils/unknown-error.js";

export function normalizeObservedWritePath(value: string): string {
  return value.replace(/\\/g, "/").replace(/^\.\//, "").trim();
}

export function normalizeObservedWritePaths(paths: readonly unknown[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const value of paths) {
    if (typeof value !== "string") continue;
    const normalized = normalizeObservedWritePath(value);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    out.push(normalized);
  }
  return out;
}

/**
 * Attach the structured write contract every handler-owned success payload
 * must carry. Empty paths require an explicit unavailability reason so
 * post-effects can tell "stdout only" from a silent miss.
 */
export function attachWrittenPaths<T extends Record<string, unknown>>(
  payload: T,
  paths: readonly unknown[],
  unavailableReason?: string
): T & { writtenPaths: string[]; pathObservationUnavailable?: string } {
  const writtenPaths = normalizeObservedWritePaths(paths);
  if (writtenPaths.length > 0) {
    return { ...payload, writtenPaths };
  }
  if (unavailableReason) {
    return { ...payload, writtenPaths, pathObservationUnavailable: unavailableReason };
  }
  return { ...payload, writtenPaths };
}

/**
 * The second half of that contract: a write whose saved content equals what
 * was there (a renderer handed the spec it already held) adds `unchanged: true`
 * and leads with `unchangedWriteMessage`. Post-effects count it as no write, so
 * a repeat stays visible to the repetition guard (`isNoopWriteResult`).
 */
export function markUnchangedWrite<T extends Record<string, unknown>>(
  payload: T,
  unchanged: boolean
): T {
  return unchanged ? { ...payload, unchanged: true } : payload;
}

export const unchangedWriteMessage = (subject: string): string =>
  `Nothing changed: ${subject} already holds exactly this content (the spec equals the one it was built from). Sending the same spec again changes nothing — if it is complete, stop editing it and answer; otherwise send only what must differ.`;

export function isUnchangedWriteResult(content: string): boolean {
  return resultRecord(content)?.unchanged === true;
}

function resultRecord(content: string): Record<string, unknown> | null {
  const trimmed = content.trim();
  if (!trimmed.startsWith("{")) return null;
  try {
    const parsed: unknown = JSON.parse(trimmed);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch (error) {
    noteSuppressedError("write-result-contract.resultRecord", error, "probe");
    return null;
  }
}

export function extractWrittenPathsFromResult(content: string): string[] {
  const writtenPaths = resultRecord(content)?.writtenPaths;
  return Array.isArray(writtenPaths) ? normalizeObservedWritePaths(writtenPaths) : [];
}
