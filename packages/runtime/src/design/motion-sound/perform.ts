// From notes in beats to a performance in seconds: a tempo map with ritardandos, fermatas and a breath
// at phrase ends; velocity from the dynamics with the melody and a chord's top note brought forward;
// chords rolled a little, the melody a few milliseconds early; the sustain pedal holding the harmony;
// and the fit of the written marks onto the film's scene times.
import type { AbcCue, AbcEvent, AbcScore } from "./abc.js";
import { rng } from "./dsp.js";

/** The General MIDI drum map: which part a drum note is. */
export const GM_DRUMS: Record<number, string> = {
  35: "kick",
  36: "kick",
  37: "rim",
  38: "snare",
  40: "snare",
  39: "clap",
  42: "hat",
  44: "hat",
  46: "ohat",
  41: "tom",
  43: "tom",
  45: "tom",
  47: "tom",
  48: "tom",
  50: "tom",
  49: "crash",
  57: "crash",
  54: "tamb",
  70: "shaker",
  75: "woodblock",
  76: "woodblock"
};

/** Instruments that hold their notes under the pedal. */
const PEDALLED = new Set(["piano", "rhodes", "harp", "guzheng", "guitar", "vibes"]);

/** @provenance derived — 1/48 of a beat divides sixteenths and eighth-note triplets evenly. */
const MAP_STEP = 1 / 48;

export interface TempoOptions {
  rubato?: number;
  warp?: ((beat: number) => number) | null;
}

/**
 * Beats (quarter notes) to seconds through the tempo changes, ritardandos (tempo eases down to 70 %),
 * fermatas (the held note lasts ~1.8x, then a short silence) and breaths (a short lift).
 */
export function tempoMap(score: AbcScore, opts: TempoOptions = {}): (beat: number) => number {
  const { rubato = 0.05, warp = null } = opts;
  const n = Math.ceil((score.length + 8) / MAP_STEP) + 1;
  const sec = new Float64Array(n);
  const qpmAt = (b: number): number => {
    let q = score.tempo[0]!.qpm;
    for (const t of score.tempo) if (t.beat <= b + 1e-9) q = t.qpm;
    return q;
  };
  const phrase = score.barLen * 4;
  for (let i = 1; i < n; i++) {
    const b = (i - 1) * MAP_STEP;
    let q = qpmAt(b);
    for (const [a, z] of score.rits)
      if (b >= a && b < z) q *= 1 - 0.3 * ((b - a) / Math.max(1e-6, z - a));
    if (warp) q *= warp(b);
    const inPhrase = b % phrase;
    if (rubato && inPhrase > phrase - 1)
      q *= 1 - rubato * Math.sin(Math.PI * (inPhrase - (phrase - 1)));
    sec[i] = sec[i - 1]! + (60 / q) * MAP_STEP;
  }
  const extra: [number, number][] = [];
  for (const f of new Set(score.fermatas)) extra.push([f, (0.8 * 60) / qpmAt(f)]);
  for (const br of score.breaths) extra.push([br, 0.18]);
  return (b) => {
    const x = Math.max(0, b / MAP_STEP);
    const i = Math.min(n - 2, Math.floor(x));
    let t = sec[i]! + (sec[i + 1]! - sec[i]!) * (x - i);
    for (const [at, add] of extra) if (b > at + 1e-6) t += add;
    return t;
  };
}

export interface Fit {
  sec: (beat: number) => number;
  /** Where the score starts, seconds; null without marks. */
  start: number | null;
  marks: { name: string; beat: number; target: number; at: number }[];
  /** Per stretch between marks, how far the tempo had to bend (0.05 is 5 % faster). */
  stretches: { from: string; to: string; bend: number }[];
}

/**
 * Each `!mark:name!` with a time in `align` must sound at that time. The written tempo is scaled per
 * stretch between consecutive marks until every mark lands within a millisecond; before the first mark
 * and after the last the nearest stretch's scale holds. One mark only moves the start.
 */
export function fitMarks(score: AbcScore, align: Record<string, number>, rubato = 0.05): Fit {
  const seen = new Set<number>();
  const marks: { name: string; beat: number; target: number }[] = [];
  for (const c of score.cues) {
    if (c.type !== "mark" || align[c.name] == null || seen.has(c.beat)) continue;
    seen.add(c.beat);
    marks.push({ name: c.name, beat: c.beat, target: Number(align[c.name]) });
  }
  marks.sort((x, y) => x.beat - y.beat);
  const k = marks.slice(1).map(() => 1);
  const warp = k.length
    ? (b: number): number => {
        let i = 0;
        while (i < k.length - 1 && b >= marks[i + 1]!.beat) i++;
        return k[i]!;
      }
    : null;
  let sec = tempoMap(score, { rubato, warp });
  for (let it = 0; it < 12 && k.length; it++) {
    let worst = 0;
    for (let i = 0; i < k.length; i++) {
      const got = sec(marks[i + 1]!.beat) - sec(marks[i]!.beat);
      const want = marks[i + 1]!.target - marks[i]!.target;
      if (want <= 0) {
        score.warnings.push(
          `mark "${marks[i + 1]!.name}" comes after "${marks[i]!.name}" in the score but not in the film`
        );
        return { sec: tempoMap(score, { rubato }), start: null, marks: [], stretches: [] };
      }
      k[i]! *= got / want;
      worst = Math.max(worst, Math.abs(got - want));
    }
    sec = tempoMap(score, { rubato, warp });
    if (worst < 0.0005) break;
  }
  const first = marks[0];
  const start = first ? first.target - sec(first.beat) : null;
  return {
    sec,
    start,
    marks: marks.map((m) => ({ ...m, at: (start ?? 0) + sec(m.beat) })),
    stretches: k.map((x, i) => ({ from: marks[i]!.name, to: marks[i + 1]!.name, bend: x - 1 }))
  };
}

export interface PerfNote {
  voice: string;
  inst: string;
  kit: string;
  drums: boolean;
  gain: number;
  midi: number;
  t: number;
  off: number;
  vel: number;
  melody: boolean;
  pedalled: boolean;
}

export type PerfCue = AbcCue & { at: number; dur?: number; step?: number };

export interface Performance {
  notes: PerfNote[];
  cues: PerfCue[];
  end: number;
  start: number;
  fit: Fit | null;
}

/** Pedal spans (seconds): the written ones, else a change on every bar (every half bar in slow 4/4). */
function pedalSpans(
  score: AbcScore,
  sec: (b: number) => number,
  start: number
): Record<string, [number, number][]> {
  const qpm0 = score.tempo[0]!.qpm;
  const out: Record<string, [number, number][]> = {};
  for (const vid of score.order) {
    if (!PEDALLED.has(score.voices[vid]!.inst)) continue;
    const marked = score.pedal[vid];
    if (marked?.length) {
      out[vid] = marked.map(([d, u]) => [start + sec(d), start + sec(u ?? score.length)]);
      continue;
    }
    const per = score.barLen >= 4 && qpm0 < 80 ? score.barLen / 2 : score.barLen;
    const list: [number, number][] = [];
    for (let b = 0; b < score.length; b += per)
      list.push([start + sec(b) + 0.02, start + sec(b + per) - 0.03]);
    out[vid] = list;
  }
  return out;
}

/** Drummers: hats lean on the beat and lighten off it, the backbeat sits a hair late. */
function drumFeel(
  gm: string | undefined,
  beat: number,
  rand: () => number
): { vel: number; dt: number } {
  const frac = ((beat % 1) + 1) % 1;
  let vel = 0;
  if (gm === "hat" || gm === "shaker")
    vel += frac < 1e-6 ? 0.04 : Math.abs(frac - 0.5) < 1e-6 ? -0.1 : -0.18;
  if (gm === "snare" && frac > 1e-6) vel -= 0.12;
  const dt = gm === "snare" || gm === "clap" ? 0.006 : gm === "hat" ? (rand() - 0.5) * 0.008 : 0;
  return { vel, dt };
}

/** Position of each note among the notes of its chord, lowest first: chords roll from the bottom up. */
function chordRanks(events: readonly AbcEvent[]): Map<AbcEvent, number> {
  const groups = new Map<string, AbcEvent[]>();
  for (const e of events) {
    const key = `${e.voice}:${e.beat}`;
    const g = groups.get(key);
    if (g) g.push(e);
    else groups.set(key, [e]);
  }
  const rank = new Map<AbcEvent, number>();
  for (const g of groups.values())
    g.sort((a, b) => a.midi - b.midi).forEach((e, i) => rank.set(e, i));
  return rank;
}

/**
 * When each note starts and ends (seconds) and how hard. `align` ({ markName: seconds }) fits the
 * score to those moments first.
 */
export function perform(
  score: AbcScore,
  opts: {
    start?: number;
    rubato?: number;
    seed?: number;
    align?: Record<string, number> | null;
  } = {}
): Performance {
  const { rubato = 0.05, seed = 1, align = null } = opts;
  const rand = rng(seed >>> 0 || 1);
  const fitted = align ? fitMarks(score, align, rubato) : null;
  const sec = fitted ? fitted.sec : tempoMap(score, { rubato });
  const start = fitted?.start ?? opts.start ?? 0;
  const qpm0 = score.tempo[0]!.qpm;
  const pedals = pedalSpans(score, sec, start);
  const rank = chordRanks(score.events);
  const notes: PerfNote[] = [];
  for (const e of score.events) {
    const v = score.voices[e.voice]!;
    const melody = v.role === "melody";
    const drums = v.inst === "drums";
    const feel = drums ? drumFeel(GM_DRUMS[e.midi], e.beat, rand) : { vel: 0, dt: 0 };
    let t = start + sec(e.beat) + feel.dt;
    let vel =
      e.vel +
      (melody ? 0.08 : -0.06) +
      (e.top ? 0.05 : e.chord > 1 ? -0.04 : 0) +
      (e.accent ? 0.1 : 0);
    if (Math.abs(e.beat % score.barLen) < 1e-6) vel += 0.03;
    vel = Math.max(0.08, Math.min(1, vel + feel.vel + (rand() - 0.5) * (drums ? 0.1 : 0.06)));
    t += (melody ? -0.008 : 0) + (rand() - 0.5) * 0.012;
    if (e.chord >= 3 && !melody && !drums) {
      t += (rank.get(e) ?? 0) * (0.012 + 0.006 * rand());
    }
    let off = start + sec(e.beat + e.dur) - (e.dur < 0.5 ? 0.02 : 0.04);
    if (e.fermata) off += (0.8 * 60) / qpm0;
    const spans = pedals[e.voice];
    const pd =
      spans?.find(([d, u]) => off >= d && off < u) ??
      spans?.find(([d, u]) => t >= d - 0.01 && t < u);
    notes.push({
      voice: e.voice,
      inst: v.inst,
      kit: v.kit,
      drums,
      gain: v.gain,
      midi: e.midi,
      t,
      off: pd ? Math.max(off, pd[1]) : off,
      vel,
      melody,
      pedalled: !!pd
    });
  }
  const cues: PerfCue[] = score.cues.map((c) => {
    const at = start + sec(c.beat);
    if (c.type === "hit" || c.type === "mark") return { ...c, at };
    return { ...c, at, dur: sec(c.beat) - sec(c.from), step: sec(c.from + 0.25) - sec(c.from) };
  });
  return { notes, cues, end: start + sec(score.length), start, fit: fitted };
}
