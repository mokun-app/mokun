// Scale degrees, chord tones and voice leading for the rule-based score.
import type { Plan } from "./plan.js";
import { SCALES, type KeyRef } from "./styles.js";

/** Scale degree (0-based, may exceed 6) to MIDI, in octave `oct` relative to the root's octave. */
export function deg(p: KeyRef, d: number, oct = 0): number {
  const scale = SCALES[p.scale];
  const o = Math.floor(d / 7);
  return p.root + scale[((d % 7) + 7) % 7]! + 12 * (o + oct);
}

/** Snaps a MIDI note to the style's melody scale (pentatonic styles), nearest pitch class, upward on a tie. */
export function snap(p: Plan, midi: number): number {
  const ms = p.S.melodyScale;
  if (!ms) return midi;
  const pc = (((midi - p.root) % 12) + 12) % 12;
  let best = 0;
  let bestDist = 99;
  for (const x of ms) {
    for (const y of [x - 12, x, x + 12]) {
      const d = Math.abs(y - pc);
      if (d < bestDist || (d === bestDist && y > best)) {
        bestDist = d;
        best = y;
      }
    }
  }
  return midi - pc + best;
}

/** Chord tones of degree c: triad, plus 7th and 9th by `ext`; the dominant in minor takes its raised leading tone. */
export function chord(
  p: Plan,
  c: number,
  oct: number,
  ext = p.S.ext ?? 0,
  dominant = false
): number[] {
  const notes = [deg(p, c, oct), deg(p, c + 2, oct), deg(p, c + 4, oct)];
  if (dominant && p.scale !== "major" && ((c % 7) + 7) % 7 === 4) notes[1]! += 1;
  if (ext >= 7) notes.push(deg(p, c + 6, oct));
  if (ext >= 9) notes.push(deg(p, c + 8, oct));
  return notes;
}

/** The triad stacked over three octaves; arp digits index into it. */
export function stack(p: Plan, c: number, oct: number, dominant: boolean): number[] {
  const t = chord(p, c, oct, 0, dominant);
  return [...t, ...t.map((x) => x + 12), ...t.map((x) => x + 24)];
}

/** Of all inversions of `notes` near `center`, the voicing whose voices move least from `prev`. */
export function voiceLead(
  notes: readonly number[],
  prev: readonly number[] | undefined,
  center: number
): number[] {
  const n = notes.length;
  const candidates: number[][] = [];
  for (let rot = 0; rot < n; rot++) {
    const v: number[] = [];
    for (let i = 0; i < n; i++) {
      let x = notes[(i + rot) % n]!;
      while (v.length && x <= v[v.length - 1]!) x += 12;
      v.push(x);
    }
    for (const shift of [-24, -12, 0, 12]) candidates.push(v.map((x) => x + shift));
  }
  const cost = (v: number[]): number => {
    const travel = prev
      ? v.reduce((a, x, i) => a + Math.abs(x - (prev[i] ?? prev[prev.length - 1]!)), 0)
      : 0;
    return travel + 0.6 * Math.abs((v[0]! + v[v.length - 1]!) / 2 - center);
  };
  const fits = candidates.filter((v) => v[0]! >= center - 9 && v[v.length - 1]! <= center + 14);
  return fits.sort((a, b) => cost(a) - cost(b))[0] ?? [...notes];
}
