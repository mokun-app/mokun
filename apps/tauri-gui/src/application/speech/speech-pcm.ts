/**
 * PCM helpers of the speech plane: the wire's little-endian signed 16-bit samples to and from
 * Web Audio's floats, the microphone's rate down to the 16 kHz the runtime listens at, and
 * the loudness the being draws. Pure; the audio graph around them lives in `speech-player.ts`
 * and `mic-capture.ts`.
 */

/**
 * The runtime's microphone route takes this rate (`speech-route.ts`).
 * @provenance contract
 */
export const RECOGNITION_SAMPLE_RATE = 16_000;

/** Float samples of little-endian s16 bytes; a trailing odd byte is dropped. */
export function s16leToFloat(bytes: Uint8Array): Float32Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out = new Float32Array(Math.floor(bytes.byteLength / 2));
  for (let i = 0; i < out.length; i++) out[i] = view.getInt16(i * 2, true) / 0x8000;
  return out;
}

/** Little-endian s16 bytes of float samples in [-1, 1] (clamped). */
export function floatToS16le(samples: Float32Array): Uint8Array {
  const out = new Uint8Array(samples.length * 2);
  const view = new DataView(out.buffer);
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i] ?? 0));
    view.setInt16(i * 2, Math.round(clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff), true);
  }
  return out;
}

export interface Downsampler {
  push(samples: Float32Array): Float32Array;
}

/**
 * Mono samples at `inputRate` to `outputRate` by area averaging: each output sample is the
 * mean of the input stretch it covers, fractional edges weighted. The average is the low-pass
 * that keeps the rates' difference from folding back into speech. A rate at or below the
 * output rate is passed through (a microphone below 16 kHz cannot be improved).
 */
export function createDownsampler(inputRate: number, outputRate: number): Downsampler {
  const ratio = inputRate / outputRate;
  if (!(ratio > 1)) return { push: (samples) => samples };
  let sum = 0;
  let filled = 0;
  return {
    push(samples) {
      const out: number[] = [];
      for (const value of samples) {
        const room = ratio - filled;
        if (room > 1) {
          sum += value;
          filled += 1;
          continue;
        }
        sum += value * room;
        out.push(sum / ratio);
        sum = value * (1 - room);
        filled = 1 - room;
      }
      return Float32Array.from(out);
    }
  };
}

export interface PcmBatcher {
  /** Takes more samples; returns every full batch as s16le bytes. */
  push(samples: Float32Array): Uint8Array[];
  /** The samples held back, as one short batch (none when empty). */
  flush(): Uint8Array[];
}

/** Collects samples into batches of `samplesPerBatch` (about 200 ms at 16 kHz per request). */
export function createPcmBatcher(samplesPerBatch: number): PcmBatcher {
  let held = new Float32Array(0);
  return {
    push(samples) {
      const joined = new Float32Array(held.length + samples.length);
      joined.set(held, 0);
      joined.set(samples, held.length);
      const batches: Uint8Array[] = [];
      let at = 0;
      for (; joined.length - at >= samplesPerBatch; at += samplesPerBatch) {
        batches.push(floatToS16le(joined.subarray(at, at + samplesPerBatch)));
      }
      held = joined.slice(at);
      return batches;
    },
    flush() {
      if (held.length === 0) return [];
      const rest = floatToS16le(held);
      held = new Float32Array(0);
      return [rest];
    }
  };
}

/** Root mean square of the samples. */
export function rmsOf(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (const value of samples) sum += value * value;
  return Math.sqrt(sum / samples.length);
}

/**
 * A 0..1 loudness for the being from an RMS: speech sits around 0.02-0.2, so the square root
 * lifts the quiet end and the factor puts a normal voice at about 0.6.
 * @provenance design
 */
export function levelFromRms(rms: number): number {
  return Math.min(1, Math.sqrt(Math.max(0, rms)) * 1.6);
}

/**
 * One smoothing step: the level rises quickly and falls slowly, so the being does not flicker.
 * @provenance design
 */
export function smoothLevel(previous: number, next: number): number {
  const weight = next > previous ? 0.6 : 0.12;
  return previous + (next - previous) * weight;
}
