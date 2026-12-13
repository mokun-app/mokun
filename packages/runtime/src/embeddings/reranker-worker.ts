/**
 * Worker-thread entry for the on-device reranker (Qwen3-Reranker-0.6B).
 * Its own thread keeps ONNX work off the GUI event loop, and terminating the
 * thread when idle returns the ~2.7 GB the model holds.
 */

import { parentPort } from "node:worker_threads";
import { createLocalReranker, type RerankScorer } from "./create-local-reranker.js";
import { runSerialized } from "../utils/keyed-serial.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";

type WorkerRequest =
  | { type: "score"; id: number; query: string; documents: string[] }
  | { type: "dispose"; id: number };

let scorerPromise: Promise<RerankScorer> | null = null;

async function handle(msg: WorkerRequest): Promise<Record<string, unknown>> {
  try {
    if (msg.type === "dispose") {
      const scorer = await scorerPromise;
      scorerPromise = null;
      await scorer?.dispose();
      return { type: "ok", id: msg.id };
    }
    scorerPromise ??= createLocalReranker();
    const loading = scorerPromise;
    const scorer = await loading.catch((err: unknown) => {
      if (scorerPromise === loading) scorerPromise = null;
      throw err;
    });
    const scores = await scorer.score(msg.query, msg.documents);
    return { type: "ok", id: msg.id, scores };
  } catch (err) {
    return { type: "error", id: msg.id, error: unknownErrorMessage(err) };
  }
}

if (!parentPort) {
  throw new Error("reranker-worker must run inside a worker_thread");
}

parentPort.on("message", (msg: WorkerRequest) => {
  // One request at a time: ONNX Runtime aborts the process (an uncatchable native throw) when a
  // session is disposed or replaced while another request still runs on it.
  void runSerialized("reranker-worker", () => handle(msg)).then((response) =>
    parentPort!.postMessage(response)
  );
});
