// The rule-based score: sections from the scenes, each a stack of layers (pad, chords, bass, drums,
// arpeggio, melody) entering above an energy gate. Every note is placed on the sixteenth grid; the cut
// and the downbeat are one frame, and the band steps out for the breath before a drop.
import { mtof, type Rand, type Sig } from "./dsp.js";
import { chord, deg, snap, stack, voiceLead } from "./harmony.js";
import { drum, instrument } from "./instruments.js";
import type { Plan, Section } from "./plan.js";
import { isKick, playMotif, playPhrase, renderButton, renderDrop } from "./score-cues.js";
import type { Pattern } from "./styles.js";
import type { Track } from "./track.js";

export type BusName = "pad" | "bass" | "drums" | "keys" | "arp" | "lead" | "fx";
export type Buses = Record<BusName, Track>;
export type Put = (bus: BusName, sig: Sig, t: number, gain: number, pan?: number) => void;

/** State shared by every section of one render. */
interface Run {
  p: Plan;
  r: Rand;
  put: Put;
  quiet: (t: number) => boolean;
  jit: (amount: number) => number;
  kicks: number[];
  /** Last voicing per part, so the next chord moves as little as possible. */
  voicing: Record<string, number[] | undefined>;
  prevBass: number | null;
}

/** One sixteenth step of one section. */
interface Cell {
  sec: Section;
  next: Section | undefined;
  steps: number;
  barBase: number;
  chordBars: number;
  k: number;
  j: number;
  bar: number;
  t: number;
  /** Chord degree. */
  c: number;
  /** The dominant that resolves to the next section's tonic. */
  dom: boolean;
  /** Dynamics factor of this step. */
  d: number;
  chordAt: (k: number) => number;
  lastBar: boolean;
}

/** Velocity of a drum pattern character. */
const HIT_VELOCITY: Record<string, number> = { x: 1, o: 0.6, g: 0.32, r: 0.7, t: 0.7 };
/** Hats lean on the beat and lighten off it. */
const HAT_ACCENT = [1, 0.5, 0.75, 0.55];
/** Four-bar arch of dynamics. */
const BAR_ARCH = [0.9, 0.96, 1, 1.06];
/** Instruments whose notes ring on after the grid length. */
const RINGING = new Set(["piano", "guzheng", "harp"]);

const patOf = (pt: Pattern, bar: number): string =>
  typeof pt === "string" ? pt : (pt[bar % pt.length] ?? "");
const lenOf = (pat: string, j: number): number => {
  let n = 1;
  while (j + n < 16 && pat.charAt(j + n) === "-") n++;
  return n;
};
const isBackbeat = (name: string): boolean =>
  name.startsWith("snare") || name === "clap" || name === "snap" || name === "rim";
const isHat = (name: string): boolean => name.includes("hat") || name === "shaker";

/** Where a drum sits against the grid and how hard it plays: the backbeat a hair late, hats pushing. */
function groove(name: string, j: number, laidback: number): { dt: number; v: number } {
  if (isBackbeat(name)) return { dt: laidback, v: 1 };
  if (isHat(name)) return { dt: -0.003, v: HAT_ACCENT[j % 4]! };
  return { dt: 0, v: j % 4 === 0 ? 1 : 0.85 };
}

function padLayer(run: Run, cell: Cell): void {
  const { p, r, put } = run;
  const pad = p.S.pad;
  if (!pad) return;
  const [name, gain, oct] = pad;
  const inst = instrument(name);
  const { sec, t, c, dom, k, j, bar } = cell;
  const center = p.root + 12 * oct + 2;
  const sides = [-0.8, 0.8];
  const bars = cell.barBase + bar;
  if (k === 0 && sec.outro) {
    const held = p.duration - sec.t + 0.2;
    for (const n of voiceLead(chord(p, 0, oct, 0), run.voicing.pad, center)) {
      for (const side of sides)
        put("pad", inst(mtof(n) * (side > 0 ? 1.003 : 1), held, 0.6, r), t, gain * 0.8, side);
    }
  } else if (!sec.outro && (k === 0 || (j === 0 && bars % cell.chordBars === 0))) {
    const left = 16 * cell.chordBars - (j + 16 * (bars % cell.chordBars));
    const len = Math.min(left, cell.steps - k) * p.S16 + 0.25;
    const ext = (p.S.ext ?? 0) >= 9 ? 9 : 0;
    const v = (run.voicing.pad = voiceLead(chord(p, c, oct, ext, dom), run.voicing.pad, center));
    const level = (gain * 0.72 * (0.7 + 0.4 * sec.energy)) / Math.sqrt(v.length / 3);
    for (const n of v) {
      for (const side of sides)
        put("pad", inst(mtof(n) * (side > 0 ? 1.003 : 1), len, 0.6, r), t, level, side);
    }
  }
}

/** Voice-led chord stabs, strums or held chords, accented on the beat. */
function compLayer(run: Run, cell: Cell): void {
  const { p, r, put } = run;
  const { sec, t, c, dom, j, k, d } = cell;
  p.S.comp?.forEach(([name, pattern, gate, gain, oct, clen], li) => {
    if (sec.energy < gate || patOf(pattern, cell.barBase + cell.bar).charAt(j) !== "x") return;
    const len = Math.min(clen, cell.steps - k) * p.S16 + 0.08;
    const key = `comp${li}`;
    const notes = (run.voicing[key] = voiceLead(
      chord(p, c, oct, p.S.ext ?? 0, dom),
      run.voicing[key],
      p.root + 12 * oct + 4
    ));
    const strum = p.S.strum === true;
    const up = strum && j % 4 !== 0;
    const vel = (j === 0 ? 0.85 : j % 4 === 0 ? 0.72 : 0.58) * d;
    const t0 = t + 0.004 + run.jit(0.005);
    const inst = instrument(name);
    notes.forEach((n, i) => {
      const order = up ? notes.length - 1 - i : i;
      const at = t0 + (strum ? order * (up ? 0.008 : 0.013) : run.jit(0.004));
      const pan = (i - (notes.length - 1) / 2) * 0.32;
      put(
        "keys",
        inst(mtof(n), len + (strum ? 0.3 : 0), vel, r),
        at,
        gain * vel * (up ? 0.8 : 1),
        pan
      );
    });
  });
}

/** Bass on the grid, a touch late; with `walk` the last note of a bar steps into the next root. */
function bassLayer(run: Run, cell: Cell): void {
  const { p, r, put } = run;
  const { sec, t, c, j, k, d } = cell;
  for (const [name, pattern, gate, gain, oct] of p.S.bass ?? []) {
    if (sec.energy < gate) continue;
    const pat = patOf(pattern, cell.barBase + cell.bar);
    const ch = pat.charAt(j);
    if (ch === "" || ch === "." || ch === "-") continue;
    const root = deg(p, c, oct);
    let n = root;
    if (ch === "o") n = root + 12;
    else if (ch === "5") n = deg(p, c + 4, oct);
    else if (ch === "3") n = deg(p, c + 2, oct);
    const nextC = cell.chordAt(k + (16 - j));
    const lastInBar = pat.slice(j + 1).replace(/[.-]/g, "").length === 0 && j >= 10;
    if (p.S.walk && lastInBar && nextC !== c) {
      n = deg(p, nextC + (deg(p, nextC, oct) > root ? -1 : 1), oct);
    }
    const len =
      Math.min(lenOf(pat, j), cell.steps - k) * p.S16 * (name === "sub808" ? 1.6 : 0.9) + 0.02;
    const vel = (j % 4 === 0 ? 0.95 : 0.8) * d;
    const slideFrom = ch === "g" && run.prevBass != null ? mtof(run.prevBass) : null;
    put(
      "bass",
      instrument(name)(mtof(n), len, vel, r, slideFrom),
      t + 0.002 + run.jit(0.003),
      gain * (0.75 + 0.25 * vel),
      0
    );
    run.prevBass = n;
  }
}

/** Drums from the groove template, with accents; the last bar of a section carries the style's fill. */
function drumLayer(run: Run, cell: Cell): void {
  const { p, r, put } = run;
  const { sec, t, j, d, next } = cell;
  const human = p.S.human ?? 1;
  const fillHere = cell.lastBar && next != null && !next.drop;
  for (const [name, pattern, gate, gain, , pan = 0] of p.S.drums ?? []) {
    if (sec.energy < gate) continue;
    const fill = fillHere ? p.S.fill?.[name] : undefined;
    const filling = fill != null && sec.energy >= 0.5;
    const ch = (filling ? fill : patOf(pattern, cell.barBase + cell.bar)).charAt(j);
    const base = HIT_VELOCITY[ch];
    if (!base) continue;
    const g = groove(name, j, p.S.laidback ?? 0.006);
    const hits = ch === "r" ? 2 : ch === "t" ? 3 : 1;
    for (let h = 0; h < hits; h++) {
      const ramp = filling ? 0.7 + 0.3 * (j / 15) : 1;
      const v = Math.min(1.1, base * g.v * d * ramp * (human ? 0.88 + 0.24 * r() : 1));
      const at = t + g.dt + (h * p.S16) / hits + run.jit(0.003);
      const level = gain * Math.pow(v, 1.2) * (0.85 + 0.15 * sec.energy) * (isHat(name) ? 0.8 : 1);
      put("drums", drum(name)(r, v), at, level, pan);
      if (isKick(name)) run.kicks.push(at);
    }
  }
  fillOnlyDrums(run, cell, fillHere);
}

/** Fill drums the style has no groove layer for. */
function fillOnlyDrums(run: Run, cell: Cell, fillHere: boolean): void {
  const { p, r, put } = run;
  if (!fillHere || cell.sec.energy < 0.6) return;
  for (const [name, pattern] of Object.entries(p.S.fill ?? {})) {
    if ((p.S.drums ?? []).some((dd) => dd[0] === name)) continue;
    if (!HIT_VELOCITY[pattern.charAt(cell.j)]) continue;
    const u = cell.j / 15;
    put("drums", drum(name)(r, 0.5 + 0.5 * u), cell.t + run.jit(0.003), 0.12 * (0.6 + 0.4 * u), 0);
  }
}

/** Arpeggio texture: accented on the beat, softer in between. */
function arpLayer(run: Run, cell: Cell): void {
  const { p, r, put } = run;
  const { sec, t, c, dom, j, k, d } = cell;
  for (const [inst, pattern, gate, gain, oct] of p.S.arp ?? []) {
    if (sec.energy < gate || (gate > 0 && k < 4)) continue;
    const pat = patOf(pattern, cell.barBase + cell.bar);
    const at = j % pat.length;
    const ch = pat.charAt(at);
    if (ch === "" || ch === "." || ch === "-") continue;
    const tones = stack(p, c, oct, dom);
    const n = snap(p, tones[Number(ch)] ?? tones[0]!);
    const name = inst === "lead" ? sec.voice : inst;
    const vel = (j % 4 === 0 ? 0.8 : j % 2 === 0 ? 0.62 : 0.5) * d;
    const len = Math.max(lenOf(pat, at) * p.S16 * 1.2, RINGING.has(name) ? 1.2 : 0.3);
    const level = gain * (0.7 + 0.45 * vel) * (0.8 + 0.3 * sec.energy);
    put(
      "arp",
      instrument(name)(mtof(n), len, vel, r),
      t + run.jit(0.004),
      level,
      j % 2 ? 0.45 : -0.45
    );
  }
}

/** The motif announces every scene; melodic styles then sing four-bar phrases built from it. */
function melodyLayer(run: Run, cell: Cell, totalBars: number, grid: (k: number) => number): void {
  const { p, r, put } = run;
  const { sec, t, c, j, bar, k } = cell;
  const inst = instrument(sec.voice);
  const melody = p.S.melody ?? 0;
  const melodic = melody > 0 && sec.energy >= melody;
  if (k === 0) {
    playMotif(p, put, "lead", inst, sec.outro ? 0 : c, t, 0.22, sec.outro);
    if (sec.outro && p.S.shine) {
      const wait = p.motif.r.slice(0, -1).reduce((a, b) => a + b, 0) * p.S16;
      put("lead", instrument("glass")(mtof(deg(p, 0, 2)), 2.4, 0.7, r), t + wait, 0.07, 0.2);
    }
  } else if (!sec.outro && j === 0 && melodic && bar % 4 === 0 && bar + 1 < totalBars) {
    const chords = [0, 1, 2, 3].map((b) => cell.chordAt(k + 16 * b));
    playPhrase(p, put, inst, { chords, grid, k0: k, steps: cell.steps, quiet: run.quiet }, 0.15, r);
  } else if (!sec.outro && j === 0 && !melodic && bar % 2 === 0 && bar > 0) {
    playMotif(p, put, "lead", inst, c, t, 0.11, false);
  }
}

function renderCell(run: Run, cell: Cell, totalBars: number, grid: (k: number) => number): void {
  padLayer(run, cell);
  if (cell.sec.outro) {
    if (cell.k === 0)
      run.put(
        "bass",
        instrument("bass")(mtof(deg(run.p, 0, -2)), 2.5, 0.7, run.r),
        cell.t,
        0.16,
        0
      );
  } else {
    compLayer(run, cell);
    bassLayer(run, cell);
    drumLayer(run, cell);
    arpLayer(run, cell);
  }
  melodyLayer(run, cell, totalBars, grid);
}

function renderSection(run: Run, si: number, barBase: number): number {
  const { p } = run;
  const sec = p.sections[si]!;
  const next = p.sections[si + 1];
  const S16 = p.S16;
  const steps = Math.max(1, Math.round(((next ? next.t : p.duration) - sec.t) / S16));
  const chordBars = p.S.chordBars ?? 1;
  let base = barBase;
  if (sec.drop) base = Math.max(0, p.loop.indexOf(0)) * chordBars;
  const resolvesToEnd = p.end != null && next != null && Math.abs(next.t - p.end) < 0.05;
  const chordAt = (k: number): number => {
    if (sec.outro) return 0;
    if (k >= steps) return next ? (next.outro || next.drop ? 0 : p.loop[0]!) : 0;
    const barsLeft = Math.ceil((steps - k) / 16);
    if ((next?.outro || next?.drop || resolvesToEnd) && barsLeft <= 1) return 4;
    return p.loop[Math.floor((base + Math.floor(k / 16)) / chordBars) % p.loop.length]!;
  };
  const grid = (k: number): number =>
    sec.t + k * S16 + (k % 2 === 1 ? (p.swing - 0.5) * 2 * S16 : 0);
  const totalBars = Math.ceil(steps / 16);
  const lastBarIndex = Math.floor((steps - 1) / 16);
  for (let k = 0; k < steps && sec.t + k * S16 < p.duration; k++) {
    const j = k % 16;
    const bar = Math.floor(k / 16);
    const t = grid(k);
    if (run.quiet(t)) continue;
    const c = chordAt(k);
    const build = next?.drop ? 0.85 + 0.25 * Math.min(1, (bar * 16 + j) / Math.max(1, steps)) : 1;
    const cell: Cell = {
      sec,
      next,
      steps,
      barBase: base,
      chordBars,
      k,
      j,
      bar,
      t,
      c,
      dom: c === 4 && chordAt(Math.min(steps - 1, k + 16)) !== 4,
      d: BAR_ARCH[(base + bar) % 4]! * build,
      chordAt,
      lastBar: bar === lastBarIndex && steps >= 16
    };
    renderCell(run, cell, totalBars, grid);
  }
  return base + totalBars;
}

/** Renders the whole score into the buses; returns the times of the kicks (for pumping the pad). */
export function renderScore(p: Plan, buses: Buses, r: Rand): { kicks: number[] } {
  const put: Put = (bus, sig, t, gain, pan = 0) => {
    if (t < p.duration && t > -1 && gain > 0) buses[bus].add(sig, Math.max(0, t), gain, pan);
  };
  const stopAt = p.end ?? Infinity;
  const human = p.S.human ?? 1;
  const run: Run = {
    p,
    r,
    put,
    quiet: (t) =>
      t >= stopAt - 0.005 || (p.drop != null && t >= p.drop - p.suck && t < p.drop - 0.005),
    jit: (amount) => (human ? (r() - 0.5) * 2 * amount * human : 0),
    kicks: [],
    voicing: {},
    prevBass: null
  };
  let barBase = 0;
  p.sections.forEach((_s, si) => {
    barBase = renderSection(run, si, barBase);
  });
  renderDrop(p, put, r);
  renderButton(p, put, r);
  return { kicks: run.kicks };
}
