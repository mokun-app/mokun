// ABC text to tokens: headers, voices with attributes and the body text of each voice, key and
// length notation. The musical reading of the tokens is in abc.ts.
import type { KeyRef } from "./styles.js";

export const LETTER: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const MINOR = [0, 2, 3, 5, 7, 8, 10];
const MODES: Record<string, readonly number[]> = {
  "": MAJOR,
  maj: MAJOR,
  ion: MAJOR,
  m: MINOR,
  min: MINOR,
  aeo: MINOR,
  dor: [0, 2, 3, 5, 7, 9, 10],
  phr: [0, 1, 3, 5, 7, 8, 10],
  lyd: [0, 2, 4, 6, 7, 9, 11],
  mix: [0, 2, 4, 5, 7, 9, 10],
  loc: [0, 1, 3, 5, 6, 8, 10]
};

export interface AbcVoice {
  id: string;
  inst: string;
  kit: string;
  role: string;
  gain: number;
  transpose: number;
}

/** Key signature: the accidental, in semitones, of each letter. */
export function keySignature(k: string | undefined): Record<string, number> {
  const m = /^\s*([A-G])([#b]?)\s*([A-Za-z]*)/.exec(k || "C");
  if (!m) return {};
  const letter = m[1]!;
  const tonic = (LETTER[letter]! + (m[2] === "#" ? 1 : m[2] === "b" ? -1 : 0) + 12) % 12;
  const word = (m[3] ?? "").toLowerCase();
  const mode = MODES[word.slice(0, 3)] ?? MODES[word] ?? MAJOR;
  const letters = "CDEFGAB";
  const start = letters.indexOf(letter);
  const acc: Record<string, number> = {};
  for (let i = 0; i < 7; i++) {
    const L = letters[(start + i) % 7]!;
    let d = (((((tonic + mode[i]!) % 12) - LETTER[L]!) % 12) + 12) % 12;
    if (d > 6) d -= 12;
    acc[L] = d;
  }
  return acc;
}

/** Note length text (`2`, `/2`, `3/2`, `//`) as a fraction of the unit length. */
export function fraction(s: string | undefined, dflt = 1): number {
  if (!s) return dflt;
  if (/^\/+$/.test(s)) return 1 / Math.pow(2, s.length);
  const m = /^(\d*)(?:\/(\d*))?$/.exec(s);
  if (!m) return dflt;
  const a = m[1] ? Number(m[1]) : 1;
  const b = s.includes("/") ? (m[2] ? Number(m[2]) : 2) : 1;
  return a / b;
}

export function meterOf(s: string): [number, number] {
  if (/^C\|/.test(s)) return [2, 2];
  if (/^C/.test(s)) return [4, 4];
  const m = /(\d+)\/(\d+)/.exec(s || "4/4");
  return m ? [Number(m[1]), Number(m[2])] : [4, 4];
}

/** `1/4=72`, `3/8=60` or `72` as quarter notes per minute. */
export function qpmOf(s: string): number | null {
  const m = /(?:(\d+)\/(\d+)\s*=\s*)?(\d+(?:\.\d+)?)/.exec(s || "");
  if (!m) return null;
  const beat = m[1] ? Number(m[1]) / Number(m[2]) : 0.25;
  return Number(m[3]) * beat * 4;
}

export type Tok =
  | { kind: "deco"; text: string }
  | { kind: "field"; text: string }
  | { kind: "bar"; text: string }
  | { kind: "tuplet"; n: number }
  | { kind: "tie" }
  | { kind: "note"; note: string; len: string };

/** Sticky patterns: matched at the read position, so a long score is never re-sliced. */
const NOTE_TOKEN =
  /(\[(?:[\^_=]*[A-Ga-g][,']*[0-9/]*\s*)+\]|[\^_=]*[A-Ga-g][,']*|[zxZ])([0-9]*\/*[0-9]*)/y;
const INLINE_FIELD = /\[[A-Za-z]:/y;
const VOLTA = /\[\d/y;
const matchAt = (re: RegExp, text: string, i: number): RegExpExecArray | null => {
  re.lastIndex = i;
  return re.exec(text);
};

/** Text of one voice to tokens. Grace notes and ornaments are skipped. */
export function tokenize(text: string): Tok[] {
  const toks: Tok[] = [];
  let i = 0;
  while (i < text.length) {
    const ch = text[i]!;
    const close = (c: string, from = i + 1): number => {
      const j = text.indexOf(c, from);
      return j < 0 ? text.length : j;
    };
    if (ch === " " || ch === "\t" || ch === "`") i++;
    else if (ch === '"') {
      const j = close('"');
      const ann = text.slice(i + 1, j);
      // Tempo marks are notation (the score's standard terms), after an optional ABC placement prefix.
      if (/^[\^_<>@]?\s*rit(?:\.|ard|en)/i.test(ann)) toks.push({ kind: "deco", text: "rit(" });
      if (/^[\^_<>@]?\s*a tempo\b/i.test(ann)) toks.push({ kind: "deco", text: "rit)" });
      i = j + 1;
    } else if (ch === "!" || ch === "+") {
      const j = close(ch);
      toks.push({ kind: "deco", text: text.slice(i + 1, j) });
      i = j + 1;
    } else if (ch === "{") i = close("}") + 1;
    else if (ch === "[" && matchAt(INLINE_FIELD, text, i)) {
      const j = close("]");
      toks.push({ kind: "field", text: text.slice(i + 1, j) });
      i = j + 1;
    } else if (ch === "|" || ch === ":" || (ch === "[" && matchAt(VOLTA, text, i))) {
      let j = i;
      while (
        j < text.length &&
        /[|:\][0-9]/.test(text[j]!) &&
        !(text[j] === "[" && /[A-Ga-gz^_=]/.test(text[j + 1] ?? ""))
      )
        j++;
      toks.push({ kind: "bar", text: text.slice(i, j) });
      i = j;
    } else if (ch === "(" && /\d/.test(text[i + 1] ?? "")) {
      toks.push({ kind: "tuplet", n: Number(text[i + 1]) });
      i += 2;
    } else if (ch === ".") i++;
    else if (ch === "~" || ch === "T" || ch === "u" || ch === "v") i++;
    else if (ch === "H") {
      toks.push({ kind: "deco", text: "fermata" });
      i++;
    } else if (ch === ">") {
      toks.push({ kind: "deco", text: "accent" });
      i++;
    } else if (ch === "-") {
      toks.push({ kind: "tie" });
      i++;
    } else {
      const nm = matchAt(NOTE_TOKEN, text, i);
      if (nm) {
        toks.push({ kind: "note", note: nm[1]!, len: nm[2] ?? "" });
        i += nm[0].length;
      } else i++;
    }
  }
  return toks;
}

export interface Header {
  M: string;
  L: string | null;
  Q: string;
  K: string;
  T: string;
}

export interface Source {
  head: Header;
  voices: Record<string, AbcVoice>;
  order: string[];
  /** The body text of each voice, lines joined. */
  text: Record<string, string>;
}

function defineVoice(spec: string, src: Source): string {
  const id = spec.split(/\s+/)[0]!;
  if (!src.voices[id]) {
    const attrs = Object.fromEntries(
      [...spec.matchAll(/(\w+)\s*=\s*("([^"]*)"|\S+)/g)].map((m) => [m[1]!, m[3] ?? m[2]!])
    );
    const inst = attrs.inst ?? "piano";
    src.voices[id] = {
      id,
      inst,
      kit: attrs.kit ?? "pop",
      role:
        attrs.role ?? (inst === "drums" ? "drums" : src.order.length === 0 ? "melody" : "accomp"),
      gain: Number(attrs.gain ?? 1),
      transpose: Number(attrs.transpose ?? 0)
    };
    src.order.push(id);
    src.text[id] = "";
  }
  return id;
}

function setHeader(head: Header, field: string, value: string): void {
  if (field === "M" || field === "Q" || field === "K" || field === "T") head[field] = value;
  else if (field === "L") head.L = value;
}

/** Headers, then the body split by voice; fields met in the body travel with their voice as inline fields. */
export function readSource(abc: string): Source {
  const src: Source = {
    head: { M: "4/4", L: null, Q: "1/4=90", K: "C", T: "" },
    voices: {},
    order: [],
    text: {}
  };
  let cur: string | null = null;
  let inBody = false;
  const say = (text: string): void => {
    cur ??= defineVoice("1", src);
    src.text[cur] += ` ${text}`;
  };
  for (const raw of String(abc).split(/\r?\n/)) {
    const line = raw.replace(/%.*$/, "").trimEnd();
    if (!line.trim()) continue;
    const hm = /^([A-Za-z]):\s*(.*)$/.exec(line);
    if (hm && /^[wW]$/.test(hm[1]!)) continue;
    if (hm && hm[1] === "V") {
      cur = defineVoice(hm[2]!, src);
      inBody = true;
    } else if (hm && !inBody && "XTMLQKCRNOSZ".includes(hm[1]!)) {
      setHeader(src.head, hm[1]!, hm[2]!);
    } else if (hm && "MLQK".includes(hm[1]!)) say(`[${hm[1]}:${hm[2]}]`);
    else {
      inBody = true;
      for (const part of line.split(/(\[V:[^\]]+\])/)) {
        const vm = /^\[V:([^\]]+)\]$/.exec(part);
        if (vm) cur = defineVoice(vm[1]!.trim(), src);
        else if (part.trim()) say(part);
      }
    }
  }
  if (!src.order.length) defineVoice("1", src);
  return src;
}

/** The tonic (a MIDI note near middle C) and scale family of a `K:` text, for tuning the effects to the score. */
export function keyOf(k: string): KeyRef {
  const m = /^\s*([A-G])([#b]?)\s*([A-Za-z]*)/.exec(k || "C");
  if (!m) return { root: 60, scale: "major" };
  const tonic = (LETTER[m[1]!]! + (m[2] === "#" ? 1 : m[2] === "b" ? -1 : 0) + 12) % 12;
  const word = (m[3] ?? "").toLowerCase().slice(0, 3);
  const scale = word === "dor" ? "dorian" : MODES[word] === MINOR ? "minor" : "major";
  return { root: 60 + tonic, scale };
}
