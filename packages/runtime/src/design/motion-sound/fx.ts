// Processing on whole tracks: the bus compressor, the peak limiter, the low-end balance, the build
// sweep and the editor's moves (filter, tape stop, stutter) on a finished mix.
import { RATE, biquad, db, drive, noise, samples, undb, type Rand, type Sig } from "./dsp.js";
import type { Style } from "./styles.js";
import { peakOf, type Track } from "./track.js";

/** Feed-forward compressor; the threshold sits `below` dB under the track's own peak. */
export function compress(t: Track, below: number, ratio: number, att = 0.008, rel = 0.15): void {
  const thr = db(peakOf(t)) + below;
  const a = Math.exp(-1 / (att * RATE));
  const r = Math.exp(-1 / (rel * RATE));
  let power = 0;
  let g = 1;
  for (let i = 0; i < t.n; i++) {
    const x = Math.max(Math.abs(t.L[i]!), Math.abs(t.R[i]!)) ** 2;
    power = x > power ? x + (power - x) * a : x + (power - x) * r;
    const over = 10 * Math.log10(power + 1e-12) - thr;
    const target = over > 0 ? undb(-over * (1 - 1 / ratio)) : 1;
    g = target < g ? target + (g - target) * a : target + (g - target) * r;
    t.L[i]! *= g;
    t.R[i]! *= g;
  }
}

/** Look-ahead peak limiter: the gain falls before a peak arrives and recovers over ~80 ms. */
export function limit(t: Track, ceiling: number): void {
  const look = samples(0.004);
  const release = Math.exp(-1 / (0.08 * RATE));
  const need = new Float32Array(t.n);
  for (let i = 0; i < t.n; i++) {
    const p = Math.max(Math.abs(t.L[i]!), Math.abs(t.R[i]!));
    need[i] = p > ceiling ? ceiling / p : 1;
  }
  // sliding minimum of `need` over [i, i + look] with a monotone deque
  const ahead = new Float32Array(t.n);
  const dq: number[] = [];
  let head = 0;
  for (let i = t.n - 1; i >= 0; i--) {
    while (dq.length > head && need[dq[dq.length - 1]!]! >= need[i]!) dq.pop();
    dq.push(i);
    while (dq[head]! > i + look) head++;
    ahead[i] = need[dq[head]!]!;
  }
  let g = 1;
  for (let i = 0; i < t.n; i++) {
    g = Math.min(ahead[i]!, 1 - (1 - g) * release);
    t.L[i]! *= g;
    t.R[i]! *= g;
  }
}

const rms = (x: Sig): number => {
  let a = 0;
  for (let i = 0; i < x.length; i++) a += x[i]! * x[i]!;
  return Math.sqrt(a / Math.max(1, x.length));
};

/**
 * Low-end balance: when the band under 120 Hz sits above 400 Hz to 2 kHz (where laptops and phones
 * actually play), shelve it down by the excess, at most `maxCut` dB.
 */
export function balanceLows(t: Track, maxCut = 8): number {
  const mono = new Float32Array(t.n);
  for (let i = 0; i < t.n; i++) mono[i] = (t.L[i]! + t.R[i]!) / 2;
  const mids = biquad(biquad(mono, "hp", 400), "lp", 2000);
  const excess = db(rms(biquad(mono, "lp", 120))) - db(rms(mids));
  if (!(excess > 0)) return 0;
  const k = 1 - undb(-Math.min(maxCut, excess));
  for (const ch of [t.L, t.R]) {
    const lo = biquad(ch, "lp", 160);
    for (let i = 0; i < t.n; i++) ch[i]! -= lo[i]! * k;
  }
  return Math.min(maxCut, excess);
}

export function highpass(t: Track, f: number): void {
  t.L.set(biquad(t.L, "hp", f));
  t.R.set(biquad(t.R, "hp", f));
}

/** A low-pass that opens from ~700 Hz to fully open between `from` and `to` seconds: the classic build. */
export function buildSweep(t: Track, from: number, to: number): void {
  if (!(to > from) || from < 0) return;
  const cutoff = (u: number): number => {
    const tt = (u * t.n) / RATE;
    if (tt < from || tt > to + 0.05) return 20000;
    const x = Math.min(1, (tt - from) / (to - from));
    return 700 * Math.pow(20000 / 700, x * x);
  };
  t.L.set(biquad(t.L, "lp", cutoff, 0.9));
  t.R.set(biquad(t.R, "lp", cutoff, 0.9));
}

/** Per-sample gain applied to both channels. */
export function applyGain(t: Track, g: Float32Array): void {
  for (let i = 0; i < t.n; i++) {
    t.L[i]! *= g[i]!;
    t.R[i]! *= g[i]!;
  }
}

/** A span of the mix ending at `at` and lasting `dur`; `step` is the length of one sixteenth. */
export interface EditSpan {
  type: "filter" | "stop" | "stutter";
  at: number;
  dur: number;
  step: number;
}

const filterSpan = (seg: Sig): Sig =>
  biquad(seg, "lp", (u) => 250 * Math.pow(18000 / 250, u * u), 0.9);

/** Tape stop: playback slows to a halt while the level sinks. */
function stopSpan(seg: Sig): Sig {
  const n = seg.length;
  const out = new Float32Array(n);
  let pos = 0;
  for (let i = 0; i < n; i++) {
    const u = i / n;
    const j = Math.floor(pos);
    const f = pos - j;
    out[i] = ((seg[j] ?? 0) * (1 - f) + (seg[j + 1] ?? 0) * f) * (1 - u * u);
    pos += Math.max(0, 1 - u);
  }
  return out;
}

/** Beat repeat: the span's first sixteenth looped, swelling back in. */
function stutterSpan(seg: Sig, step: number): Sig {
  const n = seg.length;
  const len = Math.max(64, samples(step));
  const fade = Math.min(96, len >> 3);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const k = i % len;
    out[i] = seg[k]! * Math.min(1, k / fade, (len - k) / fade) * (0.75 + (0.25 * i) / n);
  }
  return out;
}

/** After a stop the band stays stopped until the next note: reverb tails must not come back right after the halt. */
function silenceAfterStop(x: Sig, from: number, nextNoteAt: number): void {
  const fadeIn = samples(0.004);
  const back = Math.min(
    x.length,
    Number.isFinite(nextNoteAt) ? samples(nextNoteAt) - fadeIn : x.length
  );
  for (let i = from; i < back; i++) x[i] = 0;
  for (let i = 0; i < fadeIn && back + i < x.length; i++) x[back + i]! *= i / fadeIn;
}

export function applyEdits(
  L: Sig,
  R: Sig,
  spans: readonly EditSpan[],
  noteStarts: readonly number[]
): void {
  for (const c of spans) {
    if (!(c.dur > 0)) continue;
    const a = Math.max(0, samples(c.at - c.dur));
    const z = Math.min(L.length, samples(c.at));
    if (z - a < 64) continue;
    const next = noteStarts.reduce((m, t) => (t > c.at + 0.02 && t < m ? t : m), Infinity);
    for (const x of [L, R]) {
      const seg = x.slice(a, z);
      if (c.type === "filter") x.set(filterSpan(seg), a);
      else if (c.type === "stutter") x.set(stutterSpan(seg, c.step), a);
      else {
        x.set(stopSpan(seg), a);
        silenceAfterStop(x, z, next);
      }
    }
  }
}

/** Style colour on the finished music: low-pass, saturation, vinyl crackle. */
export function colourMaster(m: Style["master"], L: Sig, R: Sig, r: Rand): void {
  if (!m) return;
  if (m.lp) {
    L.set(biquad(L, "lp", m.lp));
    R.set(biquad(R, "lp", m.lp));
  }
  if (m.drive) {
    drive(L, m.drive);
    drive(R, m.drive);
  }
  if (m.crackle) {
    const hiss = biquad(noise(L.length / RATE, r), "bp", 5000, 0.5);
    for (let i = 0; i < L.length; i++) {
      let v = hiss[i]! * 0.004;
      if (r() < 0.0004) v += (r() - 0.5) * 0.12;
      L[i]! += v * m.crackle;
      R[i]! += v * m.crackle;
    }
  }
}

/** Kick-keyed pumping: the track dips on every kick and breathes back over about a beat. */
export function pump(
  track: Track,
  kicks: readonly number[],
  depth: number,
  beat: number,
  len = 0.9
): void {
  if (!depth || !kicks.length) return;
  const g = new Float32Array(track.n).fill(1);
  const m = Math.round(beat * len * RATE);
  for (const k of kicks) {
    const a = Math.max(0, Math.round(k * RATE));
    for (let i = 0; i < m && a + i < track.n; i++) {
      g[a + i] = Math.min(g[a + i]!, 1 - depth * Math.pow(1 - i / m, 2.2));
    }
  }
  for (let i = 0; i < track.n; i++) {
    track.L[i]! *= g[i]!;
    track.R[i]! *= g[i]!;
  }
}
