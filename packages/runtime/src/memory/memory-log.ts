import { createHash } from "node:crypto";

import { latinEquivalentLength } from "../utils/text-segmentation.js";

/**
 * What the log may say about human text (a query, a memory topic): its length
 * and a stable hash, enough to tell two apart and never to read one.
 */
export function textRef(text: string): string {
  const hash = createHash("sha256").update(text).digest("hex").slice(0, 8);
  return `${latinEquivalentLength(text)}ch#${hash}`;
}

/** Concise structured logging so memory decisions show up in the server log. */
export function logMemory(event: string, detail: Record<string, unknown>): void {
  const parts = Object.entries(detail)
    .filter(([, v]) => v !== undefined && v !== "" && !(Array.isArray(v) && v.length === 0))
    .map(([k, v]) => `${k}=${Array.isArray(v) ? v.length : JSON.stringify(v)}`)
    .join(" ");
  console.error(`[memory] ${event}${parts ? ` ${parts}` : ""}`);
}
