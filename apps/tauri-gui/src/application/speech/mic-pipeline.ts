/**
 * The microphone's path after capture, apart from the audio graph: blocks at the context's
 * rate become 16 kHz mono s16le batches of about 200 ms for the runtime's recognizer, and the
 * input level the being draws. A closed gate (muted, or half duplex while an answer plays)
 * uploads nothing and forgets what it held, so a later open never sends stale audio.
 */

import {
  RECOGNITION_SAMPLE_RATE,
  createDownsampler,
  createPcmBatcher,
  levelFromRms,
  rmsOf,
  smoothLevel
} from "./speech-pcm.js";

/** Audio per upload (the runtime takes 100-300 ms). @provenance contract — `speech-route.ts`. */
export const UPLOAD_BATCH_SECONDS = 0.2;

export interface MicPipeline {
  /** One block of mono samples at `inputRate`. */
  push(block: Float32Array): void;
  /** Whether batches leave: closing drops what was collected. */
  setOpen(open: boolean): void;
  /** The smoothed input level, 0..1 (also while the gate is closed: the being still hears). */
  level(): number;
}

export function createMicPipeline(
  inputRate: number,
  onPcm: (pcm: Uint8Array) => void
): MicPipeline {
  const downsampler = createDownsampler(inputRate, RECOGNITION_SAMPLE_RATE);
  const batchSamples = Math.round(RECOGNITION_SAMPLE_RATE * UPLOAD_BATCH_SECONDS);
  let batcher = createPcmBatcher(batchSamples);
  let open = true;
  let smoothed = 0;
  return {
    push(block) {
      smoothed = smoothLevel(smoothed, levelFromRms(rmsOf(block)));
      const samples = downsampler.push(block);
      if (!open) return;
      for (const batch of batcher.push(samples)) onPcm(batch);
    },
    setOpen(next) {
      if (next === open) return;
      open = next;
      if (!open) batcher = createPcmBatcher(batchSamples);
    },
    level: () => smoothed
  };
}
