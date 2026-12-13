/**
 * PowerPoint edit ops on the package —
 * surgical PresentationML edits; masters, layouts, media and untouched slides
 * keep their bytes.
 */

import { escapeXml, type OoxmlPackage } from "./ooxml-package.js";
import type { OpOutcome } from "./docx-ops.js";
import { missHint, type TextPart } from "./nearest-text.js";
import { paragraphTexts, replaceText } from "./ooxml-text.js";
import { escapeRegExp } from "../../utils/literal-string.js";
import { truncate } from "../../utils/text-utils.js";
import { detectTextLanguage } from "../../agent/chat-language-quality.js";
import { pptxSlideTitle } from "../document/formats/pptx.js";
import { parseXml, slideListEntries } from "../document/xml-lite.js";
import { findSlideIdTag } from "./pptx-slide-list.js";

const PRESENTATION = "ppt/presentation.xml";
const SLIDE_CT = "application/vnd.openxmlformats-officedocument.presentationml.slide+xml";
const SLIDE_REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide";

/** `rId` as it stands in the raw XML text, safe inside a RegExp. */
export function rIdPattern(rId: string): string {
  return escapeRegExp(escapeXml(rId));
}

interface SlideRef {
  /** 1-based position in the deck. */
  number: number;
  part: string;
  rId: string;
}

/** Slides in deck order (presentation.xml sldIdLst → relationships). */
export function pptxSlides(pkg: OoxmlPackage): SlideRef[] {
  const presentation = pkg.text(PRESENTATION) ?? "";
  const rels = pkg.text(pkg.relsPath(PRESENTATION)) ?? "";
  const targets = new Map(
    [...rels.matchAll(/<Relationship\b[^>]*Id="([^"]+)"[^>]*Target="([^"]+)"/g)].map((m) => [
      m[1]!,
      m[2]!
    ])
  );
  const byOrder = slideListEntries(parseXml(presentation)).map((entry) => entry.rId);
  return byOrder.flatMap((rId, i) => {
    const target = targets.get(rId);
    return target
      ? [{ number: i + 1, rId, part: `ppt/${target.replace(/^\.?\//, "").replace(/^\.\.\//, "")}` }]
      : [];
  });
}

function slidesFor(pkg: OoxmlPackage, slide?: number): SlideRef[] | string {
  const slides = pptxSlides(pkg);
  if (slide === undefined) return slides;
  const found = slides.find((s) => s.number === slide);
  return found ? [found] : `slide ${slide} does not exist (the deck has ${slides.length})`;
}

/**
 * Slide text items listed when a miss on one named slide has no close match.
 * @provenance cap
 */
const SLIDE_ITEMS_SHOWN = 8;
/** @provenance cap */
const SLIDE_ITEM_MAX_CHARS = 50;

function slideTextParts(pkg: OoxmlPackage, slides: SlideRef[]): TextPart[] {
  return slides.flatMap((slide) =>
    paragraphTexts(pkg.text(slide.part) ?? "", "a").map((text) => ({
      label: `slide ${slide.number}`,
      group: `slide ${slide.number}`,
      text
    }))
  );
}

function pptxMissHint(pkg: OoxmlPackage, slides: SlideRef[], find: string, named: boolean): string {
  const parts = slideTextParts(pkg, slides);
  const hint = missHint(parts, find);
  if (hint || !named) return hint;
  const items = parts.map((p) => p.text.trim()).filter(Boolean);
  if (!items.length) return " — the slide has no text";
  const shown = items
    .slice(0, SLIDE_ITEMS_SHOWN)
    .map((t) => `"${truncate(t, SLIDE_ITEM_MAX_CHARS, "…")}"`)
    .join(", ");
  return ` — the slide's text: ${shown}${items.length > SLIDE_ITEMS_SHOWN ? `, … (${items.length} items)` : ""}`;
}

export function pptxReplaceText(
  pkg: OoxmlPackage,
  op: { find: string; replace: string; all: boolean; slide?: number }
): OpOutcome {
  if (!op.find) return { ok: false, reason: "find is empty" };
  const slides = slidesFor(pkg, op.slide);
  if (typeof slides === "string") return { ok: false, reason: slides };
  let count = 0;
  for (const slide of slides) {
    const result = replaceText(pkg.text(slide.part) ?? "", "a", op.find, op.replace, {
      all: op.all
    });
    if (result.count) pkg.setText(slide.part, result.xml);
    count += result.count;
    if (!op.all && count) break;
  }
  return count
    ? {
        ok: true,
        summary: `replaced ${count}× "${op.find}" → "${op.replace}"${op.slide ? ` on slide ${op.slide}` : ""}`
      }
    : {
        ok: false,
        reason: `"${op.find}" not found${op.slide ? ` on slide ${op.slide}` : ""}${pptxMissHint(pkg, slides, op.find, op.slide !== undefined)}`
      };
}

export function pptxFillPlaceholders(pkg: OoxmlPackage, values: Record<string, string>): OpOutcome {
  const filled: string[] = [];
  for (const [key, value] of Object.entries(values)) {
    let hits = 0;
    for (const slide of pptxSlides(pkg)) {
      let xml = pkg.text(slide.part) ?? "";
      for (const token of [`{{${key}}}`, `{{ ${key} }}`]) {
        const result = replaceText(xml, "a", token, value, { all: true });
        xml = result.xml;
        hits += result.count;
      }
      if (xml !== pkg.text(slide.part)) pkg.setText(slide.part, xml);
    }
    if (hits) filled.push(`${key} (${hits}×)`);
  }
  const missing = Object.keys(values).filter(
    (key) => !filled.some((f) => f.startsWith(`${key} (`))
  );
  if (!filled.length)
    return { ok: false, reason: `no {{key}} placeholder found for ${missing.join(", ")}` };
  return {
    ok: true,
    summary: `filled ${filled.join(", ")}${missing.length ? `; not found: ${missing.join(", ")}` : ""}`
  };
}

/**
 * Mark a run with the language its new text is written in (proofing and font
 * fallback follow it). Unknown language: keep the run's own `lang`, or none —
 * never a fixed locale (such as de-DE on every inserted run).
 */
export function withTextLanguage(rPr: string, text: string): string {
  const language = detectTextLanguage(text);
  if (!language) return rPr;
  if (/\blang="[^"]*"/.test(rPr)) return rPr.replace(/\blang="[^"]*"/, `lang="${language}"`);
  return rPr.replace(/^<a:rPr\b/, `<a:rPr lang="${language}"`);
}

/** Replace a cell's text, keeping its first run's formatting. */
function setCellText(tc: string, text: string): string {
  return tc.replace(
    /(<a:txBody>)([\s\S]*?)(<\/a:txBody>)/,
    (_m, open: string, body: string, close: string) => {
      const bodyPr = /<a:bodyPr[\s\S]*?(?:\/>|<\/a:bodyPr>)/.exec(body)?.[0] ?? "<a:bodyPr/>";
      const lstStyle = /<a:lstStyle[\s\S]*?(?:\/>|<\/a:lstStyle>)/.exec(body)?.[0] ?? "";
      const pPr = /<a:pPr[\s\S]*?(?:\/>|<\/a:pPr>)/.exec(body)?.[0] ?? "";
      const rPr = withTextLanguage(
        /<a:rPr[\s\S]*?(?:\/>|<\/a:rPr>)/.exec(body)?.[0] ?? "<a:rPr/>",
        text
      );
      const run = text ? `<a:r>${rPr}<a:t>${escapeXml(text)}</a:t></a:r>` : "";
      return `${open}${bodyPr}${lstStyle}<a:p>${pPr}${run}</a:p>${close}`;
    }
  );
}

export function pptxSetTable(
  pkg: OoxmlPackage,
  op: { slide: number; table: number; columns?: string[]; rows: string[][] }
): OpOutcome {
  const slides = slidesFor(pkg, op.slide);
  if (typeof slides === "string") return { ok: false, reason: slides };
  const part = slides[0]!.part;
  const xml = pkg.text(part) ?? "";
  const tables = [...xml.matchAll(/<a:tbl>[\s\S]*?<\/a:tbl>/g)];
  const match = tables[op.table - 1];
  if (!match)
    return {
      ok: false,
      reason: `slide ${op.slide} has ${tables.length} table(s), not ${op.table}`
    };
  const tbl = match[0];
  const gridCols = (tbl.match(/<a:gridCol\b/g) ?? []).length;
  const rowsXml = [...tbl.matchAll(/<a:tr\b[^>]*>[\s\S]*?<\/a:tr>/g)].map((m) => m[0]);
  if (!rowsXml.length) return { ok: false, reason: "table has no rows" };
  const width = op.columns?.length ?? op.rows[0]?.length ?? gridCols;
  if (width !== gridCols) {
    return {
      ok: false,
      reason: `table has ${gridCols} column(s); send rows with exactly ${gridCols} cells (column count cannot change)`
    };
  }
  const templateRow = (header: boolean) => (header ? rowsXml[0]! : (rowsXml[1] ?? rowsXml[0]!));
  const buildRow = (cells: string[], header: boolean) => {
    const template = templateRow(header);
    const tcs = [...template.matchAll(/<a:tc\b[^>]*>[\s\S]*?<\/a:tc>/g)].map((m) => m[0]);
    const openTr = /^<a:tr\b[^>]*>/.exec(template)![0];
    return `${openTr}${tcs.map((tc, i) => setCellText(tc, cells[i] ?? "")).join("")}</a:tr>`;
  };
  const header = op.columns ?? null;
  const newRows = [
    ...(header ? [buildRow(header, true)] : []),
    ...op.rows.map((row) => buildRow(row, false))
  ];
  const keptHeader = header ? [] : [rowsXml[0]!];
  const firstTr = tbl.indexOf(rowsXml[0]!);
  const lastTrEnd = tbl.lastIndexOf("</a:tr>") + "</a:tr>".length;
  const nextTbl =
    tbl.slice(0, firstTr) + [...keptHeader, ...newRows].join("") + tbl.slice(lastTrEnd);
  pkg.setText(part, xml.slice(0, match.index) + nextTbl + xml.slice(match.index + tbl.length));
  return {
    ok: true,
    summary: `table ${op.table} on slide ${op.slide}: ${op.rows.length} row(s)${header ? " + header" : ""}`
  };
}

function relTargets(
  pkg: OoxmlPackage,
  part: string
): Array<{ id: string; type: string; target: string; raw: string }> {
  const rels = pkg.text(pkg.relsPath(part)) ?? "";
  return [...rels.matchAll(/<Relationship\b[^>]*\/>/g)].map((m) => ({
    raw: m[0],
    id: /Id="([^"]+)"/.exec(m[0])?.[1] ?? "",
    type: /Type="([^"]+)"/.exec(m[0])?.[1] ?? "",
    target: /Target="([^"]+)"/.exec(m[0])?.[1] ?? ""
  }));
}

export function pptxSetNotes(pkg: OoxmlPackage, op: { slide: number; text: string }): OpOutcome {
  const slides = slidesFor(pkg, op.slide);
  if (typeof slides === "string") return { ok: false, reason: slides };
  const slide = slides[0]!;
  const notesRel = relTargets(pkg, slide.part).find((r) => r.type.endsWith("/notesSlide"));
  if (!notesRel)
    return {
      ok: false,
      reason: `slide ${op.slide} has no notes page yet (add notes in PowerPoint once, or recreate the deck with notes)`
    };
  const notesPart = `ppt/${notesRel.target.replace(/^\.\.\//, "")}`;
  const xml = pkg.text(notesPart);
  if (!xml) return { ok: false, reason: "notes part missing" };
  let done = false;
  const next = xml.replace(/<p:sp>[\s\S]*?<\/p:sp>/g, (sp) => {
    if (done || !/<p:ph\b[^>]*type="body"/.test(sp)) return sp;
    done = true;
    const paragraphs = op.text
      .split(/\r?\n/)
      .map(
        (line) =>
          `<a:p><a:r>${withTextLanguage("<a:rPr/>", op.text)}<a:t>${escapeXml(line)}</a:t></a:r></a:p>`
      )
      .join("");
    return sp.replace(
      /(<p:txBody>)([\s\S]*?)(<\/p:txBody>)/,
      (_m, open: string, body: string, close: string) => {
        const bodyPr = /<a:bodyPr[\s\S]*?(?:\/>|<\/a:bodyPr>)/.exec(body)?.[0] ?? "<a:bodyPr/>";
        const lstStyle =
          /<a:lstStyle[\s\S]*?(?:\/>|<\/a:lstStyle>)/.exec(body)?.[0] ?? "<a:lstStyle/>";
        return `${open}${bodyPr}${lstStyle}${paragraphs}${close}`;
      }
    );
  });
  if (!done) return { ok: false, reason: "notes page has no body placeholder" };
  pkg.setText(notesPart, next);
  return { ok: true, summary: `notes of slide ${op.slide} set (${op.text.length} chars)` };
}

export function pptxDuplicateSlide(pkg: OoxmlPackage, op: { slide: number }): OpOutcome {
  const slides = slidesFor(pkg, op.slide);
  if (typeof slides === "string") return { ok: false, reason: slides };
  const source = slides[0]!;
  const rels = relTargets(pkg, source.part);
  if (rels.some((r) => /\/(chart|oleObject|diagramData)$/.test(r.type))) {
    return {
      ok: false,
      reason: `slide ${op.slide} holds a chart/embedded object — duplicate it in PowerPoint, or rebuild the deck`
    };
  }
  const numbers = pkg
    .names()
    .map((n) => /^ppt\/slides\/slide(\d+)\.xml$/.exec(n)?.[1])
    .filter(Boolean)
    .map(Number);
  const n = Math.max(0, ...numbers) + 1;
  const part = `ppt/slides/slide${n}.xml`;
  pkg.setText(part, pkg.text(source.part) ?? "");
  const keptRels = rels
    .filter((r) => !r.type.endsWith("/notesSlide"))
    .map((r) => r.raw)
    .join("");
  pkg.setText(
    pkg.relsPath(part),
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${keptRels}</Relationships>`
  );
  pkg.ensureOverride(part, SLIDE_CT);
  const rId = pkg.addRelationship(PRESENTATION, SLIDE_REL, `slides/slide${n}.xml`);
  const presentation = pkg.text(PRESENTATION) ?? "";
  const ids = slideListEntries(parseXml(presentation)).map((entry) => Number(entry.id));
  const newId = Math.max(255, ...ids) + 1;
  const sourceTag = findSlideIdTag(presentation, source.rId);
  if (!sourceTag) return { ok: false, reason: "slide list entry not found" };
  pkg.setText(
    PRESENTATION,
    presentation.replace(
      sourceTag,
      () => `${sourceTag}<p:sldId id="${newId}" r:id="${escapeXml(rId)}"/>`
    )
  );
  return { ok: true, summary: `slide ${op.slide} duplicated as slide ${op.slide + 1}` };
}

/** Remove a part's content-type override (the part itself is gone). */
function removeOverride(pkg: OoxmlPackage, part: string): void {
  const xml = pkg.text("[Content_Types].xml") ?? "";
  const next = xml.replace(new RegExp(`<Override\\b[^>]*PartName="/${part}"[^>]*/>`), "");
  if (next !== xml) pkg.setText("[Content_Types].xml", next);
}

/**
 * Delete slides by their numbers in the deck as it is now; all numbers of one
 * op refer to the same deck (a later op sees the renumbered one). The slide
 * part, its notes page, their relationships and content types go; the
 * slide-list entry, the presentation relationship and section references are
 * removed. A slide another slide links to is refused — its link would dangle.
 */
export function pptxDeleteSlides(pkg: OoxmlPackage, op: { slides: number[] }): OpOutcome {
  const deck = pptxSlides(pkg);
  const wanted = [...new Set(op.slides)];
  if (wanted.length === 0) return { ok: false, reason: "delete_slide needs `slide` or `slides`" };
  const missing = wanted.filter((n) => !deck.some((s) => s.number === n));
  if (missing.length)
    return {
      ok: false,
      reason: `slide ${missing.join(", ")} does not exist (the deck has ${deck.length})`
    };
  if (wanted.length >= deck.length)
    return { ok: false, reason: "a deck keeps at least one slide — delete fewer slides" };
  const targets = deck.filter((s) => wanted.includes(s.number));
  // Named the way the read view names them, so a wrong number is visible in the result.
  const reader = {
    names: pkg.names(),
    text: (n: string) => pkg.text(n),
    bytes: (n: string) => pkg.bytes(n)
  };
  const named = targets.map((s) => {
    const title = pptxSlideTitle(reader, s.part);
    return title ? `${s.number} "${title}"` : String(s.number);
  });
  const targetFiles = new Set(targets.map((s) => s.part.slice(s.part.lastIndexOf("/") + 1)));
  for (const kept of deck.filter((s) => !wanted.includes(s.number))) {
    const linked = relTargets(pkg, kept.part).find(
      (r) => r.type === SLIDE_REL && targetFiles.has(r.target.slice(r.target.lastIndexOf("/") + 1))
    );
    if (linked)
      return {
        ok: false,
        reason: `slide ${kept.number} links to a slide you are deleting — remove that link first, or rebuild the deck`
      };
  }
  let presentation = pkg.text(PRESENTATION) ?? "";
  let presentationRels = pkg.text(pkg.relsPath(PRESENTATION)) ?? "";
  for (const slide of targets) {
    const entry = findSlideIdTag(presentation, slide.rId);
    const id = entry ? /\bid="(\d+)"/.exec(entry)?.[1] : undefined;
    if (entry) presentation = presentation.replace(entry, "");
    if (id)
      presentation = presentation.replace(
        new RegExp(`<p14:sldId\\b[^>]*id="${id}"[^>]*/>`, "g"),
        ""
      );
    presentationRels = presentationRels.replace(
      new RegExp(`<Relationship\\b[^>]*Id="${rIdPattern(slide.rId)}"[^>]*/>`),
      ""
    );
    const notes = relTargets(pkg, slide.part).find((r) => r.type.endsWith("/notesSlide"));
    if (notes) {
      const notesPart = `ppt/${notes.target.replace(/^\.\.\//, "")}`;
      pkg.remove(notesPart);
      pkg.remove(pkg.relsPath(notesPart));
      removeOverride(pkg, notesPart);
    }
    pkg.remove(slide.part);
    pkg.remove(pkg.relsPath(slide.part));
    removeOverride(pkg, slide.part);
  }
  pkg.setText(PRESENTATION, presentation);
  pkg.setText(pkg.relsPath(PRESENTATION), presentationRels);
  return {
    ok: true,
    summary: `deleted slide${wanted.length > 1 ? "s" : ""} ${named.join(", ")}; the deck now has ${deck.length - wanted.length} (later slides moved up)`
  };
}
