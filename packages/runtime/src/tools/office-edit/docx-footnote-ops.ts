/**
 * Word footnotes as edit ops — the write side of what the read view
 * (`document/formats/docx.ts`) shows as `[^id]` in running text and
 * `[^id]: text` among the notes, so a model that sees a note can also write one instead of
 * typing `[^54]: …` lines under a heading.
 *
 * Notes are written the way create_document writes them (separators -1 / 0,
 * reference runs in the footnote reference style); a new note copies the
 * paragraph and run formatting of the file's last note, so it looks like its
 * neighbours. A file without notes gets the footnotes part, its relationship,
 * its content type and the two styles. Styles are found by their built-in
 * name ("footnote reference"), not their id: a German Word file calls the same
 * style `Funotenzeichen`.
 */

import path from "node:path";

import { truncate } from "../../utils/text-utils.js";
import { indexList } from "../office-qa-typed-notes.js";
import type { OpOutcome } from "./docx-ops.js";
import { escapeXml, unescapeXml, type OoxmlPackage } from "./ooxml-package.js";
import { insertRunsAfterTextDocx, paragraphTexts } from "./ooxml-text.js";

const DOCUMENT = "word/document.xml";
const W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const REL_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const CONTENT_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml";
const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const SEPARATOR_PPR = '<w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr>';
const EMPTY_FOOTNOTES =
  `${XML_HEAD}<w:footnotes xmlns:w="${W_NS}" xmlns:r="${REL_NS}">` +
  `<w:footnote w:type="separator" w:id="-1"><w:p>${SEPARATOR_PPR}<w:r><w:separator/></w:r></w:p></w:footnote>` +
  `<w:footnote w:type="continuationSeparator" w:id="0"><w:p>${SEPARATOR_PPR}<w:r><w:continuationSeparator/></w:r></w:p></w:footnote>` +
  "</w:footnotes>";
const PARAGRAPH_RE = /<w:p\b[^>]*>[\s\S]*?<\/w:p>/g;
const NOTE_RE = /<w:footnote\b([^>]*)>([\s\S]*?)<\/w:footnote>/g;
/** The read view's own label for a note ("[^54]: "), typed into a note's text. */
const READ_VIEW_LABEL_RE = /^\s*\[\^-?\d+\]:?\s*/;
/** Where the reference run goes while the note does not exist yet (never written). */
const REFERENCE_SLOT = "\u0000footnote-reference\u0000";

interface FootnoteStyles {
  reference: string;
  text: string;
}

/** The part a document relationship of `type` points to (`footnotes`, `styles`), or null. */
function relatedPart(pkg: OoxmlPackage, type: string): string | null {
  for (const [tag] of (pkg.text(pkg.relsPath(DOCUMENT)) ?? "").matchAll(/<Relationship\b[^>]*>/g)) {
    const target = /Target="([^"]+)"/.exec(tag)?.[1];
    if (!target || !tag.includes(`/relationships/${type}"`) || /TargetMode="External"/.test(tag))
      continue;
    return target.startsWith("/") ? target.slice(1) : path.posix.normalize(`word/${target}`);
  }
  return null;
}

/** The part of `type` with its relationship and content type — `empty` when the file has none. */
function ensurePart(pkg: OoxmlPackage, type: string, empty: string): { name: string; xml: string } {
  const related = relatedPart(pkg, type);
  const name = related ?? `word/${type}.xml`;
  if (!related) pkg.addRelationship(DOCUMENT, `${REL_NS}/${type}`, `${type}.xml`);
  pkg.ensureOverride(name, `${CONTENT_TYPE}.${type}+xml`);
  return { name, xml: pkg.text(name) ?? empty };
}

/** Close a self-closing root (`<w:footnotes … />`) so children can be appended. */
function openRoot(xml: string, root: string): string {
  return xml.replace(new RegExp(`<${root}\\b([^>]*?)\\s*/>`), `<${root}$1></${root}>`);
}

function appendToRoot(xml: string, root: string, fragment: string): string {
  const close = xml.lastIndexOf(`</${root}>`);
  return xml.slice(0, close) + fragment + xml.slice(close);
}

/** The footnote reference / text style ids, added to the styles part when missing. */
function ensureFootnoteStyles(pkg: OoxmlPackage): FootnoteStyles {
  const part = ensurePart(pkg, "styles", `${XML_HEAD}<w:styles xmlns:w="${W_NS}"></w:styles>`);
  let xml = openRoot(part.xml, "w:styles");
  const styles = [...xml.matchAll(/<w:style\b[^>]*>[\s\S]*?<\/w:style>/g)].map((m) => ({
    id: /w:styleId="([^"]+)"/.exec(m[0])?.[1] ?? "",
    name: (/<w:name w:val="([^"]+)"/.exec(m[0])?.[1] ?? "").toLowerCase()
  }));
  const find = (name: string, fallback: string) =>
    styles.find((s) => s.name === name)?.id ?? styles.find((s) => s.id === fallback)?.id;
  const basedOn = (id: string) =>
    styles.some((s) => s.id === id) ? `<w:basedOn w:val="${id}"/>` : "";
  const hidden = '<w:uiPriority w:val="99"/><w:semiHidden/><w:unhideWhenUsed/>';
  const reference = find("footnote reference", "FootnoteReference");
  const text = find("footnote text", "FootnoteText");
  const missing = [
    reference
      ? ""
      : `<w:style w:type="character" w:styleId="FootnoteReference"><w:name w:val="footnote reference"/>${basedOn("DefaultParagraphFont")}${hidden}<w:rPr><w:vertAlign w:val="superscript"/></w:rPr></w:style>`,
    text
      ? ""
      : `<w:style w:type="paragraph" w:styleId="FootnoteText"><w:name w:val="footnote text"/>${basedOn("Normal")}${hidden}${SEPARATOR_PPR}<w:rPr><w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr></w:style>`
  ].join("");
  if (missing) xml = appendToRoot(xml, "w:styles", missing);
  if (xml !== pkg.text(part.name)) pkg.setText(part.name, xml);
  return { reference: reference ?? "FootnoteReference", text: text ?? "FootnoteText" };
}

interface Note {
  id: number;
  open: string;
  body: string;
  start: number;
  end: number;
}

/** Regular notes (not the separators) of a footnotes part, in file order. */
function regularNotes(xml: string): Note[] {
  return [...xml.matchAll(NOTE_RE)].flatMap((m) => {
    const id = Number(/w:id="(-?\d+)"/.exec(m[1]!)?.[1]);
    if (!(id > 0) || /w:type="(?!normal")/.test(m[1]!)) return [];
    return [
      { id, open: `<w:footnote${m[1]}>`, body: m[2]!, start: m.index, end: m.index + m[0].length }
    ];
  });
}

/** How a note paragraph is built: its paragraph properties, number run, text formatting, and a space after the number. */
interface NoteShape {
  pPr: string;
  numberRun: string;
  rPr: string;
  lead: string;
}

function defaultShape(styles: FootnoteStyles): NoteShape {
  return {
    pPr: `<w:pPr><w:pStyle w:val="${styles.text}"/></w:pPr>`,
    numberRun: `<w:r><w:rPr><w:rStyle w:val="${styles.reference}"/></w:rPr><w:footnoteRef/></w:r>`,
    rPr: "",
    lead: " "
  };
}

/** The shape of an existing note; `numberRun` is used when it has none of its own. */
function shapeOf(body: string, numberRun: string): NoteShape {
  const paragraph = /<w:p\b[^>]*>([\s\S]*?)<\/w:p>/.exec(body)?.[1] ?? "";
  const runs = [...paragraph.matchAll(/<w:r\b[^>]*>[\s\S]*?<\/w:r>/g)].map((m) => m[0]);
  const textOf = (run: string) =>
    [...run.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)]
      .map((m) => unescapeXml(m[1]!))
      .join("");
  const textRuns = runs.filter((run) => /<w:t[\s>]/.test(run) && !/<w:footnoteRef\b/.test(run));
  const styled = textRuns.find((run) => textOf(run).trim()) ?? textRuns[0];
  return {
    pPr: /^\s*(<w:pPr\/>|<w:pPr>[\s\S]*?<\/w:pPr>)/.exec(paragraph)?.[1] ?? "",
    numberRun: runs.find((run) => /<w:footnoteRef\b/.test(run)) ?? numberRun,
    rPr: styled ? (/^<w:r\b[^>]*>\s*(<w:rPr>[\s\S]*?<\/w:rPr>)/.exec(styled)?.[1] ?? "") : "",
    lead: /^\s/.test(textRuns.map(textOf).join("")) ? " " : ""
  };
}

/** A note's body: one paragraph per line, the number run in the first. */
function noteBody(text: string, shape: NoteShape): string {
  return text
    .split(/\s*\n+\s*/)
    .map((line, i) => {
      const run = `<w:r>${shape.rPr}<w:t xml:space="preserve">${escapeXml(i === 0 ? shape.lead + line : line)}</w:t></w:r>`;
      return `<w:p>${shape.pPr}${i === 0 ? shape.numberRun : ""}${run}</w:p>`;
    })
    .join("");
}

/** Note text without the read view's "[^n]:" label (Word numbers the note itself). */
function noteText(raw: string): { text: string; label?: string } {
  const label = READ_VIEW_LABEL_RE.exec(raw)?.[0];
  return label
    ? { text: raw.slice(label.length).trim(), label: label.trim() }
    : { text: raw.trim() };
}

/** " — dropped the typed label \"[^54]:\" …" for a summary, or "". */
export function droppedLabelsNote(labels: readonly string[]): string {
  return labels.length
    ? ` — dropped the typed label${labels.length > 1 ? "s" : ""} ${labels.map((l) => `"${l}"`).join(", ")} (Word numbers notes itself)`
    : "";
}

function clip(text: string, max = 60): string {
  return truncate(text, max, "…");
}

/**
 * New notes at the end of the footnotes part (made when missing). Returns
 * their ids, one reference run per note for running text, and the read-view
 * labels dropped from their texts.
 */
export function createFootnotes(
  pkg: OoxmlPackage,
  texts: readonly string[]
): { ids: number[]; references: string[]; labels: string[] } {
  const styles = ensureFootnoteStyles(pkg);
  const part = ensurePart(pkg, "footnotes", EMPTY_FOOTNOTES);
  const xml = openRoot(part.xml, "w:footnotes");
  const notes = regularNotes(xml);
  const fresh = defaultShape(styles);
  const shape = notes.length ? shapeOf(notes[notes.length - 1]!.body, fresh.numberRun) : fresh;
  let next =
    Math.max(
      0,
      ...[...xml.matchAll(/<w:footnote\b[^>]*w:id="(-?\d+)"/g)].map((m) => Number(m[1]))
    ) + 1;
  const labels: string[] = [];
  const ids: number[] = [];
  const added = texts.map((raw) => {
    const note = noteText(raw);
    if (note.label) labels.push(note.label);
    const id = next++;
    ids.push(id);
    return `<w:footnote w:id="${id}">${noteBody(note.text, shape)}</w:footnote>`;
  });
  pkg.setText(part.name, appendToRoot(xml, "w:footnotes", added.join("")));
  const references = ids.map(
    (id) =>
      `<w:r><w:rPr><w:rStyle w:val="${styles.reference}"/></w:rPr><w:footnoteReference w:id="${id}"/></w:r>`
  );
  return { ids, references, labels };
}

/** The note id an op names: 45, "45", "[^45]", "^45" (also as the one-item list a coercer may make of "[^45]"). */
export function footnoteId(raw: unknown): number | null {
  if (Array.isArray(raw)) return raw.length === 1 ? footnoteId(raw[0]) : null;
  if (typeof raw === "number") return Number.isInteger(raw) && raw > 0 ? raw : null;
  const match = typeof raw === "string" ? /^\s*\[?\s*\^?\s*(\d+)\s*\]?\s*:?\s*$/.exec(raw) : null;
  return match && Number(match[1]) > 0 ? Number(match[1]) : null;
}

/** `add_footnote`: a real footnote reference right after the first `after` phrase in the body. */
/** A paragraph as the read view shows it: its text, a footnote reference as `[^id]`. */
function readViewText(paragraph: string): string {
  return [
    ...paragraph.matchAll(
      /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:footnoteReference\b[^>]*w:id="(-?\d+)"[^>]*\/>/g
    )
  ]
    .map((m) => (m[2] !== undefined ? `[^${m[2]}]` : unescapeXml(m[1]!)))
    .join("");
}

/**
 * The note with this text that already follows the anchor, if any: a call
 * repeated after a partial failure adds the same note twice behind the same
 * phrase.
 */
function repeatedNote(
  pkg: OoxmlPackage,
  xml: string,
  after: string,
  text: string
): number | undefined {
  const host = [...xml.matchAll(PARAGRAPH_RE)]
    .map((m) => m[0])
    .find((p) => paragraphTexts(p, "w").join("").includes(after));
  if (!host) return undefined;
  const shown = readViewText(host);
  const notes = regularNotes(pkg.text(relatedPart(pkg, "footnotes") ?? "word/footnotes.xml") ?? "");
  const plain = (body: string) => paragraphTexts(body, "w").join(" ").replace(/\s+/g, " ").trim();
  return notes.find(
    (note) =>
      shown.includes(`${after}[^${note.id}]`) &&
      plain(note.body) === text.replace(/\s+/g, " ").trim()
  )?.id;
}

export function docxAddFootnote(pkg: OoxmlPackage, op: { after: string; text: string }): OpOutcome {
  const xml = pkg.text(DOCUMENT);
  if (!xml) return { ok: false, reason: "word/document.xml missing" };
  if (!op.after)
    return {
      ok: false,
      reason: "add_footnote needs after (the phrase in the text the note belongs to)"
    };
  if (!noteText(op.text).text)
    return { ok: false, reason: "add_footnote needs text (the note itself)" };
  const places = paragraphTexts(xml, "w").filter((text) => text.includes(op.after)).length;
  if (places === 0) {
    const marker = /\[\^-?\d+\]/.exec(op.after)?.[0];
    return {
      ok: false,
      reason: marker
        ? `no paragraph contains "${clip(op.after)}" — "${marker}" is how the read view shows a footnote reference, not text in the file; send the words before it`
        : `no paragraph contains "${clip(op.after)}" — send a phrase exactly as it stands in one paragraph`
    };
  }
  const repeat = repeatedNote(pkg, xml, op.after, noteText(op.text).text);
  if (repeat !== undefined) {
    return {
      ok: false,
      reason: `footnote [^${repeat}] with this text already follows "${clip(op.after)}" — nothing added (set_footnote {note:${repeat}, text} changes it)`
    };
  }
  // The reference spot first, the note second: a note is never made without its reference.
  let done = false;
  const next = xml.replace(PARAGRAPH_RE, (paragraph) => {
    if (done) return paragraph;
    const edited = insertRunsAfterTextDocx(paragraph, op.after, REFERENCE_SLOT);
    if (edited === null) return paragraph;
    done = true;
    return edited;
  });
  if (!done)
    return {
      ok: false,
      reason: `"${clip(op.after)}" is not inside a text run that can take a footnote — pick a phrase from ordinary paragraph text`
    };
  const created = createFootnotes(pkg, [op.text]);
  pkg.setText(
    DOCUMENT,
    next.replace(REFERENCE_SLOT, () => created.references[0]!)
  );
  const where = places > 1 ? ` (first of ${places} paragraphs with it)` : "";
  return {
    ok: true,
    summary: `footnote [^${created.ids[0]}] added after "${clip(op.after)}"${where}: "${clip(noteText(op.text).text)}"${droppedLabelsNote(created.labels)}`
  };
}

type NoteLookup =
  | { ok: true; name: string; xml: string; note: Note }
  | { ok: false; reason: string };

function findNote(pkg: OoxmlPackage, opName: string, raw: unknown): NoteLookup {
  const id = footnoteId(raw);
  if (id === null)
    return {
      ok: false,
      reason: `${opName} needs note: the footnote number as the read view shows it ([^n] → n)`
    };
  const name = relatedPart(pkg, "footnotes") ?? "word/footnotes.xml";
  const xml = pkg.text(name) ?? "";
  const notes = regularNotes(xml);
  const note = notes.find((n) => n.id === id);
  if (note) return { ok: true, name, xml, note };
  return {
    ok: false,
    reason: notes.length
      ? `no footnote [^${id}] — the file has footnotes ${indexList(notes.map((n) => n.id).sort((a, b) => a - b))}`
      : `no footnote [^${id}] — the file has no footnotes (add_footnote makes one)`
  };
}

const noteTextOf = (note: Note) => paragraphTexts(note.body, "w").join(" ").trim();

/** `set_footnote`: replace the text of note `[^id]`, keeping its formatting. */
export function docxSetFootnote(pkg: OoxmlPackage, op: { note: unknown; text: string }): OpOutcome {
  const found = findNote(pkg, "set_footnote", op.note);
  if (!found.ok) return found;
  const text = noteText(op.text);
  if (!text.text)
    return {
      ok: false,
      reason: "set_footnote needs text (the new note text); to delete the note use remove_footnote"
    };
  const { note } = found;
  const before = noteTextOf(note);
  if (before === text.text)
    return {
      ok: false,
      reason: `footnote [^${note.id}] already reads "${clip(before)}" — nothing would change`
    };
  // A note without a number run (a custom mark) stays without one.
  const replaced = `${note.open}${noteBody(text.text, shapeOf(note.body, ""))}</w:footnote>`;
  pkg.setText(found.name, found.xml.slice(0, note.start) + replaced + found.xml.slice(note.end));
  return {
    ok: true,
    summary: `footnote [^${note.id}]: "${clip(before)}" → "${clip(text.text)}"${droppedLabelsNote(text.label ? [text.label] : [])}`
  };
}

/** `remove_footnote`: delete note `[^id]` and its reference in the body. */
export function docxRemoveFootnote(pkg: OoxmlPackage, op: { note: unknown }): OpOutcome {
  const found = findNote(pkg, "remove_footnote", op.note);
  if (!found.ok) return found;
  const { note } = found;
  const element = `<w:footnoteReference\\b[^>]*w:id="${note.id}"[^>]*/>`;
  const reference = new RegExp(
    `<w:r\\b[^>]*>(?:(?!</w:r>)[\\s\\S])*?${element}(?:(?!</w:r>)[\\s\\S])*?</w:r>`,
    "g"
  );
  let references = 0;
  const body = (pkg.text(DOCUMENT) ?? "").replace(reference, (run) => {
    references += 1;
    const rest = run.replace(new RegExp(element), "");
    // A run that held only the reference goes with it; one that also holds text keeps the text.
    return /<w:(?:t|tab|br|cr|drawing|sym|fldChar|instrText)\b/.test(rest) ? rest : "";
  });
  if (references) pkg.setText(DOCUMENT, body);
  pkg.setText(found.name, found.xml.slice(0, note.start) + found.xml.slice(note.end));
  return {
    ok: true,
    summary: `footnote [^${note.id}] removed: "${clip(noteTextOf(note))}"${references ? "" : " (it had no reference in the body)"}`
  };
}
