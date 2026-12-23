/**
 * How fast this computer reads its memory. Writing one token reads every
 * weight that takes part, so memory speed over that size is about the number
 * of tokens per second a model can write.
 */

import os from "node:os";
import { Worker } from "node:worker_threads";

import type { MachineMemory } from "./memory-measure.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

/** Larger than the caches of a processor, small enough for one buffer pair per core.
 * @provenance design */
const BUFFER_BYTES = 64 * 1024 * 1024;
/** @provenance design */
const MEASURE_MS = 150;

/** Copies a buffer over and over from the moment all copiers are ready; a copy reads and writes. */
const COPIER = `
const { parentPort, workerData } = require("node:worker_threads");
const from = Buffer.alloc(workerData.bytes, 1);
const to = Buffer.alloc(workerData.bytes, 2);
parentPort.once("message", () => {
  const start = performance.now();
  let moved = 0;
  while (performance.now() - start < workerData.ms) {
    from.copy(to);
    moved += 2 * workerData.bytes;
  }
  parentPort.postMessage((moved / (performance.now() - start)) * 1000);
  parentPort.close();
});
parentPort.postMessage("ready");
`;

function answerOf(worker: Worker): Promise<unknown> {
  return new Promise((resolve, reject) => {
    worker.once("message", resolve);
    worker.once("error", reject);
  });
}

/** Bytes per second all cores together move. */
export async function measureMemorySpeed(): Promise<number> {
  const copiers = Array.from(
    { length: os.availableParallelism() },
    () => new Worker(COPIER, { eval: true, workerData: { bytes: BUFFER_BYTES, ms: MEASURE_MS } })
  );
  try {
    await Promise.all(copiers.map(answerOf));
    const speeds = copiers.map(answerOf);
    for (const copier of copiers) copier.postMessage("start");
    return (await Promise.all(speeds)).reduce<number>((sum, speed) => sum + Number(speed), 0);
  } finally {
    await Promise.all(copiers.map((copier) => copier.terminate()));
  }
}

let measured: Promise<number | undefined> | undefined;

/**
 * The speed that counts for a model on this computer. Undefined where a
 * graphics card brings its own memory: that is many times faster than the
 * computer's, and no driver states by how much.
 */
export function modelMemorySpeed(
  { devices }: MachineMemory,
  platform = process.platform
): Promise<number | undefined> {
  if (devices.length > 0 && platform !== "darwin") return Promise.resolve(undefined);
  measured ??= measureMemorySpeed().catch((error: unknown) => {
    noteSuppressedError("memory-speed.measure", error, "best-effort");
    return undefined;
  });
  return measured;
}
