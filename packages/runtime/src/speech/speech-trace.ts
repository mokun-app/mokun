/** Per-chunk timing lines of the speech pipeline, written only with `MOKUN_TALK_DEBUG=1`, so a gap in the voice can be attributed to a stage. */

import { logRuntimeEvent } from "../utils/runtime-log.js";

export function speechTraceEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.MOKUN_TALK_DEBUG === "1";
}

/** One stage of one chunk (`queued`, `synth_start`, `first_frame`, `synth_end`, `played`) with its wall-clock time. */
export function traceSpeechChunk(
  stage: string,
  chunkId: string,
  fields: Record<string, string | number> = {}
): void {
  if (!speechTraceEnabled()) return;
  logRuntimeEvent("speech", stage, { chunk: chunkId, at: Date.now(), ...fields });
}
