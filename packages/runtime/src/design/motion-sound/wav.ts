// 16-bit PCM stereo WAV, and the conversion from the internal render rate to the requested one.
import { RATE, biquad, type Sig } from "./dsp.js";

/** @provenance external — size of the canonical RIFF/WAVE PCM header. */
const HEADER_BYTES = 44;
/** @provenance derived — two channels of 16-bit samples. */
const BYTES_PER_FRAME = 4;

/** Four-point Hermite read: linear interpolation would dull the highs. */
function hermite(x: Sig, pos: number): number {
  const i = Math.floor(pos);
  const t = pos - i;
  const at = (k: number): number => (k >= 0 && k < x.length ? x[k]! : 0);
  const a = at(i - 1);
  const b = at(i);
  const c = at(i + 1);
  const d = at(i + 2);
  const c1 = 0.5 * (c - a);
  const c2 = a - 2.5 * b + 2 * c - 0.5 * d;
  const c3 = 0.5 * (d - a) + 1.5 * (b - c);
  return ((c3 * t + c2) * t + c1) * t + b;
}

/** Resamples `x` (at RATE) to `count` samples at `rate`; downsampling low-passes below the new Nyquist first. */
export function resample(x: Sig, rate: number, count: number): Sig {
  if (rate === RATE && count === x.length) return x;
  let src = x;
  if (rate < RATE) {
    const cutoff = rate * 0.45;
    src = biquad(biquad(x, "lp", cutoff, 0.5412), "lp", cutoff, 1.3066);
  }
  const out = new Float32Array(count);
  const step = RATE / rate;
  for (let i = 0; i < count; i++) out[i] = hermite(src, i * step);
  return out;
}

const pcm = (v: number): number => Math.max(-32768, Math.min(32767, Math.round(v * 32767)));

/** Interleaved 16-bit stereo WAV. No dither: a silent render stays exactly silent. */
export function encodeWav(L: Sig, R: Sig, rate: number): Buffer {
  const n = L.length;
  const buf = Buffer.alloc(HEADER_BYTES + n * BYTES_PER_FRAME);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(HEADER_BYTES - 8 + n * BYTES_PER_FRAME, 4);
  buf.write("WAVEfmt ", 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(2, 22);
  buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * BYTES_PER_FRAME, 28);
  buf.writeUInt16LE(BYTES_PER_FRAME, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(n * BYTES_PER_FRAME, 40);
  for (let i = 0; i < n; i++) {
    buf.writeInt16LE(pcm(L[i]!), HEADER_BYTES + i * BYTES_PER_FRAME);
    buf.writeInt16LE(pcm(R[i]!), HEADER_BYTES + i * BYTES_PER_FRAME + 2);
  }
  return buf;
}
