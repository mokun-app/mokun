/**
 * Pitch-preserving tempo change for the runtime's speech (`rate` of an audio frame): the engine
 * speaks at its own pace and the listener's pace is applied here. Playing a buffer faster with
 * Web Audio's `playbackRate` would raise the voice with it, so the pace is a streaming WSOLA
 * (waveform-similarity overlap-add): 25 ms Hann frames are laid down at a fixed output hop,
 * each taken from the input at the hop times `rate`, nudged within +-12 ms to the place that
 * continues the previous frame most smoothly. Chunks are stretched one by one; a chunk's
 * frames arrive in pieces, so the stretcher keeps its state between `push` calls.
 */

/** Frame length of the overlap-add. @provenance design — a few pitch periods of a speaking voice. */
const FRAME_SECONDS = 0.025;
/** How far a frame may move from its nominal place to line up with the last one. @provenance design */
const SEARCH_SECONDS = 0.012;
/** Candidate offsets skipped by the coarse pass of the similarity search. @provenance design */
const COARSE_STEP = 4;
/** Slowest pace the stretcher accepts; a request outside is clamped. @provenance design */
const MIN_RATE = 0.5;
/** Fastest pace the stretcher accepts; above it a frame's input stretch exceeds the frame. @provenance design */
const MAX_RATE = 2.5;
/** A pace this close to 1 is played as it is. @provenance design */
const UNITY_TOLERANCE = 0.01;

export interface TimeStretcher {
  /** More input; the output that is final now (it lags the input by one frame and the search). */
  push(samples: Float32Array): Float32Array;
  /** The end of the input: everything still held, faded out. The stretcher is spent after this. */
  flush(): Float32Array;
}

/** True when `rate` needs the stretcher at all. */
export function needsStretch(rate: number): boolean {
  return Math.abs(rate - 1) > UNITY_TOLERANCE;
}

export function createTimeStretcher(sampleRate: number, rate: number): TimeStretcher {
  const pace = Math.min(MAX_RATE, Math.max(MIN_RATE, rate));
  const frame = 2 * Math.max(1, Math.round((sampleRate * FRAME_SECONDS) / 2));
  const hop = frame / 2;
  const reach = Math.max(1, Math.round(sampleRate * SEARCH_SECONDS));
  const window = hannWindow(frame);
  const output: Float32Array[] = [];
  /** Output not final yet: what the next frame still adds to. */
  const pending = new Float32Array(frame);
  let buffer = new Float32Array(0);
  let base = 0;
  let started = false;
  let index = 1;
  let previous = 0;
  let inputEnd = Number.POSITIVE_INFINITY;

  const end = (): number => base + buffer.length;
  const sample = (position: number): number => buffer[position - base] ?? 0;

  function search(target: number): number {
    const lowest = Math.max(base, target - reach);
    const highest = target + reach;
    const from = previous + hop;
    const score = (start: number, stride: number): number => {
      let dot = 0;
      let energy = 1e-9;
      for (let i = 0; i < hop; i += stride) {
        const candidate = sample(start + i);
        dot += sample(from + i) * candidate;
        energy += candidate * candidate;
      }
      return dot / Math.sqrt(energy);
    };
    let best = Math.min(Math.max(target, lowest), highest);
    let bestScore = Number.NEGATIVE_INFINITY;
    for (let start = lowest; start <= highest; start += COARSE_STEP) {
      const value = score(start, 2);
      if (value > bestScore) {
        bestScore = value;
        best = start;
      }
    }
    bestScore = Number.NEGATIVE_INFINITY;
    const refineFrom = Math.max(lowest, best - COARSE_STEP + 1);
    const refineTo = Math.min(highest, best + COARSE_STEP - 1);
    let refined = best;
    for (let start = refineFrom; start <= refineTo; start++) {
      const value = score(start, 1);
      if (value > bestScore) {
        bestScore = value;
        refined = start;
      }
    }
    return refined;
  }

  function emitHead(): void {
    output.push(pending.slice(0, hop));
    pending.copyWithin(0, hop);
    pending.fill(0, hop);
  }

  function drain(): void {
    if (!started) {
      if (end() < frame) return;
      // The first half is the input as it is: nothing before it to cross-fade from.
      output.push(buffer.slice(0, hop));
      for (let i = 0; i < hop; i++) pending[i] = sample(hop + i) * window[hop + i]!;
      pending.fill(0, hop);
      started = true;
    }
    for (;;) {
      const target = Math.round(index * hop * pace);
      if (target >= inputEnd) return;
      if (end() < Math.max(target + reach + frame, previous + 2 * hop)) return;
      const start = search(target);
      for (let i = 0; i < frame; i++) pending[i] = pending[i]! + sample(start + i) * window[i]!;
      emitHead();
      previous = start;
      index += 1;
      const keep = Math.max(base, Math.min(previous + hop, Math.round(index * hop * pace) - reach));
      buffer = buffer.slice(keep - base);
      base = keep;
    }
  }

  function take(): Float32Array {
    const joined = new Float32Array(output.reduce((sum, part) => sum + part.length, 0));
    let offset = 0;
    for (const part of output) {
      joined.set(part, offset);
      offset += part.length;
    }
    output.length = 0;
    return joined;
  }

  return {
    push(samples) {
      const joined = new Float32Array(buffer.length + samples.length);
      joined.set(buffer, 0);
      joined.set(samples, buffer.length);
      buffer = joined;
      drain();
      return take();
    },
    flush() {
      inputEnd = end();
      const padded = new Float32Array(buffer.length + frame + reach + hop);
      padded.set(buffer, 0);
      buffer = padded;
      drain();
      if (started) output.push(pending.slice(0, hop));
      return take();
    }
  };
}

/** The whole signal at once; the streaming stretcher over one push and a flush. */
export function stretchSpeech(
  samples: Float32Array,
  sampleRate: number,
  rate: number
): Float32Array {
  if (!needsStretch(rate)) return samples;
  const stretcher = createTimeStretcher(sampleRate, rate);
  const body = stretcher.push(samples);
  const tail = stretcher.flush();
  const joined = new Float32Array(body.length + tail.length);
  joined.set(body, 0);
  joined.set(tail, body.length);
  return joined;
}

function hannWindow(length: number): Float32Array {
  const window = new Float32Array(length);
  for (let i = 0; i < length; i++) window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / length);
  return window;
}
