// Two rooms: a cheap Schroeder reverb for the effects and the rule-based music, and an FDN plate / hall
// for written scores. Both add the wet signal to the arrays they are given, in place.
import { RATE, clamp, sinp, type Sig } from "./dsp.js";

/** Comb and allpass lengths of the classic Schroeder design, in samples at 44.1 kHz, per side. */
const SCHROEDER = {
  combs: [
    [1116, 1188, 1277, 1356],
    [1139, 1211, 1300, 1379]
  ],
  allpasses: [
    [556, 441],
    [579, 464]
  ]
};
/** @provenance external — the rate the classic Schroeder delay lengths are given at. */
const SCHROEDER_REFERENCE_RATE = 44100;

function schroederSide(x: Sig, combs: number[], allpasses: number[], fb: number): Sig {
  const y = new Float32Array(x.length);
  for (const d of combs) {
    const buf = new Float32Array(d);
    let k = 0;
    let lp = 0;
    for (let i = 0; i < x.length; i++) {
      const v = buf[k]!;
      lp = v * 0.75 + lp * 0.25;
      buf[k] = x[i]! + lp * fb;
      y[i]! += v;
      k = (k + 1) % d;
    }
  }
  for (const d of allpasses) {
    const buf = new Float32Array(d);
    let k = 0;
    for (let i = 0; i < y.length; i++) {
      const v = buf[k]!;
      const u = y[i]! + v * 0.5;
      buf[k] = u;
      y[i] = v - u * 0.5;
      k = (k + 1) % d;
    }
  }
  return y;
}

/** Schroeder reverb: `size` stretches the room, `wet` is mixed back in. */
export function reverb(L: Sig, R: Sig, wet = 0.1, size = 1): void {
  const fb = Math.min(0.9, 0.78 + 0.06 * (size - 1));
  const scale = RATE / SCHROEDER_REFERENCE_RATE;
  const side = (x: Sig, i: 0 | 1): Sig =>
    schroederSide(
      x,
      SCHROEDER.combs[i]!.map((d) => Math.round(d * scale * size)),
      SCHROEDER.allpasses[i]!.map((d) => Math.round(d * scale)),
      fb
    );
  const l = side(L, 0);
  const r = side(R, 1);
  for (let i = 0; i < L.length; i++) {
    L[i]! += l[i]! * wet * 0.5;
    R[i]! += r[i]! * wet * 0.5;
  }
}

export interface PlateOptions {
  preset?: "room" | "plate" | "hall";
  size?: number;
  decay?: number;
  predelay?: number;
  damp?: number;
  wet?: number;
  mod?: number;
}
type PlateConfig = Required<Omit<PlateOptions, "preset">>;

/**
 * Size scales the delay lengths, decay is the RT60 in seconds at low frequencies, damp is the
 * absorption per round trip (0 bright .. 0.9 dark).
 */
export const REVERB_PRESETS: Record<"room" | "plate" | "hall", PlateConfig> = {
  room: { size: 0.5, decay: 0.55, predelay: 0.004, damp: 0.35, wet: 0.2, mod: 0.2 },
  plate: { size: 0.85, decay: 1.8, predelay: 0.012, damp: 0.22, wet: 0.2, mod: 0.35 },
  hall: { size: 1.5, decay: 3.2, predelay: 0.025, damp: 0.42, wet: 0.2, mod: 0.5 }
};

/** Delay lengths (ms) of the eight feedback lines; mutually prime once rounded so the net never rings at common multiples. */
const FDN_BASE_MS = [29.7, 37.1, 41.1, 43.7, 53.3, 59.9, 67.3, 79.1];
/** @provenance design — wet=1 on the plate preset returns about the dry energy per side for white noise. */
const FDN_WET_CALIBRATION = 2.5;
const LINES = FDN_BASE_MS.length;

const isPrime = (n: number): boolean => {
  if (n < 2) return false;
  for (let d = 2; d * d <= n; d++) if (n % d === 0) return false;
  return true;
};
const nextPrime = (n: number): number => {
  while (!isPrime(n)) n++;
  return n;
};
const pow2 = (n: number): number => {
  let p = 1;
  while (p < n) p <<= 1;
  return p;
};
const popcount = (v: number): number => {
  let n = 0;
  for (; v; v >>= 1) n += v & 1;
  return n;
};
/** Sylvester-Hadamard rows: input and output taps use different rows, so L and R decorrelate without extra filters. */
const hadamard = (row: number): number[] =>
  Array.from({ length: LINES }, (_, c) => (popcount(row & c) & 1 ? -1 : 1));
const IN_L = hadamard(1);
const IN_R = hadamard(2);
const OUT_L = hadamard(3);
const OUT_R = hadamard(5);

interface Allpass {
  buf: Float32Array;
  k: number;
}

class Fdn {
  readonly lens: number[];
  readonly gain: number[];
  readonly depth: number[];
  readonly bufs: Float32Array[];
  readonly masks: number[];
  readonly lfoRate: number[];
  readonly phase: number[];
  readonly lowpass = new Float64Array(LINES);
  readonly line = new Float64Array(LINES);
  readonly interp = new Float64Array(LINES);
  readonly damp: number;
  readonly outGain: number;
  readonly pre: number;
  readonly preL: Float32Array;
  readonly preR: Float32Array;
  readonly apsL: Allpass[];
  readonly apsR: Allpass[];
  preAt = 0;

  constructor(c: PlateConfig) {
    const rt = Math.max(0.05, c.decay);
    this.damp = clamp(c.damp, 0, 0.95);
    this.lens = FDN_BASE_MS.map((ms) =>
      nextPrime(Math.max(64, Math.round((ms * c.size * RATE) / 1000)))
    );
    // Damping makes the bright start die faster than the lows, so the lows get ~20% extra to keep decay an RT60 of the whole tail.
    const rtEff = rt * (1 + 0.22 * Math.min(1, this.damp / 0.15));
    this.gain = this.lens.map((l) => Math.pow(10, (-3 * l) / (rtEff * RATE)));
    this.depth = this.lens.map((l) => Math.min(c.mod * 3, l / 8));
    this.bufs = this.lens.map((l, j) => new Float32Array(pow2(l + Math.ceil(this.depth[j]!) + 4)));
    this.masks = this.bufs.map((b) => b.length - 1);
    this.lfoRate = this.lens.map((_, j) => (0.23 + 0.11 * j) / RATE);
    this.phase = this.lens.map((_, j) => j / LINES);
    this.pre = Math.round(c.predelay * RATE);
    this.preL = new Float32Array(this.pre + 1);
    this.preR = new Float32Array(this.pre + 1);
    // A longer tail is spread thinner, so the output is evened out by rt^0.25.
    this.outGain = (c.wet * FDN_WET_CALIBRATION) / 2 / Math.pow(rt, 0.25);
    const apLen = (ms: number): number =>
      nextPrime(Math.round((ms * (0.5 + 0.5 * c.size) * RATE) / 1000));
    const mk = (ms: number): Allpass => ({ buf: new Float32Array(apLen(ms)), k: 0 });
    this.apsL = [mk(4.7), mk(7.9)];
    this.apsR = [mk(5.3), mk(9.1)];
  }

  private static allpass(aps: Allpass[], input: number): number {
    let x = input;
    for (const a of aps) {
      const v = a.buf[a.k]!;
      const u = x + 0.55 * v;
      a.buf[a.k] = u;
      x = v - 0.55 * u;
      a.k = (a.k + 1) % a.buf.length;
    }
    return x;
  }

  /** One sample in, the wet pair out via `out`. */
  step(i: number, inL: number, inR: number, out: [number, number]): void {
    let xl = inL;
    let xr = inR;
    if (this.pre > 0) {
      const a = this.preL[this.preAt]!;
      const b = this.preR[this.preAt]!;
      this.preL[this.preAt] = xl;
      this.preR[this.preAt] = xr;
      xl = a;
      xr = b;
      this.preAt = this.preAt + 1 > this.pre ? 0 : this.preAt + 1;
    }
    xl = Fdn.allpass(this.apsL, xl);
    xr = Fdn.allpass(this.apsR, xr);
    let sum = 0;
    for (let j = 0; j < LINES; j++) {
      this.phase[j]! += this.lfoRate[j]!;
      if (this.phase[j]! >= 1) this.phase[j]! -= 1;
      const pos = i - (this.lens[j]! + this.depth[j]! * sinp(this.phase[j]!));
      const i0 = Math.floor(pos);
      const fr = pos - i0;
      const bf = this.bufs[j]!;
      const m = this.masks[j]!;
      // Allpass interpolation keeps the magnitude flat; linear would dull the highs and shorten the tail.
      const v = bf[i0 & m]! + ((1 - fr) / (1 + fr)) * (bf[(i0 + 1) & m]! - this.interp[j]!);
      this.interp[j] = v;
      this.lowpass[j] = (1 - this.damp) * v + this.damp * this.lowpass[j]!;
      this.line[j] = this.lowpass[j]! * this.gain[j]!;
      sum += this.line[j]!;
    }
    const h = sum * 0.25; // Householder reflection: an orthogonal mix without a matrix multiply
    let wl = 0;
    let wr = 0;
    for (let j = 0; j < LINES; j++) {
      const s = this.line[j]!;
      this.bufs[j]![i & this.masks[j]!] = s - h + (xl * IN_L[j]! + xr * IN_R[j]!) * 0.35;
      wl += s * OUT_L[j]!;
      wr += s * OUT_R[j]!;
    }
    out[0] = wl * this.outGain;
    out[1] = wr * this.outGain;
  }
}

/** FDN reverb (8 lines, Householder feedback, modulated reads); the wet tail is added to L and R. */
export function plate(L: Sig, R: Sig, opts: PlateOptions = {}): void {
  const { preset = "plate", ...rest } = opts;
  const fdn = new Fdn({ ...REVERB_PRESETS[preset], ...rest });
  const out: [number, number] = [0, 0];
  for (let i = 0; i < L.length; i++) {
    fdn.step(i, L[i]!, R[i]!, out);
    L[i]! += out[0];
    R[i]! += out[1];
  }
}
