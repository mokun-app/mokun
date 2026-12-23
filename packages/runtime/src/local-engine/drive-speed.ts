/** How fast a drive answers small reads: what counts for a table read row by row while the model writes. */

import { open } from "node:fs/promises";

import { noteSuppressedError } from "../utils/unknown-error.js";

/** @provenance design */
const READS = 24;
/** A row or two.
 * @provenance design */
const READ_BYTES = 4_096;
/**
 * Medians measured on model files: an internal SSD 0.12 to 0.16 ms, a network
 * drive with hard disks 3.4 to 5.8 ms.
 * @provenance measured
 */
const SLOW_MS = 1;

/** Middle time of a small read somewhere in the file; undefined when it cannot be read. */
export async function readTimeMs(file: string, size: number): Promise<number | undefined> {
  if (size <= READ_BYTES) return undefined;
  try {
    const handle = await open(file);
    try {
      const buffer = Buffer.alloc(READ_BYTES);
      const times: number[] = [];
      for (let read = 0; read < READS; read += 1) {
        const from = Math.floor(Math.random() * (size - READ_BYTES));
        const startedAt = performance.now();
        await handle.read(buffer, 0, READ_BYTES, from);
        times.push(performance.now() - startedAt);
      }
      return times.sort((a, b) => a - b)[READS / 2];
    } finally {
      await handle.close();
    }
  } catch (error) {
    noteSuppressedError("drive-speed.read", error, "best-effort");
    return undefined;
  }
}

const asked = new Map<string, Promise<boolean>>();

/** Whether the file's drive is too slow for such a table. Asked once: a second look would find it in memory. */
export function isSlowDrive(file: string, size: number): Promise<boolean> {
  const known = asked.get(file) ?? readTimeMs(file, size).then((ms = 0) => ms > SLOW_MS);
  asked.set(file, known);
  return known;
}
