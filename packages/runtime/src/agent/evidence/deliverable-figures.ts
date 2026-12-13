/**
 * Figures a written deliverable shows that nobody gave.
 *
 * A landing page or a report is where a model, asked for "a page about X",
 * fills the gap with social proof and counts it never had ("12.000+
 * customers", "4,9 of 5", "98 %", a visitor total beside the user's real
 * numbers). The figures of its text are held to the same evidence as a chat
 * answer's (`numeric-claims.ts`: the user's own messages and what this
 * conversation's tools returned, across EN/DE spellings, one arithmetic step
 * from backed figures); what differs is how a figure is told from a page's
 * other digits. A deliverable is full of numbers that are not claims — list
 * and step numbers, section numbers, phone numbers, postal codes, version
 * strings — and none can be told by a word list, so the reading uses where
 * a figure stands (alone in its cell or element, a trailing "+", a star or a
 * "/" beside it) and its spelling (grouped thousands, a unit), never the
 * words around it.
 *
 * A `unit` is one text node of a page or one cell / paragraph line of a
 * document. Report only: the caller names the figures, it never rewrites.
 */

import { asciiDigits } from "../../utils/text-utils.js";
import {
  evidenceValues,
  extractClaimNumbers,
  unbackedClaims,
  type ClaimNumber
} from "./numeric-claims.js";
import {
  buildEvidencePassages,
  usableFactor,
  type EvidencePassages
} from "./numeric-derivation.js";
import { writtenValues } from "./numeric-tokens.js";

export interface FigureEvidence {
  values: ReadonlySet<string>;
  passages: EvidencePassages;
}

/** Everything the user gave: their messages and the tool results of the conversation. */
export function buildFigureEvidence(texts: readonly string[]): FigureEvidence {
  return { values: evidenceValues(texts), passages: buildEvidencePassages(texts, usableFactor) };
}

/** Mail addresses and links carry digits that are identifiers. */
const CONTACT_RE = /\S+@\S+\.\S+|(?:https?:\/\/|www\.)\S+/giu;
/** Digit groups joined by spaces, dots, slashes or hyphens: a phone number, a code, a date, a section path. */
const DIGIT_RUN_RE = /\+?\(?\d+\)?(?:[\s/.-]+\(?\d+\)?)+/gu;
const GROUPED_THOUSANDS_RE = /^\d{1,3}(?:([ .\u00a0\u202f])\d{3})+$/u;
/**
 * A run of digit groups starting with "+" or "0" is a phone number from this many digits on (national
 * numbers without an area code are about this short); longer runs of three or more groups are codes anyway.
 * @provenance design
 */
const MIN_PHONE_DIGITS = 7;
/** A line-leading outline number ("2.1 Method"): two or more in one deliverable number its sections. */
const OUTLINE_RE = /^\d{1,2}(?:\.\d{1,2}){1,2}\.?\s+(?=\S)/u;
const MARKER_RE = /^\s*(?:#{1,6}\s+|[-*•]\s+)/u;
/** A count with a trailing plus ("500+", "10k+"); k / M are the SI-style multipliers. */
const PLUS_COUNT_RE = /(?<![\p{L}\p{N}.,/-])(\d{1,3}(?:[.,\u202f\u00a0 ]\d{3})+|\d+)([kKM])?\+/gu;
/** An amount written with the currency sign first ("$12", "£ 9.50"): `numeric-tokens.ts` reads a sign after the figure. */
const PREFIX_AMOUNT_RE =
  /\p{Sc}\s?(\d{1,3}(?:[.,\u202f\u00a0 ']\d{3})+(?:[.,]\d+)?|\d+(?:[.,]\d+)?)(?![\d.,]*\d)/gu;
/**
 * A whole number alone in its cell or element counts as a figure from this value on; 1-9 are step and list
 * numbers. Measured on 21 clean and 19 planted fixture pages and documents (invented briefs, DE / EN / FR / JA /
 * AR): 0 false flags at every floor from 2 to 100, and 47 of 51 planted figures found at 2-10, 45 at 30 and 44
 * at 100 (the counts lost at 100 are alone-in-a-cell values like 14, 42 and 15).
 * @provenance measured
 */
const SMALLEST_STANDALONE_COUNT = 10;
const MULTIPLIER: Readonly<Record<string, number>> = { k: 1e3, K: 1e3, M: 1e6 };

/** Phone numbers, codes, dates and section paths blanked out; grouped thousands ("12 000", "1.234.567") stay. */
function withoutIdentifiers(text: string): string {
  return asciiDigits(text)
    .replace(CONTACT_RE, " ")
    .replace(DIGIT_RUN_RE, (run) => {
      if (GROUPED_THOUSANDS_RE.test(run)) return run;
      const groups = run.split(/[\s/.-]+/).filter(Boolean);
      const digits = run.replace(/\D/g, "").length;
      const phoneLike = groups.length > 2 || (/^[+0]/.test(run) && digits >= MIN_PHONE_DIGITS);
      return phoneLike ? " ".repeat(run.length) : run;
    });
}

interface Unit {
  /** Text without its heading / bullet marker, identifiers blanked. */
  text: string;
  heading: boolean;
}

function readUnits(units: readonly string[]): Unit[] {
  const parsed = units.map((raw) => ({
    text: withoutIdentifiers(raw.replace(MARKER_RE, "")).trim(),
    heading: /^\s*#{1,6}\s/u.test(raw)
  }));
  const outlined = parsed.filter((unit) => OUTLINE_RE.test(unit.text)).length;
  return parsed.map((unit) =>
    unit.heading || outlined >= 2 ? { ...unit, text: unit.text.replace(OUTLINE_RE, "") } : unit
  );
}

const isPlainInteger = (raw: string): boolean => /^[-+]?\d+$/.test(raw);

/** Standalone whole numbers, to tell a counter from a running index (1, 2, 3 …). */
function standaloneIntegers(units: readonly Unit[]): Set<number> {
  const out = new Set<number>();
  for (const unit of units) if (/^\d+$/.test(unit.text)) out.add(Number(unit.text));
  return out;
}

/** A claim, with how the page writes it when `raw` is normalised for the evidence check. */
type FigureClaim = ClaimNumber & { shown?: string };

/** Figures of one unit worth holding to the evidence, by spelling and by where they stand. */
function unitClaims(unit: Unit, standalone: ReadonlySet<number>): FigureClaim[] {
  const out: FigureClaim[] = [];
  const text = unit.text;
  for (const claim of extractClaimNumbers(text)) {
    if (claim.values.every((value) => value === 0)) continue;
    const unitless = !/[%\p{Sc}]|EUR|USD|CHF/u.test(claim.raw);
    const at = unitless ? text.indexOf(claim.raw) : -1;
    const alone = text === claim.raw;
    if (unitless && isPlainInteger(claim.raw)) {
      // Ungrouped digits in running text are codes, postal codes, street numbers.
      if (!alone && !text.includes(`${claim.raw}+`)) continue;
    } else if (unitless && Math.max(...claim.values.map(Math.abs)) < 1000) {
      // A bare decimal is a rating only where it is displayed as one: alone, over a scale, beside a star.
      const after = text.slice(at + claim.raw.length);
      const before = text.slice(0, at);
      const displayed =
        alone ||
        /^\s?\/\s?\d/.test(after) ||
        /^\s?\p{So}/u.test(after) ||
        /\p{So}\s?$/u.test(before);
      if (!displayed) continue;
    }
    out.push(claim);
  }
  if (/^\d+$/.test(text)) {
    const value = Number(text);
    const year = value >= 1900 && value <= 2100;
    const ordinal = standalone.has(value - 1) || standalone.has(value + 1);
    if (value >= SMALLEST_STANDALONE_COUNT && value < 1000 && !year && !ordinal)
      out.push({ raw: text, values: [value] });
  }
  for (const match of text.matchAll(PREFIX_AMOUNT_RE)) {
    const values = writtenValues(match[1]!);
    if (values.length === 0 || values.every((value) => value === 0)) continue;
    if (out.some((claim) => claim.raw === match[1])) continue;
    // "76.80 $": the sign after the figure, as `numeric-tokens.ts` reads a unit.
    const raw = `${match[1]} ${match[0].charAt(0)}`;
    out.push({ raw, values, shown: match[0].replace(/\s+/g, "") });
  }
  for (const match of text.matchAll(PLUS_COUNT_RE)) {
    const number = match[1]!;
    const multiplier = MULTIPLIER[match[2] ?? ""] ?? 1;
    const counts = writtenValues(number);
    const scaled = counts.map((value) => value * multiplier);
    if (Math.max(...scaled) < SMALLEST_STANDALONE_COUNT) continue;
    // "12.000+" is also read as a grouped figure above.
    if (multiplier === 1 && Math.max(...counts) >= 1000) continue;
    out.push({
      raw: `${number}${match[2] ?? ""}+`,
      values: multiplier === 1 ? counts : [...counts, ...scaled]
    });
  }
  return out;
}

/** Figures of `units` that neither the user's messages nor the conversation's tool results contain (document order). */
export function inventedFigures(units: readonly string[], evidence: FigureEvidence): string[] {
  const read = readUnits(units);
  const standalone = standaloneIntegers(read);
  const seen = new Set<string>();
  const claims: FigureClaim[] = [];
  for (const unit of read) {
    for (const claim of unitClaims(unit, standalone)) {
      if (seen.has(claim.raw)) continue;
      seen.add(claim.raw);
      claims.push(claim);
    }
  }
  if (claims.length === 0) return [];
  const shown = new Map(claims.map((claim) => [claim.raw, claim.shown ?? claim.raw]));
  const open = unbackedClaims(
    claims,
    read.map((unit) => unit.text).join("\n"),
    evidence.values,
    evidence.passages,
    true
  );
  return open.map((raw) => shown.get(raw) ?? raw);
}
