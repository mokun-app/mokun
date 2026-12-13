// A stereo buffer with a pan law, and the two measurements the mix is levelled by.
import { RATE, samples, type Sig } from "./dsp.js";

export class Track {
  readonly n: number;
  readonly L: Sig;
  readonly R: Sig;
  constructor(sec: number) {
    this.n = samples(sec);
    this.L = new Float32Array(this.n);
    this.R = new Float32Array(this.n);
  }

  /** Adds `sig` starting at `at` seconds with an equal-power pan; ±1 sends it to one side only. */
  add(sig: Sig, at: number, gain = 1, pan = 0): void {
    const p = Math.max(-1, Math.min(1, pan));
    const a = ((p + 1) * Math.PI) / 4;
    const gl = Math.cos(a) * gain * Math.SQRT2;
    const gr = Math.sin(a) * gain * Math.SQRT2;
    const hard = Math.abs(p) >= 1;
    let o = Math.round(at * RATE);
    let i0 = 0;
    if (o < 0) {
      i0 = -o;
      o = 0;
    }
    for (let i = i0, j = o; i < sig.length && j < this.n; i++, j++) {
      const v = sig[i]!;
      if (hard) {
        if (p < 0) this.L[j]! += v * gain;
        else this.R[j]! += v * gain;
      } else {
        this.L[j]! += v * gl;
        this.R[j]! += v * gr;
      }
    }
  }

  scale(g: number): this {
    for (let i = 0; i < this.n; i++) {
      this.L[i]! *= g;
      this.R[i]! *= g;
    }
    return this;
  }

  /** Adds another track of the same length, sample by sample. */
  addTrack(t: Track, g = 1): void {
    for (let i = 0; i < this.n; i++) {
      this.L[i]! += t.L[i]! * g;
      this.R[i]! += t.R[i]! * g;
    }
  }
}

export function peakOf(t: Track): number {
  let m = 0;
  for (let i = 0; i < t.n; i++) m = Math.max(m, Math.abs(t.L[i]!), Math.abs(t.R[i]!));
  return m;
}

/** Mean-square energy of x over [a, z) samples, from a prefix sum of squares. */
export function prefixSquares(x: Sig): Float64Array {
  const acc = new Float64Array(x.length + 1);
  for (let i = 0; i < x.length; i++) acc[i + 1] = acc[i]! + x[i]! * x[i]!;
  return acc;
}

type Section = readonly [readonly number[], readonly number[]];
/** ITU-R BS.1770 K-weighting: a high shelf, then a 38 Hz high-pass (coefficients for 48 kHz). */
const K_WEIGHTING: readonly Section[] = [
  [
    [1.53512485958697, -2.69169618940638, 1.19839281085285],
    [1, -1.69065929318241, 0.73248077421585]
  ],
  [
    [1, -2, 1],
    [1, -1.99004745483398, 0.99007225036621]
  ]
];

function kWeight(x: Sig): Sig {
  let cur = x;
  for (const [b, a] of K_WEIGHTING) {
    const o = new Float32Array(cur.length);
    let x1 = 0;
    let x2 = 0;
    let y1 = 0;
    let y2 = 0;
    for (let i = 0; i < cur.length; i++) {
      const v = cur[i]!;
      const y = b[0]! * v + b[1]! * x1 + b[2]! * x2 - a[1]! * y1 - a[2]! * y2;
      x2 = x1;
      x1 = v;
      y2 = y1;
      y1 = y;
      o[i] = y;
    }
    cur = o;
  }
  return cur;
}

/** Block length and hop of the BS.1770 gated measurement, in seconds. */
const LOUDNESS_BLOCK = { size: 0.4, hop: 0.1 };
/** @provenance external — BS.1770-4 absolute gate (LUFS). */
const ABSOLUTE_GATE = -70;
/** @provenance external — BS.1770-4 relative gate (LU below the ungated mean). */
const RELATIVE_GATE = -10;

/** Integrated loudness (LUFS), BS.1770-4: K-weighting, 400 ms blocks at 75 % overlap, both gates. */
export function loudness(L: Sig, R: Sig | null): number {
  const energy = [prefixSquares(kWeight(L))];
  if (R) energy.push(prefixSquares(kWeight(R)));
  const size = Math.round(LOUDNESS_BLOCK.size * RATE);
  const hop = Math.round(LOUDNESS_BLOCK.hop * RATE);
  const blocks: number[] = [];
  for (let s = 0; s + size <= L.length; s += hop) {
    let z = 0;
    for (const e of energy) z += (e[s + size]! - e[s]!) / size;
    blocks.push(z);
  }
  const lk = (z: number): number => -0.691 + 10 * Math.log10(Math.max(z, 1e-12));
  const above = blocks.filter((z) => lk(z) > ABSOLUTE_GATE);
  if (!above.length) return -Infinity;
  const mean = (zs: number[]): number => zs.reduce((a, b) => a + b, 0) / zs.length;
  const gate = lk(mean(above)) + RELATIVE_GATE;
  return lk(mean(above.filter((z) => lk(z) > gate)));
}

/** Mean power of the track between two times, in dB; both channels averaged. */
export function stretchLevel(
  t: Track,
  from: number,
  to: number,
  acc: [Float64Array, Float64Array]
): number {
  const a = Math.min(t.n, Math.max(0, Math.round(from * RATE)));
  const z = Math.min(t.n, Math.max(a, Math.round(to * RATE)));
  const e = (acc[0][z]! - acc[0][a]! + (acc[1][z]! - acc[1][a]!)) / 2;
  return 10 * Math.log10(e / Math.max(1, z - a) + 1e-12);
}
