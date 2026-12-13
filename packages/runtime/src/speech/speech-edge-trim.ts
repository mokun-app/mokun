/**
 * Cuts the silence an engine leaves around a chunk. Every chunk is synthesized
 * alone, so the engine's own lead-in and tail add up at each boundary; the
 * trimmer keeps a short natural pause instead. Audio streams through: only the
 * run of samples since the last audible one is held back, because it is the
 * tail only if nothing audible follows.
 */

/**
 * Amplitude (full scale 1) below which a sample counts as silence. Supertonic
 * and Kokoro pad with digital near-silence: the lead and tail lengths measured
 * at 0.002 and at 0.01 differ only by the decay of the last phoneme (up to
 * 150 ms), so 0.002 never reaches speech.
 * @provenance measured
 */
const NOISE_FLOOR = 0.002;

/**
 * Silence kept before the first audible sample. Supertonic leads with 220-630
 * ms and Kokoro with 51-60 ms of silence; 30 ms keeps the onset unclipped.
 * @provenance measured
 */
const LEAD_KEEP_SECONDS = 0.03;

/**
 * Silence kept after a chunk that ends a sentence. Supertonic trails with
 * 330-770 ms and Kokoro with 30-125 ms; a spoken sentence gap is a quarter second.
 * @provenance measured
 */
const SENTENCE_TAIL_SECONDS = 0.25;

/**
 * Silence kept after a chunk that stops mid-sentence (a clause cut or a split):
 * the next chunk continues the phrase, so the gap is short.
 * @provenance measured
 */
const CLAUSE_TAIL_SECONDS = 0.1;

export interface SpeechEdgeTrimmer {
  /** Samples of `samples` that may be played now (possibly none). */
  push(samples: Float32Array): Float32Array[];
  /** The held-back tail, cut to the pause the chunk's end calls for; `null` when none. */
  finish(endsSentence: boolean): Float32Array | null;
}

function join(parts: readonly Float32Array[]): Float32Array {
  const out = new Float32Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

export function createSpeechEdgeTrimmer(sampleRate: number): SpeechEdgeTrimmer {
  const leadKeep = Math.round(LEAD_KEEP_SECONDS * sampleRate);
  let started = false;
  /** Samples since the last audible one (before the first audible one: the lead candidate). */
  let silent: Float32Array = new Float32Array(0);

  return {
    push(samples) {
      let first = -1;
      let last = -1;
      for (let index = 0; index < samples.length; index++) {
        if (Math.abs(samples[index] as number) < NOISE_FLOOR) continue;
        if (first < 0) first = index;
        last = index;
      }
      if (first < 0) {
        silent = started ? join([silent, samples]) : join([silent, samples]).slice(-leadKeep);
        return [];
      }
      const before = join([silent, samples.subarray(0, first)]);
      const out = [started ? before : before.slice(-leadKeep), samples.slice(first, last + 1)];
      started = true;
      silent = samples.slice(last + 1);
      return out.filter((part) => part.length > 0);
    },
    finish(endsSentence) {
      if (!started) return null;
      const keep = Math.round(
        (endsSentence ? SENTENCE_TAIL_SECONDS : CLAUSE_TAIL_SECONDS) * sampleRate
      );
      const tail = silent.slice(0, keep);
      silent = new Float32Array(0);
      return tail.length > 0 ? tail : null;
    }
  };
}
