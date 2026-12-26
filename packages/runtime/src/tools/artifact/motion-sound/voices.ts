// Sound-producing models: each turns a pitch and a length into one mono note. The instrument and drum
// tables in instruments.ts are recipes over these.
import {
  RATE,
  TAU,
  biquad,
  decay,
  drive,
  env,
  mix,
  noise,
  osc,
  samples,
  scoop,
  sinp,
  vibrato,
  type Bend,
  type Rand,
  type Sig,
  type Wave,
  type Cutoff,
  rng
} from "./dsp.js";

export interface KsOptions {
  bright?: number;
  keep?: number;
  bend?: Bend | null;
}

/**
 * Karplus-Strong string with a fractional delay so high notes stay in tune. bright 0..1 colours the
 * pluck, keep 0.97..0.999 sets how long it rings.
 */
export function ks(f: number, sec: number, opts: KsOptions, r: Rand): Sig {
  const { bright = 0.5, keep = 0.996, bend = null } = opts;
  const n = samples(sec);
  const o = new Float32Array(n);
  const period0 = RATE / f - 0.5;
  const burst = Math.ceil(period0) + 2;
  const a = 0.15 + 0.85 * bright;
  let lp = 0;
  for (let i = 0; i < Math.min(burst, n); i++) {
    lp += a * (r() * 2 - 1 - lp);
    o[i] = lp;
  }
  for (let i = burst; i < n; i++) {
    const period = bend ? RATE / (f * bend(i / RATE)) - 0.5 : period0;
    const x = i - period;
    const j = Math.floor(x);
    const fr = x - j;
    const s0 = o[j]! + (o[j + 1]! - o[j]!) * fr;
    const s1 = o[j - 1]! + (o[j]! - o[j - 1]!) * fr;
    o[i] = keep * 0.5 * (s0 + s1);
  }
  return env(o, 0.001, 0.03);
}

/** Struck piano string: slightly inharmonic partials, two strings per note, two decay stages, felt thump. */
export function piano(f: number, sec: number, vel = 0.7, r: Rand = rng(f)): Sig {
  const n = samples(sec);
  const o = new Float32Array(n);
  const inharmonic = 0.00025 * Math.pow(f / 262, 0.5);
  const base = 1.8 * Math.pow(262 / f, 0.45);
  const ceiling = Math.min(RATE * 0.45, 2500 + 5000 * vel);
  for (let k = 1; k <= 10; k++) {
    const fk = f * k * Math.sqrt(1 + inharmonic * k * k);
    if (fk > ceiling) break;
    const amp = Math.pow(k, -(2.6 - 0.9 * vel)) * (k === 2 ? 1.3 : 1);
    const tau = base / Math.pow(k, 1.1);
    for (const det of [-0.0004, 0.0004]) {
      let ph = r();
      const inc = (fk * (1 + det)) / RATE;
      const k1 = Math.exp(-1 / (tau * 0.22 * RATE));
      const k2 = Math.exp(-1 / (tau * 2.2 * RATE));
      let e1 = amp * 0.6;
      let e2 = amp * 0.4;
      for (let i = 0; i < n; i++) {
        o[i]! += sinp(ph) * (e1 + e2) * 0.5;
        ph += inc;
        e1 *= k1;
        e2 *= k2;
      }
    }
  }
  const thump = decay(biquad(noise(0.03, r), "lp", 900 + 1800 * vel), 0.008);
  for (let i = 0; i < Math.min(thump.length, n); i++) o[i]! += thump[i]! * 0.25 * vel;
  return env(o, 0.002, 0.15);
}

/** Rhodes-style FM electric piano; `trem` adds the stereo-tremolo wobble in amplitude. */
export function rhodes(f: number, sec: number, vel = 0.7, trem = 0): Sig {
  const n = samples(sec);
  const o = new Float32Array(n);
  let pc = 0;
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const index = (0.6 + 1.6 * vel) * Math.exp(-t / 0.3);
    pc += f / RATE;
    const body = sinp(pc + (index * sinp(pc)) / TAU) + 0.12 * sinp(2 * pc);
    const wobble = 1 - trem * 0.5 * (1 - Math.cos(TAU * 4.5 * t));
    o[i] = body * Math.exp(-t / 1.4) * Math.min(1, t / 0.003) * wobble;
  }
  return env(o, 0.003, 0.12);
}

export interface EnsembleOptions {
  voices?: number;
  spread?: number;
  cutoff?: Cutoff;
  att?: number;
  rel?: number;
  wave?: Wave;
}

/** Detuned saw ensemble through a low-pass: strings (slow attack), stabs (fast), pads. */
export function ensemble(f: number, sec: number, opts: EnsembleOptions, r: Rand): Sig {
  const { voices = 5, spread = 0.008, cutoff = 2200, att = 0.25, rel = 0.4, wave = "saw" } = opts;
  const n = samples(sec);
  const o = new Float32Array(n);
  for (let v = 0; v < voices; v++) {
    const d = voices === 1 ? 0 : (v / (voices - 1) - 0.5) * 2 * spread;
    const s = osc(wave, f * (1 + d), sec, { phase: r() });
    for (let i = 0; i < n; i++) o[i]! += s[i]! / voices;
  }
  return env(biquad(o, "lp", cutoff, 0.8), att, Math.min(rel, sec / 2));
}

export interface SynthOptions {
  wave?: Wave;
  duty?: number;
  lo?: number;
  hi?: number;
  close?: number;
  q?: number;
  att?: number;
  rel?: number;
  bend?: Bend | null;
}

/** Filtered synth voice: the cutoff opens from `lo` to `hi` and closes again over `close` seconds. */
export function synth(f: number, sec: number, opts: SynthOptions = {}): Sig {
  const { wave = "saw", duty = 0.5, lo = 300, hi = 3000, close = 0.25, q = 1.2 } = opts;
  const { att = 0.004, rel = 0.05, bend = null } = opts;
  const s = osc(wave, f, sec, { duty, bend });
  const y = biquad(s, "lp", (u) => lo + (hi - lo) * Math.exp(-(u * sec) / close), q);
  return env(y, att, Math.min(rel, sec / 2));
}

export interface Sub808Options {
  from?: number | null;
  slide?: number;
  tau?: number;
}

/** 808: a sine that falls into its pitch, saturated so it reads on phone speakers. */
export function sub808(f: number, sec: number, opts: Sub808Options = {}): Sig {
  const { from = null, slide = 0.08, tau = 0.9 } = opts;
  const n = samples(sec);
  const o = new Float32Array(n);
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const target = from ? from * Math.pow(f / from, Math.min(1, t / slide)) : f;
    ph += (target * (1 + 1.2 * Math.exp(-t / 0.012))) / RATE;
    o[i] = sinp(ph) * Math.exp(-t / tau);
  }
  return env(drive(o, 2.2), 0.002, 0.06);
}

/** Flute: sine with a touch of 2nd and 3rd, breath noise, a scoop into the note and delayed vibrato. */
export function flute(
  f: number,
  sec: number,
  opts: { breath?: number; vib?: number },
  r: Rand
): Sig {
  const { breath = 0.12, vib = 0.007 } = opts;
  const v = vibrato(vib, 5.6, 0.22);
  const sc = scoop(-35, 0.07);
  const bend: Bend = (t) => v(t) * sc(t);
  const s1 = osc("sine", f, sec, { bend });
  const s2 = osc("sine", 2 * f, sec, { bend });
  const s3 = osc("sine", 3 * f, sec, { bend });
  const air = biquad(noise(sec, r), "bp", 2 * f, 1.5);
  const o = new Float32Array(s1.length);
  for (let i = 0; i < o.length; i++) {
    o[i] = s1[i]! + 0.22 * s2[i]! + 0.06 * s3[i]! + breath * air[i]! * 3;
  }
  return env(o, 0.06, 0.12);
}

/** The six square-wave frequencies of the classic 808 metal voice: hats and cymbals. */
const METAL_FREQS = [205.3, 304.4, 369.6, 522.7, 540, 800];
export function metal(sec: number, tau: number, hp = 7000): Sig {
  const o = new Float32Array(samples(sec));
  for (const f of METAL_FREQS) {
    const s = osc("square", f, sec);
    for (let i = 0; i < o.length; i++) o[i]! += s[i]! / METAL_FREQS.length;
  }
  return decay(biquad(biquad(o, "hp", hp), "hp", hp), tau);
}

/** Warm sustained pad note: two detuned stacks of decaying harmonics with long fades. */
export function padNote(f: number, sec: number, r: Rand): Sig {
  const n = samples(sec);
  const o = new Float32Array(n);
  const att = samples(Math.min(0.35, sec / 3));
  const rel = samples(Math.min(0.5, sec / 3));
  for (const det of [-0.004, 0.004]) {
    for (let k = 1; k <= 7; k++) {
      let ph = r();
      const inc = (f * k * (1 + det)) / RATE;
      const amp = (1 / k) * Math.exp(-k * 0.35);
      for (let i = 0; i < n; i++) {
        o[i]! += sinp(ph) * amp;
        ph += inc;
      }
    }
  }
  for (let i = 0; i < n; i++) o[i]! *= Math.min(1, i / att, (n - i) / rel);
  return o;
}

/** Low brass blast with a filter swell: the trailer "braam". */
export function braam(f: number, sec: number, r: Rand): Sig {
  const swell: Cutoff = (u) =>
    200 + 2200 * Math.min(1, (u * sec) / 0.18) * Math.exp(-(u * sec) / 1.2);
  const a = ensemble(f, sec, { voices: 6, spread: 0.01, cutoff: swell, att: 0.02, rel: 0.6 }, r);
  const b = ensemble(f / 2, sec, { voices: 3, spread: 0.006, cutoff: 500, att: 0.02, rel: 0.6 }, r);
  return drive(mix([a], [b, 0.8]), 1.4);
}
