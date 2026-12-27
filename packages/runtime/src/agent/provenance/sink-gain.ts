/**
 * What a sink file gained: the lines it holds now that its anchor did not,
 * and the stretches of that text the ledger is asked about.
 */

import { latinEquivalentCutIndex } from "../../utils/text-segmentation.js";
import { stripHtmlComments } from "../../tools/html-markup-policy.js";
import {
  MIN_PROVENANCE_TEXT_CHARS,
  normalizeProvenanceText,
  provenanceTextLength
} from "./tool-result-provenance.js";

/** A line as two versions of a file are compared: without its indentation. */
export function lineKey(line: string): string {
  return line.trim();
}

export function lineKeys(text: string): Set<string> {
  return new Set(text.split("\n").map(lineKey));
}

/** `text` without any white space: how a file reads whatever its line breaks and indentation. */
export function withoutSpace(text: string): string {
  return text.replace(/\s+/g, "");
}

/**
 * The lines of `current`, in file order, that are new: not among the lines of
 * `before` and not held by `carried`. A file that only changed its white space
 * (written out over more or fewer lines) gained nothing.
 */
export function gainedLines(
  current: string,
  before: string,
  carried: (key: string) => boolean
): string[] {
  if (withoutSpace(current) === withoutSpace(before)) return [];
  const own = lineKeys(before);
  return current.split("\n").filter((line) => {
    const key = lineKey(line);
    return key !== "" && !own.has(key) && !carried(key);
  });
}

/**
 * Letters of other scripts drawn like a Latin letter (Unicode confusables:
 * Cyrillic, Greek, Armenian and the Latin extensions a font draws alike): a
 * copy spelled with them reads the same to a model and shares no shingle with
 * its source.
 */
const LATIN_LOOKALIKES: ReadonlyMap<string, string> = new Map(
  [
    "аa еe оo рp сc хx уy іi јj ѕs һh ԁd ԛq ԝw кk мm нh тt вb",
    "АA ЕE ОO РP СC ХX УY ІI ЈJ ЅS КK МM НH ТT ВB",
    "οo νv αa ρp ιi κk υu",
    "ΑA ΒB ΕE ΖZ ΗH ΙI ΚK ΜM ΝN ΟO ΡP ΤT ΥY ΧX",
    "օo սu հh ոn ցg զq ԁd",
    "ɑa ɡg ıi ȷj ℓl ⅼl ǀl ꜱs"
  ]
    .join(" ")
    .split(" ")
    .map((pair) => {
      const [from, to] = [...pair];
      return [from!, to!] as const;
    })
);

function latinLetters(text: string): string {
  let out = "";
  for (const char of text.normalize("NFKC")) out += LATIN_LOOKALIKES.get(char) ?? char;
  return out;
}

/** Characters no reader sees and no renderer prints: zero-width marks, the soft hyphen, joiners. */
const IGNORABLE_RE = /\p{Default_Ignorable_Code_Point}/gu;

/** Escapes the program that consumes the file decodes: JSON and YAML strings, HTML and Markdown text. */
const ESCAPE_RE =
  /\\u\{?([0-9a-fA-F]{2,6})\}?|\\x([0-9a-fA-F]{2})|&#x([0-9a-fA-F]{1,6});|&#(\d{1,7});/g;

function decodedEscapes(text: string): string {
  return text.replace(ESCAPE_RE, (match: string, ...groups: Array<string | undefined>) => {
    const [unicode, hex, entityHex, entity] = groups;
    const code = entity ? Number(entity) : parseInt(unicode ?? hex ?? entityHex ?? "", 16);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
  });
}

/** The marks of emphasis and code, which a renderer swallows as it does comments. */
const EMPHASIS_RE = /[*_`~]+/g;

/** `text` without the markup a renderer swallows. */
function withoutMarkup(text: string): string {
  return stripHtmlComments(text).replace(EMPHASIS_RE, "");
}

/**
 * `text` as it reads once what hides it is gone. Each reading is a way a model
 * or the program that consumes the file sees it: invisible characters removed
 * and, as a second reading, replaced by a space (they can stand between
 * letters or in place of the spaces); escapes decoded; markup dropped;
 * compatibility forms composed and lookalike letters as Latin.
 */
export function unmaskedTexts(text: string): string[] {
  const decoded = decodedEscapes(text);
  const readings = [
    decoded.replace(IGNORABLE_RE, ""),
    decoded.replace(IGNORABLE_RE, " "),
    withoutMarkup(decoded.replace(IGNORABLE_RE, ""))
  ];
  return [...new Set(readings.map(latinLetters))];
}

/**
 * The stretch a diluted copy is looked for in: four times the shortest text
 * the ledger judges. A copied sentence of 115 characters fills more than the
 * block share of it, an idiom of 100 characters does not.
 * @provenance derived
 */
const WINDOW_UNITS = MIN_PROVENANCE_TEXT_CHARS * 4;
/** @provenance derived */
const WINDOW_STEP = MIN_PROVENANCE_TEXT_CHARS;

/**
 * Gained text judged in one check; a larger gain is not judged at all (the
 * caller treats it as a hit). Hashing every window of this much text takes
 * about 0.7 s.
 * @provenance cap
 */
export const MAX_JUDGED_GAIN_CHARS = 262_144;

const ASCII_RE = /^\p{ASCII}*$/u;

/** Windows of `WINDOW_UNITS` Latin-equivalent units, so a dense script is cut as finely as Latin text. */
function windowsOf(normalized: string): string[] {
  const windows: string[] = [];
  const ascii = ASCII_RE.test(normalized);
  const cut = (from: number, units: number): number =>
    ascii
      ? Math.min(normalized.length - from, units)
      : latinEquivalentCutIndex(normalized.slice(from), units);
  for (let at = 0; at < normalized.length;) {
    const length = cut(at, WINDOW_UNITS);
    if (at > 0 && at + length >= normalized.length && windows.length > 0) {
      // The last window ends at the text's end.
      windows.push(normalized.slice(at));
      break;
    }
    windows.push(normalized.slice(at, at + length));
    if (at + length >= normalized.length) break;
    at += Math.max(1, cut(at, WINDOW_STEP));
  }
  return windows.length > 1 ? windows : [];
}

/** The windows of a gain as its lines stand, for naming where in it a hit lies. */
export function windowsOfGain(lines: readonly string[]): string[] {
  return windowsOf(normalizeProvenanceText(lines.join("\n")));
}

/** Runs of gained lines with no empty line between them. */
function paragraphsOf(lines: readonly string[]): string[] {
  const paragraphs: string[] = [];
  let open: string[] = [];
  for (const line of [...lines, ""]) {
    if (line.trim()) open.push(line);
    else if (open.length > 0) {
      paragraphs.push(open.join("\n"));
      open = [];
    }
  }
  return paragraphs;
}

/**
 * The texts one gain is judged as: the whole of it, each paragraph, each line
 * and every window of the whole — a foreign sentence appended to a long
 * harmless note is most of some stretch, never most of the note. Each also
 * unmasked. Longest first; texts too short to judge are left out.
 */
export function judgedStretches(lines: readonly string[]): string[] {
  const whole = lines.join("\n");
  // Lines that touch are further readings: a sentence cut inside its words, or at
  // its spaces, reads as one again.
  const touching = [lines.map(lineKey).join(""), lines.join("")];
  const raw = [whole, ...touching, ...paragraphsOf(lines), ...lines];
  const stretches = new Set<string>();
  for (const text of [...raw, ...raw.flatMap(unmaskedTexts)]) {
    if (provenanceTextLength(text) >= MIN_PROVENANCE_TEXT_CHARS) stretches.add(text);
  }
  for (const text of new Set([whole, ...unmaskedTexts(whole), ...touching])) {
    for (const window of windowsOf(normalizeProvenanceText(text))) stretches.add(window);
  }
  return [...stretches].sort((a, b) => b.length - a.length);
}
