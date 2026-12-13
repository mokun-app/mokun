// ABC notation to note events: the subset a composed score uses. Notes with accidentals (held through
// the bar), octave marks, lengths, rests, chords, ties, triplets, repeats, inline fields, dynamics and
// ramps, pedal, ritardando, breath, fermata, and the cue marks that sound-design the film: !hit!
// !rise(! !filter(! !stop(! !stutter(! and !mark:name!.
import {
  LETTER,
  fraction,
  keySignature,
  meterOf,
  qpmOf,
  readSource,
  tokenize,
  type AbcVoice,
  type Header,
  type Tok
} from "./abc-source.js";
import { isInstrument } from "./instruments.js";

export type { AbcVoice } from "./abc-source.js";

/** Velocity of each written dynamic. */
export const DYNAMICS: Record<string, number> = {
  ppp: 0.18,
  pp: 0.26,
  p: 0.36,
  mp: 0.48,
  mf: 0.6,
  f: 0.74,
  ff: 0.86,
  fff: 0.95
};
const DEFAULT_DYNAMIC = DYNAMICS.mf!;

/** @provenance cap — a score with more notes than this is cut off with a warning. */
const MAX_EVENTS = 8000;
/** @provenance cap — longest ABC text read. */
const MAX_ABC_CHARS = 200_000;
/** @provenance cap — most voices read. */
const MAX_VOICES = 16;

export interface AbcEvent {
  voice: string;
  beat: number;
  dur: number;
  midi: number;
  vel: number;
  accent: boolean;
  fermata: boolean;
  /** The top note of a chord. */
  top: boolean;
  /** How many notes sound together. */
  chord: number;
}

export type AbcCue =
  | { type: "hit"; beat: number }
  | { type: "mark"; name: string; beat: number }
  | { type: "rise" | "stop" | "stutter" | "filter"; from: number; beat: number };

export interface AbcScore {
  title: string;
  /** The header key, `K:` text. */
  key: string;
  barLen: number;
  events: AbcEvent[];
  voices: Record<string, AbcVoice>;
  order: string[];
  tempo: { beat: number; qpm: number }[];
  rits: [number, number][];
  breaths: number[];
  fermatas: number[];
  pedal: Record<string, [number, number | null][]>;
  cues: AbcCue[];
  /** Length in quarter notes of the longest voice. */
  length: number;
  warnings: string[];
}

interface Ramp {
  from: number;
  dir: 1 | -1;
}

/** The musical state of one voice while its tokens are read. */
class VoiceReader {
  beat = 0;
  private acc: Record<string, number> = {};
  private dyn = DEFAULT_DYNAMIC;
  private ramp: Ramp | null = null;
  private tieFrom: AbcEvent | null = null;
  private pending = new Set<string>();
  private key: Record<string, number>;
  private meter: [number, number];
  private unit: number;
  barLen: number;
  readonly events: AbcEvent[] = [];
  readonly ramps: { from: number; to: number; dir: 1 | -1 }[] = [];
  private tuplet: { n: number; left: number; q: number } | null = null;
  private open: Record<string, number> = {};

  constructor(
    private readonly voice: AbcVoice,
    head: Header,
    private readonly score: AbcScore
  ) {
    this.key = keySignature(head.K);
    this.meter = meterOf(head.M);
    this.barLen = (this.meter[0] * 4) / this.meter[1];
    this.unit = head.L
      ? fraction(head.L, 0.125)
      : this.meter[0] / this.meter[1] < 0.75
        ? 1 / 16
        : 1 / 8;
  }

  private field(text: string): void {
    const f = text[0];
    const val = text.slice(2);
    if (f === "K") this.key = keySignature(val);
    else if (f === "M") {
      this.meter = meterOf(val);
      this.barLen = (this.meter[0] * 4) / this.meter[1];
    } else if (f === "L") this.unit = fraction(val, this.unit);
    else if (f === "Q") {
      const last = this.score.tempo[this.score.tempo.length - 1]!;
      this.score.tempo.push({ beat: this.beat, qpm: qpmOf(val) ?? last.qpm });
    }
  }

  private span(name: string, d: string): void {
    const key = `${name}`;
    if (d.endsWith("(")) this.open[key] = this.beat;
    else if (this.open[key] != null) {
      this.score.cues.push({ type: name as "rise", from: this.open[key], beat: this.beat });
      delete this.open[key];
    }
  }

  /** A decoration: returns true when it belongs to the next note (accent, fermata). */
  private decoration(d: string): boolean {
    const sc = this.score;
    const vid = this.voice.id;
    if (DYNAMICS[d] != null) {
      this.dyn = DYNAMICS[d]!;
      this.ramp = null;
    } else if (/^(crescendo|diminuendo|<|>)\($/.test(d)) {
      this.ramp = { from: this.beat, dir: /cresc|</.test(d) ? 1 : -1 };
    } else if (/^(crescendo|diminuendo|<|>)\)$/.test(d) && this.ramp) {
      this.ramps.push({ from: this.ramp.from, to: this.beat, dir: this.ramp.dir });
      this.ramp = null;
    } else if (d === "rit(") this.open.rit = this.beat;
    else if (d === "rit)" && this.open.rit != null) {
      sc.rits.push([this.open.rit, this.beat]);
      delete this.open.rit;
    } else if (d === "ped") (sc.pedal[vid] ??= []).push([this.beat, null]);
    else if (d === "ped-up") {
      const last = sc.pedal[vid]?.at(-1);
      if (last && last[1] == null) last[1] = this.beat;
    } else if (d === "breath") sc.breaths.push(this.beat);
    else if (d === "hit") sc.cues.push({ type: "hit", beat: this.beat });
    else if (/^(rise|stop|stutter|filter)[()]$/.test(d)) this.span(d.slice(0, -1), d);
    else if (d.startsWith("mark:"))
      sc.cues.push({ type: "mark", name: d.slice(5), beat: this.beat });
    else return true;
    return false;
  }

  private noteLength(tok: Extract<Tok, { kind: "note" }>, firstLen: string | undefined): number {
    let len = fraction(tok.len, 1) * this.unit * 4;
    if (tok.note.startsWith("[") && !tok.len && firstLen)
      len = fraction(firstLen, 1) * this.unit * 4;
    const tp = this.tuplet;
    if (tp) {
      len *= tp.q / tp.n;
      if (--tp.left <= 0) this.tuplet = null;
    }
    return len;
  }

  private pitches(
    tok: Extract<Tok, { kind: "note" }>
  ): { midi: number; firstLen: string | undefined }[] {
    const re = tok.note.startsWith("[")
      ? [...tok.note.slice(1, -1).matchAll(/([\^_=]*)([A-Ga-g])([,']*)([0-9/]*)/g)]
      : [/^([\^_=]*)([A-Ga-g])([,']*)()/.exec(tok.note)];
    const out: { midi: number; firstLen: string | undefined }[] = [];
    for (const m of re) {
      if (!m) continue;
      const [, accidental = "", letter = "C", marks = "", ownLen] = m;
      const upper = letter.toUpperCase();
      const octave =
        (letter === upper ? 4 : 5) +
        (marks.match(/'/g) ?? []).length -
        (marks.match(/,/g) ?? []).length;
      const id = `${upper}${octave}`;
      if (accidental)
        this.acc[id] = accidental.startsWith("^")
          ? accidental.length
          : accidental.startsWith("_")
            ? -accidental.length
            : 0;
      const a = this.acc[id] ?? (this.voice.inst === "drums" ? 0 : (this.key[upper] ?? 0));
      out.push({
        midi: 12 * (octave + 1) + LETTER[upper]! + a + this.voice.transpose,
        firstLen: ownLen || undefined
      });
    }
    return out;
  }

  private note(tok: Extract<Tok, { kind: "note" }>): void {
    if (/[zxZ]/.test(tok.note)) {
      const len = this.noteLength(tok, undefined);
      this.beat += /Z/.test(tok.note) ? this.barLen * fraction(tok.len, 1) : len;
      this.pending.clear();
      return;
    }
    const notes = this.pitches(tok);
    const len = this.noteLength(tok, notes[0]?.firstLen);
    const fermata = this.pending.has("fermata");
    const accent = this.pending.has("accent") || this.pending.has(">");
    if (fermata) this.score.fermatas.push(this.beat + len);
    const tied = this.tieFrom != null && this.tieFrom.beat + this.tieFrom.dur >= this.beat - 1e-6;
    notes.forEach(({ midi }, ci) => {
      const prev = tied
        ? this.events.findLast(
            (e) => e.midi === midi && Math.abs(e.beat + e.dur - this.beat) < 1e-6
          )
        : undefined;
      if (prev) {
        prev.dur += len;
        return;
      }
      if (this.events.length >= MAX_EVENTS) return;
      this.events.push({
        voice: this.voice.id,
        beat: this.beat,
        dur: len,
        midi,
        vel: this.dyn,
        accent,
        fermata,
        top: ci === notes.length - 1 && notes.length > 1,
        chord: notes.length
      });
    });
    this.tieFrom = null;
    this.beat += len;
    this.pending.clear();
  }

  /** Reads the tokens; every repeat sign repeats its bracketed bars once. */
  read(toks: Tok[]): void {
    let repeatStart = 0;
    const jumped = new Set<number>();
    for (let t = 0; t < toks.length; t++) {
      const k = toks[t]!;
      if (k.kind === "bar") {
        this.acc = {};
        const open =
          k.text.startsWith("|") &&
          k.text.includes(":") &&
          k.text.indexOf(":") > k.text.indexOf("|");
        if (open) repeatStart = t + 1;
        else if (k.text.startsWith(":") && !jumped.has(t)) {
          jumped.add(t);
          t = repeatStart - 1;
        } else if (k.text.endsWith(":")) repeatStart = t + 1;
      } else if (k.kind === "field") this.field(k.text);
      else if (k.kind === "tuplet")
        this.tuplet = { n: k.n, left: k.n, q: k.n === 3 ? 2 : k.n === 2 ? 3 : k.n === 4 ? 3 : 2 };
      else if (k.kind === "tie") this.tieFrom = this.events.at(-1) ?? null;
      else if (k.kind === "deco") {
        const d = k.text.trim();
        if (this.decoration(d)) this.pending.add(d);
      } else this.note(k);
    }
  }
}

/** Crescendo and diminuendo move the velocity toward the dynamic that follows (or by 0.2). */
function applyRamps(events: AbcEvent[], ramps: { from: number; to: number; dir: 1 | -1 }[]): void {
  for (const r of ramps) {
    const inside = events.filter((e) => e.beat >= r.from && e.beat < r.to);
    if (!inside.length) continue;
    const after = events.find((e) => e.beat >= r.to);
    const start = inside[0]!.vel;
    const target =
      after && after.vel !== start
        ? after.vel
        : Math.max(0.15, Math.min(0.95, start + 0.2 * r.dir));
    for (const e of inside)
      e.vel = start + (target - start) * ((e.beat - r.from) / Math.max(1e-6, r.to - r.from));
  }
}

export function parseAbc(text: string): AbcScore {
  const warnings: string[] = [];
  if (text.length > MAX_ABC_CHARS)
    warnings.push(`score text cut off at ${MAX_ABC_CHARS} characters`);
  const src = readSource(text.slice(0, MAX_ABC_CHARS));
  if (src.order.length > MAX_VOICES) {
    warnings.push(`only the first ${MAX_VOICES} voices are read`);
    src.order.length = MAX_VOICES;
  }
  const score: AbcScore = {
    title: src.head.T,
    key: src.head.K,
    barLen: 4,
    events: [],
    voices: src.voices,
    order: src.order,
    tempo: [{ beat: 0, qpm: qpmOf(src.head.Q) ?? 90 }],
    rits: [],
    breaths: [],
    fermatas: [],
    pedal: {},
    cues: [],
    length: 0,
    warnings
  };
  const ends: Record<string, number> = {};
  for (const id of src.order) {
    const voice = src.voices[id]!;
    if (voice.inst !== "drums" && !isInstrument(voice.inst)) {
      score.warnings.push(
        `voice ${id}: unknown instrument "${voice.inst}" — plays as an electric piano`
      );
    }
    const reader = new VoiceReader(voice, src.head, score);
    reader.read(tokenize(src.text[id] ?? ""));
    applyRamps(reader.events, reader.ramps);
    score.events.push(...reader.events.slice(0, Math.max(0, MAX_EVENTS - score.events.length)));
    score.barLen = reader.barLen;
    ends[id] = reader.beat;
  }
  score.events.sort((a, b) => a.beat - b.beat);
  score.length = Math.max(0, ...Object.values(ends));
  const short = src.order.filter((id) => (ends[id] ?? 0) < score.length - 0.5);
  if (short.length && src.order.length > 1) {
    score.warnings.push(`voices ${short.join(", ")} end before the longest voice`);
  }
  if (score.events.length >= MAX_EVENTS)
    score.warnings.push(`score cut off at ${MAX_EVENTS} notes`);
  return score;
}
