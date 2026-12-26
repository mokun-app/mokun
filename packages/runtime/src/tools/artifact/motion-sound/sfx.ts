// The named sound effects. Each returns the signal and `lead`: the sound starts `lead` seconds before
// the hit time, so the impact (or the end of a swell) lands exactly on `at`.
import {
  RATE,
  biquad,
  decay,
  drive,
  glide,
  mix,
  mtof,
  noise,
  osc,
  partials,
  peakTo,
  reverse,
  rng,
  samples,
  shape,
  sinp,
  type Rand,
  type Sig
} from "./dsp.js";
import { INSTRUMENTS } from "./instruments.js";
import { deg } from "./harmony.js";
import type { KeyRef } from "./styles.js";

export interface Hit {
  name: string;
  at: number;
  gain?: number;
  pan?: number;
  /** Length of the continuous effects (riser, count, glitch, ...). */
  dur?: number;
}

/** One-based scale degree in an octave to a frequency, in the film's key. */
export type KeyFn = (degree: number, octave: number) => number;
export const keyFn =
  (k: KeyRef): KeyFn =>
  (degree, octave) =>
    mtof(deg(k, Math.round(degree) - 1, octave - 4));

export interface SfxOut {
  sig: Sig | [Sig, Sig];
  lead: number;
}
export type SfxRecipe = (o: Hit, r: Rand, key: KeyFn) => SfxOut;

const dry = (sig: Sig): SfxOut => ({ sig, lead: 0 });
const burst = (
  r: Rand,
  sec: number,
  kind: "hp" | "bp" | "lp",
  f: number,
  tau: number,
  q?: number
): Sig => decay(biquad(noise(sec, r), kind, f, q), tau);

/** A noise sweep panned left to right; it peaks at `peak` (0..1) of its length, which is the hit. */
export function sweep(
  dur: number,
  lo: number,
  hi: number,
  peak: number,
  r: Rand,
  gain: number
): SfxOut {
  const rise = (u: number): number =>
    Math.min(1, u / peak / 2 + (u > peak ? (u - peak) / (1 - peak) / 2 : 0));
  const s = biquad(noise(dur, r), "bp", (u) => lo + (hi - lo) * Math.sin(Math.PI * rise(u)), 1.1);
  shape(s, (u) => (u < peak ? Math.pow(u / peak, 2) : Math.exp(-((u - peak) / (1 - peak)) * 3.5)));
  peakTo(s, gain);
  const L = new Float32Array(s.length);
  const R = new Float32Array(s.length);
  for (let i = 0; i < s.length; i++) {
    const p = i / s.length;
    L[i] = s[i]! * Math.cos((p * Math.PI) / 2);
    R[i] = s[i]! * Math.sin((p * Math.PI) / 2);
  }
  return { sig: [L, R], lead: dur * peak };
}

/** Bit-and-rate reduction: holds every `keep`-th sample, quantized to `bits`. */
export function crush(x: Sig, keep = 4, bits = 5): Sig {
  const q = Math.pow(2, bits - 1);
  let held = 0;
  for (let i = 0; i < x.length; i++) {
    if (i % keep === 0) held = Math.round(x[i]! * q) / q;
    x[i] = held;
  }
  return x;
}

const glass = (f: number, sec: number, r: Rand): Sig => INSTRUMENTS.glass!(f, sec, 0.7, r);

function sparkle(r: Rand, key: KeyFn): Sig {
  const parts: [Sig, number, number][] = [];
  for (let k = 0; k < 7; k++) {
    const degree = [1, 3, 5, 6, 8][Math.floor(r() * 5)]!;
    parts.push([
      glass(key(degree, 6 + (r() < 0.4 ? 1 : 0)), 0.5, r),
      0.5 - k * 0.05,
      k * 0.045 + r() * 0.02
    ]);
  }
  return peakTo(mix(...parts), 0.3);
}

/** Ticks of a number counting up: dense, then slowing like an ease-out. */
function countTicks(dur: number, ticks: number): Sig {
  const parts: [Sig, number, number][] = [];
  for (let k = 0; k < ticks; k++) {
    const t = (-Math.log2(1 - (k / ticks) * 0.999) / 10) * dur;
    const tick = partials(
      1900 + 1300 * (k / ticks),
      0.025,
      [
        [1, 1, 0.006],
        [2.4, 0.3, 0.003]
      ],
      0.0005
    );
    parts.push([tick, 0.6, t]);
  }
  return peakTo(mix(...parts), 0.3);
}

function draw(dur: number, r: Rand): Sig {
  const s = biquad(noise(dur, r), "bp", (u) => 2600 + 900 * Math.sin(u * 19), 1.2);
  const wobble = rng(9);
  let g = 0.5;
  shape(s, (u) => {
    if ((Math.round(u * 4000) & 63) === 0) g = 0.45 + wobble() * 0.55;
    return g * Math.min(1, u / 0.06, (1 - u) / 0.1);
  });
  return peakTo(s, 0.22);
}

function typing(dur: number, r: Rand): Sig {
  const parts: [Sig, number, number][] = [];
  for (let t = 0; t < dur; t += 0.06 + r() * 0.06) {
    parts.push([burst(r, 0.03, "bp", 1800 + r() * 1800, 0.006, 2), 0.5 + r() * 0.5, t]);
  }
  return peakTo(mix(...parts), 0.3);
}

function glitch(dur: number, r: Rand): Sig {
  const parts: [Sig, number, number][] = [];
  for (let t = 0; t < dur; t += 0.018 + r() * 0.03) {
    const grain =
      r() < 0.5
        ? osc("square", 300 + r() * 2400, 0.012 + r() * 0.02)
        : biquad(noise(0.015 + r() * 0.02, r), "bp", 1000 + r() * 6000, 2);
    parts.push([decay(grain, 0.02), 0.4 + r() * 0.6, t]);
  }
  return peakTo(crush(mix(...parts), 3, 6), 0.4);
}

function boing(): Sig {
  const n = samples(0.5);
  const s = new Float32Array(n);
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    ph += (220 + 300 * (t / 0.5) + 60 * Math.sin(t * 70) * Math.exp(-t / 0.2)) / RATE;
    s[i] = sinp(ph) * Math.exp(-t / 0.18);
  }
  return peakTo(s, 0.4);
}

function riser(dur: number, r: Rand): SfxOut {
  const body = biquad(noise(dur, r), "bp", (u) => 500 + 5000 * u * u, 0.8);
  const tone = glide(180, 720, dur, 99);
  const swell = shape(
    mix([body], [tone, 0.15]),
    (u) => Math.pow(u, 2.2) * (u > 0.97 ? (1 - u) / 0.03 : 1)
  );
  return { sig: peakTo(swell, 0.4), lead: dur };
}

function reversedCymbal(dur: number, r: Rand): SfxOut {
  const wash = mix(
    [burst(r, dur, "hp", 2500, dur * 0.3)],
    [burst(r, dur, "bp", 7000, dur * 0.2, 0.7), 0.6]
  );
  return { sig: peakTo(reverse(wash), 0.4), lead: dur };
}

export const SFX: Readonly<Record<string, SfxRecipe>> = {
  pop: (_o, r, key) =>
    dry(
      peakTo(
        mix([glide(key(5, 5), key(5, 4), 0.09, 0.035)], [burst(r, 0.006, "hp", 3000, 0.002), 0.3]),
        0.5
      )
    ),
  tick: (_o, r) =>
    dry(
      peakTo(
        mix(
          [
            partials(
              2600,
              0.03,
              [
                [1, 1, 0.008],
                [2.7, 0.4, 0.004]
              ],
              0.0005
            )
          ],
          [burst(r, 0.01, "hp", 5000, 0.002), 0.4]
        ),
        0.35
      )
    ),
  click: (_o, r) =>
    dry(
      peakTo(
        mix(
          [burst(r, 0.02, "bp", 3200, 0.003, 1.5)],
          [burst(r, 0.02, "bp", 2400, 0.003, 1.5), 0.6, 0.055]
        ),
        0.45
      )
    ),
  whoosh: (o, r) => sweep(o.dur ?? 0.5, 450, 2600, 0.6, r, 0.45),
  whip: (o, r) => sweep(o.dur ?? 0.24, 900, 4200, 0.55, r, 0.5),
  thud: (_o, r) =>
    dry(
      peakTo(
        mix(
          [glide(120, 52, 0.22, 0.09)],
          [burst(r, 0.08, "lp", 900, 0.025), 0.6],
          [burst(r, 0.03, "bp", 2500, 0.008, 1), 0.18]
        ),
        0.6
      )
    ),
  impact: (_o, r) =>
    dry(
      peakTo(
        biquad(
          mix(
            [glide(95, 45, 0.9, 0.22)],
            [burst(r, 0.5, "lp", 2400, 0.12), 0.8],
            [burst(r, 0.05, "hp", 3000, 0.02), 0.35]
          ),
          "hp",
          40
        ),
        0.8
      )
    ),
  paper: (_o, r) => {
    const s = biquad(noise(0.16, r), "bp", 3000, 0.6);
    return dry(
      peakTo(
        shape(s, (_u, t) => Math.exp(-t / 0.045) * (0.6 + 0.4 * Math.sin(t * 380))),
        0.45
      )
    );
  },
  stamp: (_o, r) =>
    dry(
      peakTo(
        mix(
          [glide(140, 60, 0.25, 0.07)],
          [burst(r, 0.06, "bp", 1400, 0.02, 0.8), 0.9],
          [burst(r, 0.02, "hp", 4000, 0.006), 0.3]
        ),
        0.7
      )
    ),
  ding: (_o, r, key) => dry(peakTo(glass(key(1, 6), 1.6, r), 0.4)),
  chime: (_o, r, key) =>
    dry(peakTo(mix([glass(key(1, 5), 1.4, r)], [glass(key(5, 5), 1.6, r), 0.9, 0.11]), 0.45)),
  sparkle: (_o, r, key) => dry(sparkle(r, key)),
  count: (o) => dry(countTicks(o.dur ?? 1.2, 22)),
  riser: (o, r) => riser(o.dur ?? 0.8, r),
  draw: (o, r) => dry(draw(o.dur ?? 0.5, r)),
  type: (o, r) => dry(typing(o.dur ?? 0.8, r)),
  boing: () => dry(boing()),
  slide: (o) => dry(peakTo(glide(1500, 320, o.dur ?? 0.35, 99, 0.01), 0.35)),
  hit: (_o, r) =>
    dry(
      peakTo(
        mix(
          [glide(160, 48, 0.2, 0.06)],
          [burst(r, 0.03, "hp", 3500, 0.006), 0.7],
          [burst(r, 0.08, "bp", 1800, 0.02, 1), 0.35]
        ),
        0.7
      )
    ),
  subdrop: (o) => dry(peakTo(drive(glide(110, 30, o.dur ?? 1.4, (o.dur ?? 1.4) * 0.45), 1.3), 0.8)),
  reverse: (o, r) => reversedCymbal(o.dur ?? 1.2, r),
  glitch: (o, r) => dry(glitch(o.dur ?? 0.3, r)),
  shutter: (_o, r) =>
    dry(
      peakTo(
        mix(
          [burst(r, 0.03, "bp", 2200, 0.005, 1.2)],
          [burst(r, 0.05, "bp", 1500, 0.012, 0.9), 0.8, 0.07]
        ),
        0.5
      )
    )
};

export const SFX_NAMES = Object.keys(SFX);
