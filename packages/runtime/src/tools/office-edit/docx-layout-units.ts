/**
 * Layout units (docx-toc-plan.ts) of an existing Word file, read from
 * word/document.xml and the footnote texts in word/footnotes.xml, so an edited
 * document's TOC gets its page numbers from the same estimate create_document
 * uses — one estimate, two inputs. Read the way create_document writes: an
 * empty paragraph after a table is the table's spacing (the table unit carries
 * it), and the paragraph before a TOC field that keeps with it is the TOC title.
 * Explicit breaks count: `<w:br w:type="page"/>`, `w:pageBreakBefore` (direct
 * or from the style) and section breaks whose next section starts a new page.
 */

import { resolveTheme } from "../document-writer-theme.js";
import type { DocxLayoutUnit } from "../docx-toc-plan.js";
import {
  describeParagraph,
  headingLevel,
  topLevelElements,
  visibleText,
  withoutHiddenContent,
  type DocxBody,
  type DocxParagraph,
  type XmlSpan
} from "./docx-body-scan.js";

export interface DocxHeadingParagraph extends DocxParagraph {
  level: number;
  text: string;
}

export interface DocxXmlLayout {
  units: DocxLayoutUnit[];
  /** Heading paragraphs in the order of the `heading` units. */
  headings: DocxHeadingParagraph[];
  fontSizePt: number;
}

const PAGE_BREAK_RE = /<w:br\b[^>]*w:type="page"[^>]*\/>/g;
const LINE_BREAK_RE = /<w:br\b(?![^>]*w:type="(?:page|column)")[^>]*\/>|<w:cr\/>/g;
const PICTURE_RE =
  /<w:drawing\b[\s\S]*?<\/w:drawing>|<w:pict\b[\s\S]*?<\/w:pict>|<w:object\b[\s\S]*?<\/w:object>/g;
const FOOTNOTE_REF_RE = /<w:footnoteReference\b[^>]*w:id="(-?\d+)"/g;
const RUN_RE = /<w:r\b[^>]*>[\s\S]*?<\/w:r>/g;
const EMU_PER_PT = 12_700; // @provenance external OOXML: 1 pt = 12,700 EMU

function footnoteChars(footnotesXml: string | null): Map<string, number> {
  const chars = new Map<string, number>();
  for (const match of (footnotesXml ?? "").matchAll(
    /<w:footnote\b([^>]*)>([\s\S]*?)<\/w:footnote>/g
  )) {
    if (/w:type=/.test(match[1]!)) continue; // separators
    const id = /w:id="(-?\d+)"/.exec(match[1]!)?.[1];
    if (id !== undefined) chars.set(id, visibleText(match[2]!).length);
  }
  return chars;
}

/** Start type of every section, in order (`w:type`, default nextPage), with each sectPr's offset. */
function sectionStarts(body: DocxBody): Array<{ at: number; newPage: boolean }> {
  return [...body.xml.matchAll(/<w:sectPr\b[\s\S]*?<\/w:sectPr>|<w:sectPr\b[^>]*\/>/g)].map(
    (match) => ({
      at: match.index,
      newPage: !/<w:type w:val="(?:continuous|nextColumn)"/.test(match[0])
    })
  );
}

function tableUnit(xml: string, span: XmlSpan): DocxLayoutUnit {
  const inner = (outer: XmlSpan, name: string) =>
    topLevelElements(xml, [name], xml.indexOf(">", outer.start) + 1, outer.end);
  const rows = inner(span, "tr").map((row) =>
    inner(row, "tc").map((cell) => visibleText(xml.slice(cell.start, cell.end)).length)
  );
  return { kind: "table", columns: Math.max(1, rows[0]?.length ?? 1), rows };
}

/** Units of a body paragraph that is neither heading nor title; empty when it shows nothing. */
function paragraphUnits(paragraph: DocxParagraph, notes: Map<string, number>): DocxLayoutUnit[] {
  const content = withoutHiddenContent(paragraph.xml.slice(paragraph.head.length));
  const units: DocxLayoutUnit[] = [];
  content.split(PAGE_BREAK_RE).forEach((segment, index) => {
    if (index > 0) units.push({ kind: "pageBreak" });
    const chars = visibleText(segment).length;
    const lineBreaks = (segment.match(LINE_BREAK_RE) ?? []).length;
    if (chars === 0 && lineBreaks === 0) return;
    units.push(
      paragraph.numbered
        ? { kind: "listItem", chars }
        : { kind: "text", chars, ...(lineBreaks ? { lineBreaks } : {}) }
    );
  });
  for (const picture of content.match(PICTURE_RE) ?? []) {
    const cy = /<wp:extent\b[^>]*\bcy="(\d+)"/.exec(picture)?.[1];
    units.push({
      kind: "figure",
      ...(cy ? { heightPt: Number(cy) / EMU_PER_PT } : {}),
      captioned: false
    });
  }
  for (const match of content.matchAll(FOOTNOTE_REF_RE))
    units.push({ kind: "footnote", chars: notes.get(match[1]!) ?? 0 });
  return units;
}

/**
 * The body font size: the size most body text is set in (create_document writes
 * its theme size on every run), else the default paragraph style / document
 * defaults, else the renderer's default.
 */
function bodyFontSizePt(
  paragraphs: readonly DocxParagraph[],
  styleSizeHalfPt: number | undefined
): number {
  const charsBySize = new Map<number, number>();
  for (const paragraph of paragraphs) {
    for (const [run] of paragraph.xml.matchAll(RUN_RE)) {
      const chars = visibleText(run).length;
      if (chars === 0) continue;
      const size = Number(/<w:sz w:val="(\d+)"/.exec(run)?.[1] ?? 0);
      charsBySize.set(size, (charsBySize.get(size) ?? 0) + chars);
    }
  }
  const dominant = [...charsBySize].sort((a, b) => b[1] - a[1])[0]?.[0] || styleSizeHalfPt;
  const points = dominant ? dominant / 2 : 0;
  return points >= 6 && points <= 72 ? points : resolveTheme().fontSize;
}

/**
 * Layout of the body. `tocRegions` are the TOC field results (first to last
 * paragraph): each becomes one `toc` unit.
 */
export function docxXmlLayout(
  body: DocxBody,
  footnotesXml: string | null,
  tocRegions: ReadonlyArray<{ start: number; end: number }>
): DocxXmlLayout {
  const notes = footnoteChars(footnotesXml);
  const sections = sectionStarts(body);
  const { xml, blocks, styles } = body;
  const paragraphs = new Map(
    blocks.flatMap((block, index) =>
      block.name === "p" ? [[index, describeParagraph(xml, block, styles)] as const] : []
    )
  );
  const regionOf = (block: XmlSpan) =>
    tocRegions.findIndex((region) => block.start >= region.start && block.end <= region.end);
  const firstOfRegion = new Map<number, number>();
  blocks.forEach((block, index) => {
    const region = regionOf(block);
    if (region >= 0 && !firstOfRegion.has(region)) firstOfRegion.set(region, index);
  });
  // The TOC's own title: the paragraph right before the field that keeps with it.
  const tocTitles = new Set<number>();
  for (const first of firstOfRegion.values()) {
    const before = paragraphs.get(first - 1);
    if (
      !before ||
      regionOf(blocks[first - 1]!) >= 0 ||
      headingLevel(before) !== undefined ||
      !visibleText(before.xml).trim()
    )
      continue;
    if (before.keepNext || /^toc\s*heading$/i.test(before.style.name)) tocTitles.add(first - 1);
  }

  const units: DocxLayoutUnit[] = [];
  const headings: DocxHeadingParagraph[] = [];
  const bodyText: DocxParagraph[] = [];
  blocks.forEach((block, index) => {
    const region = regionOf(block);
    if (region >= 0) {
      if (firstOfRegion.get(region) === index)
        units.push({ kind: "toc", titled: tocTitles.has(index - 1) });
      return;
    }
    if (tocTitles.has(index)) return;
    if (block.name === "tbl") {
      units.push(tableUnit(xml, block));
      return;
    }
    const paragraph = paragraphs.get(index)!;
    if (paragraph.pageBreakBefore) units.push({ kind: "pageBreak" });
    const level = headingLevel(paragraph);
    if (level !== undefined) {
      const text = visibleText(paragraph.xml);
      units.push({ kind: "heading", level, chars: text.length });
      headings.push({ ...paragraph, level, text });
    } else if (paragraph.style.title) {
      units.push({ kind: "title", chars: visibleText(paragraph.xml).length });
    } else {
      const own = paragraphUnits(paragraph, notes);
      // An empty paragraph is a blank line — except create_document's spacer after a table.
      if (own.length === 0 && blocks[index - 1]?.name !== "tbl")
        own.push({ kind: "text", chars: 0 });
      units.push(...own);
      bodyText.push(paragraph);
    }
    const section = /<w:sectPr\b/.test(paragraph.head)
      ? sections.findIndex((entry) => entry.at > paragraph.start && entry.at < paragraph.end)
      : -1;
    if (section >= 0 && (sections[section + 1]?.newPage ?? true)) units.push({ kind: "pageBreak" });
  });
  return { units, headings, fontSizePt: bodyFontSizePt(bodyText, styles.bodySizeHalfPt) };
}
