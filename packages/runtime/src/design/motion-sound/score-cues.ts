// What the rule-based score plays on top of the grid: the brand motif, the four-bar melody phrase, the
// drop (a swell, a crash and a sub boom) and the button ending (a sonic logo and one tonic hit).
import { biquad, glide, mtof, rng, reverse, samples } from "./dsp.js";
import { chord, deg, snap } from "./harmony.js";
import { INSTRUMENTS, drum, instrument, type Instrument } from "./instruments.js";
import type { Plan } from "./plan.js";
import type { BusName, Put } from "./score.js";
import { braam } from "./voices.js";
import type { Rand } from "./dsp.js";

export const isKick = (name: string): boolean =>
  name.startsWith("kick") || name === "stomp" || name === "taiko";

/** The motif announces a scene in its lead voice; `outro` lets the last note ring. */
export function playMotif(
  p: Plan,
  put: Put,
  bus: BusName,
  inst: Instrument,
  c: number,
  t: number,
  g: number,
  outro: boolean
): void {
  let at = t;
  const { d, r } = p.motif;
  d.forEach((x, i) => {
    const n = snap(p, deg(p, c + x, p.S.leadOct ?? 0));
    const last = i === d.length - 1;
    const len = last ? (outro ? 2.4 : p.S16 * 6) : p.S16 * 3.2;
    put(
      bus,
      inst(mtof(n), len, last ? 0.8 : 0.68, rng(n + i)),
      at,
      g * (last ? 1.05 : 0.9),
      -0.15 + 0.1 * i
    );
    at += r[i]! * p.S16;
  });
}

export interface PhraseGrid {
  chords: readonly number[];
  /** Time of sixteenth step k of the section. */
  grid: (k: number) => number;
  k0: number;
  steps: number;
  quiet: (t: number) => boolean;
}

/**
 * Four bars from the motif: a statement, an answer that turns the contour over and stops on the third,
 * the statement sequenced onto bar 3's chord, and a cadence into a long chord tone. Strong beats take
 * chord tones; the line stays inside an octave and a half.
 */
export function playPhrase(
  p: Plan,
  put: Put,
  inst: Instrument,
  pg: PhraseGrid,
  g: number,
  r: Rand
): void {
  const m = p.motif;
  const lo = p.root + 12 * (p.S.leadOct ?? 0) - 3;
  const hi = lo + 16;
  const fit = (x: number): number => {
    while (x < lo) x += 12;
    while (x > hi) x -= 12;
    return x;
  };
  const tone = (c: number, d: number): number => fit(snap(p, deg(p, c + d, p.S.leadOct ?? 0)));
  const reversed = [...m.d].reverse();
  const bars: [number, number][][] = [
    m.d.map((d, i) => [d, m.r[i]!]),
    reversed.map((d, i, a) => [i === a.length - 1 ? 2 : 4 - d, m.r[i]!]),
    m.d.map((d, i) => [i === 0 ? d + 1 : d, m.r[i]!]),
    [
      [4, 2],
      [3, 2],
      [1, 2],
      [0, 8]
    ]
  ];
  const barVelocity = [0.95, 0.9, 1, 0.92];
  bars.forEach((notes, b) => {
    let pos = 0;
    notes.forEach(([d, len], i) => {
      const k = pg.k0 + 16 * b + pos;
      pos += len;
      if (k >= pg.steps || pos > 16) return;
      const t = pg.grid(k);
      if (pg.quiet(t)) return;
      const strong = k % 4 === 0;
      const last = i === notes.length - 1;
      const chordRoot = pg.chords[b] ?? 0;
      const n = strong
        ? tone(chordRoot, [0, 2, 4][Math.abs(Math.round(d)) % 3]! + (d >= 7 ? 7 : 0))
        : tone(chordRoot, d);
      const vel = (strong ? 0.78 : 0.62) * barVelocity[b]! * (0.94 + 0.12 * r());
      const dur = Math.max(0.2, len * p.S16 * (last ? 1.6 : 0.95));
      put(
        "lead",
        inst(mtof(n), dur, vel, r),
        t + (r() - 0.5) * 0.012,
        g * (0.75 + 0.35 * vel),
        -0.1 + 0.2 * r()
      );
    });
  });
}

/** The drop: a reversed swell pulls in through the breath, then crash and sub boom on the downbeat. */
export function renderDrop(p: Plan, put: Put, r: Rand): void {
  if (p.drop == null) return;
  const sw = Math.max(p.suck, 0.4);
  const swell = reverse(drum("crash")(r, 0.9)).slice(-samples(sw + 0.05));
  put("fx", biquad(swell, "lp", 6500), p.drop - sw - 0.05, 0.12, 0);
  put("fx", biquad(drum("crash")(r, 0.9), "lp", 9000), p.drop, 0.14, 0.15);
  put("fx", glide(70, 34, 1.4, 0.45), p.drop, 0.28, 0);
  if (p.kit === "cinematic") put("fx", braam(mtof(deg(p, 0, -2)), 2.2, r), p.drop, 0.32, 0);
}

/**
 * The button: a one-beat pickup, the sonic logo landing its last note on the end hit, and the whole band
 * on one tonic chord (low root, kick, cymbal) that rings out while everything else has stopped.
 */
export function renderButton(p: Plan, put: Put, r: Rand): void {
  if (p.ending !== "button" || p.end == null) return;
  const { S } = p;
  const end = p.end;
  const lead = instrument(p.sections[p.sections.length - 1]!.voice);
  const lastLen = p.motif.r.slice(0, -1).reduce((a, b) => a + b, 0) * p.S16;
  playMotif(p, put, "fx", lead, 0, end - lastLen, 0.2, true);
  const drums = S.drums ?? [];
  const snareName = drums.find((d) => d[0].startsWith("snare") || d[0] === "clap")?.[0] ?? "clap";
  if (drums.length) {
    for (let k = 0; k < 4; k++) {
      put("fx", drum(snareName)(r, 0.4 + 0.15 * k), end - p.B + k * p.S16, 0.05 + 0.025 * k, 0);
    }
  }
  const stab = S.stab ? instrument(S.stab) : lead;
  const notes = chord(p, 0, -1, 0);
  [...notes, notes[0]! + 12].forEach((n, i) =>
    put("fx", stab(mtof(n), 3, 0.95, r), end, 0.075, (i - 1.5) * 0.3)
  );
  put("fx", instrument("bass")(mtof(deg(p, 0, -2)), 1.6, 0.9, r), end, 0.18, 0);
  const kickName = drums.find((d) => isKick(d[0]))?.[0] ?? "kick";
  if (drums.length) put("fx", drum(kickName)(r, 1), end, 0.3, 0);
  put("fx", biquad(drum("crash")(r, 0.9), "lp", 10000), end, 0.15, 0.1);
  if (S.shine) put("fx", INSTRUMENTS.glass!(mtof(deg(p, 0, 2)), 2.4, 0.7, r), end, 0.06, 0.2);
}
