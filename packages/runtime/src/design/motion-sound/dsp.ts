// Synthesis building blocks shared by the score and the effects. Mono Float32Array at RATE; every
// function is deterministic given its rng, so the same input always gives the same file.

export type Sig = Float32Array;
export type Rand = () => number;
/** Pitch multiplier over time (seconds): glides, vibrato, scoops. */
export type Bend = (t: number) => number;

/** @provenance external — internal render rate; wav.ts converts to the requested one. */
export const RATE = 48000;
export const TAU = Math.PI * 2;
/** @provenance derived — table-lookup sine: 4096 steps keep the interpolation error under 1e-7. */
const SINE_STEPS = 4096;

export const mtof = (m: number): number => 440 * Math.pow(2, (m - 69) / 12);
export const db = (x: number): number => 20 * Math.log10(Math.max(x, 1e-9));
export const undb = (d: number): number => Math.pow(10, d / 20);
/** Sample count of `sec` seconds, at least one. */
export const samples = (sec: number): number => Math.max(1, Math.round(sec * RATE));
export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** @provenance external — FNV offset basis. */
const FNV_BASIS = 2166136261;
/** @provenance external — Knuth multiplicative hash constant (2^32 / golden ratio). */
const FNV_PRIME = 2654435761;
export function hashString(s: string): number {
  let h = FNV_BASIS;
  for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), FNV_PRIME) >>> 0;
  return h;
}

/** mulberry32. A string seed is hashed first. */
export function rng(seed: number | string): Rand {
  let a = typeof seed === "number" ? seed >>> 0 : hashString(seed);
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SINE = new Float32Array(SINE_STEPS + 1);
for (let i = 0; i <= SINE_STEPS; i++) SINE[i] = Math.sin((i / SINE_STEPS) * TAU);
export function sinp(phase: number): number {
  const x = (phase - Math.floor(phase)) * SINE_STEPS;
  const i = x | 0;
  const a = SINE[i]!;
  return a + (SINE[i + 1]! - a) * (x - i);
}

export function noise(sec: number, r: Rand): Sig {
  const o = new Float32Array(samples(sec));
  for (let i = 0; i < o.length; i++) o[i] = r() * 2 - 1;
  return o;
}

/** Partial: [frequency ratio, amplitude, decay time constant in seconds]. */
export type Partial3 = readonly [number, number, number];

/** One struck or plucked note as a sum of exponentially decaying partials. */
export function partials(
  f: number,
  sec: number,
  list: readonly Partial3[],
  att = 0.004,
  r: Rand | null = null
): Sig {
  const n = samples(sec);
  const o = new Float32Array(n);
  for (const [ratio, amp, tau] of list) {
    const fr = f * ratio;
    if (fr > RATE * 0.45) continue;
    let ph = r ? r() : 0;
    const inc = fr / RATE;
    const k = Math.exp(-1 / (tau * RATE));
    let e = amp;
    for (let i = 0; i < n; i++) {
      o[i]! += sinp(ph) * e;
      ph += inc;
      e *= k;
    }
  }
  const a = samples(att);
  for (let i = 0; i < Math.min(a, n); i++) o[i]! *= i / a;
  const rel = Math.min(n, samples(0.02));
  for (let i = 0; i < rel; i++) o[n - 1 - i]! *= i / rel;
  return o;
}

/** Sine gliding exponentially from f0 to f1 over `sec`; amplitude decays with tau. */
export function glide(f0: number, f1: number, sec: number, tau: number, att = 0.002): Sig {
  const n = samples(sec);
  const o = new Float32Array(n);
  const a = samples(att);
  let ph = 0;
  for (let i = 0; i < n; i++) {
    ph += (f0 * Math.pow(f1 / f0, i / n)) / RATE;
    o[i] = sinp(ph) * Math.exp(-i / (tau * RATE)) * (i < a ? i / a : 1);
  }
  return o;
}

export type FilterKind = "lp" | "hp" | "bp";
export type Cutoff = number | ((u: number) => number);

interface Coefs {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

function biquadCoefs(kind: FilterKind, f: number, q: number): Coefs {
  const w = (TAU * clamp(f, 20, RATE * 0.45)) / RATE;
  const cs = Math.cos(w);
  const al = Math.sin(w) / (2 * q);
  const a0 = 1 + al;
  let b0 = al;
  let b1 = 0;
  if (kind === "lp") {
    b0 = (1 - cs) / 2;
    b1 = 1 - cs;
  } else if (kind === "hp") {
    b0 = (1 + cs) / 2;
    b1 = -(1 + cs);
  }
  const b2 = kind === "bp" ? -al : b0;
  return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: (-2 * cs) / a0, a2: (1 - al) / a0 };
}

/** RBJ biquad; a function `fc(u)` moves the cutoff over the signal's 0..1 length. */
export function biquad(x: Sig, kind: FilterKind, fc: Cutoff, q = 0.707): Sig {
  const o = new Float32Array(x.length);
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  const moving = typeof fc === "function";
  let c = biquadCoefs(kind, moving ? fc(0) : fc, q);
  for (let i = 0; i < x.length; i++) {
    if (moving && (i & 31) === 0) c = biquadCoefs(kind, fc(i / x.length), q);
    const v = x[i]!;
    const y = c.b0 * v + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2;
    x2 = x1;
    x1 = v;
    y2 = y1;
    y1 = y;
    o[i] = y;
  }
  return o;
}

/** Multiplies x in place by fn(u, t): u is the 0..1 position, t the time in seconds. */
export function shape(x: Sig, fn: (u: number, t: number) => number): Sig {
  for (let i = 0; i < x.length; i++) x[i]! *= fn(i / x.length, i / RATE);
  return x;
}
export const decay = (x: Sig, tau: number, att = 0.001): Sig =>
  shape(x, (_u, t) => Math.exp(-t / tau) * Math.min(1, t / att));

/** Layers of [signal, gain, start seconds], summed. */
export type Layer = readonly [Sig, number?, number?];
export function mix(...layers: Layer[]): Sig {
  let n = 1;
  for (const [s, , at = 0] of layers) n = Math.max(n, samples(at) + s.length);
  const o = new Float32Array(n);
  for (const [s, g = 1, at = 0] of layers) {
    const o0 = samples(at);
    for (let i = 0; i < s.length; i++) o[o0 + i]! += s[i]! * g;
  }
  return o;
}

export function peakTo(x: Sig, p: number): Sig {
  let m = 0;
  for (const v of x) m = Math.max(m, Math.abs(v));
  if (m > 0) for (let i = 0; i < x.length; i++) x[i]! *= p / m;
  return x;
}
export function drive(x: Sig, k: number): Sig {
  const n = Math.tanh(k);
  for (let i = 0; i < x.length; i++) x[i] = Math.tanh(x[i]! * k) / n;
  return x;
}
export const reverse = (x: Sig): Sig => x.slice().reverse();

/** Attack and release ramps (seconds) so a held note never clicks. */
export function env(x: Sig, att: number, rel: number): Sig {
  const a = samples(att);
  const r = Math.min(x.length, samples(rel));
  for (let i = 0; i < Math.min(a, x.length); i++) x[i]! *= i / a;
  for (let i = 0; i < r; i++) x[x.length - 1 - i]! *= i / r;
  return x;
}

export type Wave = "sine" | "saw" | "square" | "pulse" | "tri";
export interface OscOptions {
  duty?: number;
  bend?: Bend | null;
  phase?: number;
}

function blep(t: number, dt: number): number {
  if (t < dt) {
    const u = t / dt;
    return u + u - u * u - 1;
  }
  if (t > 1 - dt) {
    const u = (t - 1) / dt;
    return u * u + u + u + 1;
  }
  return 0;
}

/** Band-limited oscillator (polyBLEP). */
export function osc(wave: Wave, f: number, sec: number, opts: OscOptions = {}): Sig {
  const { duty = 0.5, bend = null, phase = 0 } = opts;
  const n = samples(sec);
  const o = new Float32Array(n);
  let ph = phase;
  let tri = 0;
  for (let i = 0; i < n; i++) {
    const fr = bend ? f * bend(i / RATE) : f;
    const dt = Math.min(0.45, fr / RATE);
    if (wave === "sine") o[i] = sinp(ph);
    else if (wave === "saw") o[i] = 2 * ph - 1 - blep(ph, dt);
    else {
      const d = wave === "square" || wave === "tri" ? 0.5 : duty;
      let v = (ph < d ? 1 : -1) + blep(ph, dt) - blep((ph - d + 1) % 1, dt);
      if (wave === "tri") {
        tri = dt * 4 * v + (1 - dt * 0.05) * tri;
        v = tri;
      }
      o[i] = v;
    }
    ph += dt;
    if (ph >= 1) ph -= 1;
  }
  return o;
}

export const vibrato =
  (depth = 0.006, rate = 5.5, delay = 0.25): Bend =>
  (t) =>
    1 + (t > delay ? depth * Math.min(1, (t - delay) / 0.3) * Math.sin(TAU * rate * t) : 0);
export const scoop =
  (cents = -40, time = 0.06): Bend =>
  (t) =>
    Math.pow(2, (cents / 1200) * Math.max(0, 1 - t / time));
