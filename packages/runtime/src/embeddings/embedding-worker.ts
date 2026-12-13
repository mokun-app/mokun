/**
 * Worker-thread entry for on-device embeddings.
 *
 * Loads EmbeddingGemma 2 + ONNX Runtime off the GUI Node event loop so Settings /
 * Memory Overview IPC stay responsive while weights initialize.
 */

import { parentPort } from "node:worker_threads";
import type { EmbeddingKind } from "./embedding-provider.js";
import type { EmbeddingDevice, EmbeddingDtype } from "./embedding-policy.js";
import {
  applyEmbeddingPrompt,
  createLocalExtractor,
  type EmbeddingExtractor
} from "./create-local-extractor.js";
import { runSerialized } from "../utils/keyed-serial.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";

type WorkerRequest =
  | { type: "warmup"; id: number; dtype: EmbeddingDtype; device: EmbeddingDevice }
  | {
      type: "embed";
      id: number;
      dtype: EmbeddingDtype;
      device: EmbeddingDevice;
      texts: string[];
      kind: EmbeddingKind;
    }
  | { type: "dispose"; id: number };

type WorkerResponse =
  | { type: "ok"; id: number; vectors?: number[][]; device?: EmbeddingDevice }
  | { type: "error"; id: number; error: string };

let extractor: EmbeddingExtractor | null = null;
let loadedDtype: EmbeddingDtype | null = null;
/** Device the main thread asked for; the model may run on CPU after a WebGPU fallback. */
let requestedDevice: EmbeddingDevice | null = null;
let loadedDevice: EmbeddingDevice | null = null;

async function ensureExtractor(
  dtype: EmbeddingDtype,
  device: EmbeddingDevice
): Promise<EmbeddingExtractor> {
  if (extractor && loadedDtype === dtype && requestedDevice === device) return extractor;
  await release();
  const loaded = await createLocalExtractor({ dtype, device });
  extractor = loaded.extractor;
  loadedDevice = loaded.device;
  loadedDtype = dtype;
  requestedDevice = device;
  return extractor;
}

/** Frees the ORT sessions (GPU buffers included) before the handle is dropped. */
async function release(): Promise<void> {
  const current = extractor;
  extractor = null;
  loadedDtype = null;
  requestedDevice = null;
  loadedDevice = null;
  await current?.dispose();
}

async function handle(msg: WorkerRequest): Promise<WorkerResponse> {
  try {
    if (msg.type === "dispose") {
      await release();
      return { type: "ok", id: msg.id };
    }
    const ex = await ensureExtractor(msg.dtype, msg.device);
    if (msg.type === "warmup") {
      return { type: "ok", id: msg.id, ...(loadedDevice ? { device: loadedDevice } : {}) };
    }
    const vectors = await ex.embed(msg.texts.map((t) => applyEmbeddingPrompt(t, msg.kind)));
    return { type: "ok", id: msg.id, vectors };
  } catch (err) {
    return {
      type: "error",
      id: msg.id,
      error: unknownErrorMessage(err)
    };
  }
}

if (!parentPort) {
  throw new Error("embedding-worker must run inside a worker_thread");
}

parentPort.on("message", (msg: WorkerRequest) => {
  // One request at a time: ONNX Runtime aborts the process (an uncatchable native throw) when a
  // session is disposed or replaced while another request still runs on it.
  void runSerialized("embedding-worker", () => handle(msg)).then((response) =>
    parentPort!.postMessage(response)
  );
});
