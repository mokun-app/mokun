import type { DocumentBlock } from "./document-writer-types.js";
import { paragraphParts } from "./office-edit/ooxml-text.js";

// ─── Typed note markers ──────────────────────────────────────────────────────
// The class: document text imitating a structural feature by hand. A note
// reference typed into running text — "…verortet.[1]", "…verortet.¹",
// "…verortet.[^1]" — is plain text: Word neither numbers nor links it, and the
// file has no footnote. Models type superscript digits, "[n]" or "[^n]" (the
// read view renders real footnote references as "[^n]") into paragraphs without
// a footnote of their own, often with a typed notes list.
//
// Decisions:
//  - "[n]" is 1–3 digits from 1: years ("[2024]"), "[0]", ranges / lists
//    ("[1–3]", "[0, 1]" — also interval notation) and "[sic]" never count.
//  - superscript digits after a digit or ⁻/⁺ are exponents ("10⁶", "s⁻¹"); a
//    lone ²/³ after a 1–2 letter token is a unit or power ("m²", "cm³", "x²").
//    Invisible format characters (word joiner) before a marker are skipped.
//  - a paragraph that STARTS with a marker is a typed notes-list line, not a
//    reference; a paragraph with its own Word footnote is not reported.
//  - a notes-list line in the caret spelling ("[^54]: …" — markdown's footnote
//    definition and the read view's own notation for a Word note) is reported
//    on its own, even without a typed marker in running text (a notes list
//    under a heading, with no running-text markers, must not pass QA).
//    "[1] Smith, J. …" and "¹ Quelle" lines stay quiet
//    without running-text markers: a numbered bibliography looks the same.
//  - plain digits glued to text ("Interview.2") stay out: indistinguishable
//    from numbers.
// Reported, never rewritten: which note text belongs to which marker is not
// knowable from the document.

const SUPERSCRIPT_DIGITS = "¹²³⁰⁴-⁹";
const TYPED_MARKER_RE = new RegExp(`\\[\\^?[1-9]\\d{0,2}\\]|[${SUPERSCRIPT_DIGITS}]+`, "gu");
const NOTE_LINE_RE = new RegExp(
  `^[\\s\\p{Cf}]*(?:\\[\\^?[1-9]\\d{0,2}\\]|[${SUPERSCRIPT_DIGITS}]+)`,
  "u"
);
const CARET_NOTE_LINE_RE = /^[\s\p{Cf}]*\[\^[1-9]\d{0,2}\]/u;

/** One paragraph-like unit: its visible text and the Word footnotes anchored in it. */
export interface NoteMarkerUnit {
  /** Spec inventory index, when the unit comes from a create_document spec. */
  index?: number;
  text: string;
  footnotes: number;
}

export interface TypedNoteMarkerScan {
  /** Typed markers in running text of units without a Word footnote of their own. */
  markers: number;
  /** Where they are (inventory indexes, else paragraph ordinals), ascending, unique. */
  at: number[];
  /** First marker of each spelling seen ("[1]", "¹", "[^1]"). */
  samples: string[];
  /** Units that start with a typed marker — a hand-made notes list. */
  noteLines: number[];
  /** The note lines in the caret spelling ("[^54]: …") — reported even without running-text markers. */
  caretLines: number[];
  /** Word footnotes in the document, and the units that carry them. */
  footnotes: number;
  footnoteAt: number[];
}

function isExponent(text: string, start: number, run: string): boolean {
  let i = start - 1;
  while (i >= 0 && /\p{Cf}/u.test(text[i]!)) i -= 1;
  const prev = i >= 0 ? text[i]! : "";
  if (/\d/.test(prev) || prev === "⁺" || prev === "⁻") return true;
  if (run !== "²" && run !== "³") return false;
  let j = i;
  while (j >= 0 && /\p{L}/u.test(text[j]!)) j -= 1;
  return i - j >= 1 && i - j <= 2;
}

/** Typed note-reference markers in one piece of running text. */
export function typedNoteMarkers(text: string): string[] {
  const found: string[] = [];
  for (const match of text.matchAll(TYPED_MARKER_RE)) {
    const marker = match[0];
    if (!marker.startsWith("[") && isExponent(text, match.index, marker)) continue;
    found.push(marker);
  }
  return found;
}

/** Whether text carries a typed note marker — in running text or as a notes-list line start. */
export function hasTypedNoteMarker(text: string): boolean {
  return NOTE_LINE_RE.test(text) || typedNoteMarkers(text).length > 0;
}

function markerSpelling(marker: string): string {
  return marker.startsWith("[^") ? "caret" : marker.startsWith("[") ? "bracket" : "superscript";
}

function pushUnique(list: number[], value: number): void {
  if (list[list.length - 1] !== value) list.push(value);
}

export function scanTypedNoteMarkers(units: readonly NoteMarkerUnit[]): TypedNoteMarkerScan {
  const scan: TypedNoteMarkerScan = {
    markers: 0,
    at: [],
    samples: [],
    noteLines: [],
    caretLines: [],
    footnotes: 0,
    footnoteAt: []
  };
  const spellings = new Set<string>();
  units.forEach((unit, ordinal) => {
    const where = unit.index ?? ordinal;
    scan.footnotes += unit.footnotes;
    if (unit.footnotes > 0) pushUnique(scan.footnoteAt, where);
    if (!unit.text.trim()) return;
    if (NOTE_LINE_RE.test(unit.text)) {
      pushUnique(scan.noteLines, where);
      if (CARET_NOTE_LINE_RE.test(unit.text)) pushUnique(scan.caretLines, where);
      return;
    }
    if (unit.footnotes > 0) return;
    const found = typedNoteMarkers(unit.text);
    if (found.length === 0) return;
    scan.markers += found.length;
    pushUnique(scan.at, where);
    for (const marker of found) {
      const spelling = markerSpelling(marker);
      if (!spellings.has(spelling)) {
        spellings.add(spelling);
        scan.samples.push(marker);
      }
    }
  });
  return scan;
}

/** A create_document spec as scan units — one per paragraph / list item, keyed by inventory index. */
export function docxSpecNoteUnits(blocks: readonly DocumentBlock[]): NoteMarkerUnit[] {
  const units: NoteMarkerUnit[] = [];
  blocks.forEach((block, index) => {
    const footnotes =
      (block.footnote ? 1 : 0) +
      (block.footnotes?.length ?? 0) +
      (block.runs?.filter((run) => run.footnote).length ?? 0);
    if (block.paragraph !== undefined || block.runs) {
      units.push({
        index,
        text: block.paragraph ?? (block.runs ?? []).map((run) => run.text).join(""),
        footnotes
      });
    } else if (block.bullets?.length) {
      block.bullets.forEach((item, i, all) =>
        units.push({ index, text: item, footnotes: i === all.length - 1 ? footnotes : 0 })
      );
    } else if (footnotes > 0) {
      units.push({ index, text: "", footnotes });
    }
  });
  return units;
}

/** `word/document.xml` as scan units — one per paragraph, footnotes = its footnote references. */
export function docxXmlNoteUnits(documentXml: string): NoteMarkerUnit[] {
  return paragraphParts(documentXml, "w").map((part) => ({
    text: part.text,
    footnotes: (part.xml.match(/<w:footnoteReference\b/g) ?? []).length
  }));
}

/** "6, 7, 15–17, …" — runs of three or more collapsed, at most `max` groups. */
export function indexList(indexes: readonly number[], max = 12): string {
  const groups: string[] = [];
  for (let i = 0; i < indexes.length; i += 1) {
    let j = i;
    while (j + 1 < indexes.length && indexes[j + 1] === indexes[j]! + 1) j += 1;
    if (j - i >= 2) groups.push(`${indexes[i]}–${indexes[j]}`);
    else for (let k = i; k <= j; k += 1) groups.push(String(indexes[k]));
    i = j;
  }
  return groups.length > max ? `${groups.slice(0, max).join(", ")}, …` : groups.join(", ");
}

/**
 * The model-facing statement of a scan, or undefined when no paragraph carries
 * typed markers and no paragraph is a "[^n]" notes line. `inventory` names
 * spec indexes (create_document); without it the counts stand alone (a file's
 * paragraph ordinals are not addressable).
 */
export function typedNoteMarkerSummary(
  scan: TypedNoteMarkerScan,
  options: { inventory?: boolean } = {}
): string | undefined {
  if (scan.markers === 0 && scan.caretLines.length === 0) return undefined;
  const at = (indexes: readonly number[]) =>
    options.inventory && indexes.length ? ` (inventory ${indexList(indexes)})` : "";
  const samples = scan.samples.map((marker) => `"${marker}"`).join(" / ");
  const footnotes = scan.footnotes
    ? `the document's ${scan.footnotes} Word footnote(s) sit elsewhere${options.inventory ? ` (inventory ${indexList(scan.footnoteAt)})` : ""}`
    : "the document has no Word footnotes";
  if (scan.markers === 0) {
    return (
      `Typed notes list: ${scan.caretLines.length} paragraph(s)${at(scan.caretLines)} start with "[^n]" — the read view's notation for a Word footnote, typed as plain text; ${footnotes}. ` +
      "Word neither numbers nor links typed notes."
    );
  }
  const list = scan.noteLines.length
    ? ` ${scan.noteLines.length} paragraph(s)${at(scan.noteLines)} start with a marker — a typed notes list.`
    : "";
  return (
    `Typed note markers: ${scan.markers} like ${samples} in ${scan.at.length} paragraph(s) without a Word footnote${at(scan.at)}; ${footnotes}. ` +
    `Typed markers are plain text — Word neither numbers nor links them.${list}`
  );
}
