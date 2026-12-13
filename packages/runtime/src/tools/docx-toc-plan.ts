/**
 * Table-of-contents plan for Word: which headings the TOC lists, the bookmark
 * each entry links to, and the page each heading lands on.
 *
 * A Word TOC is a field. Left empty it shows nothing until Word recomputes it,
 * and making Word recompute on open (`w:updateFields`, a dirty field) raises the
 * "This document contains fields that may refer to other files" prompt on every
 * file. So Mokun writes the field's result up front (cached entries) and never
 * asks Word to update — create_document here, and edit_document when an edit
 * changes the headings (`office-edit/docx-toc-refresh.ts` rebuilds the result in
 * place). Quick Look, Pages, LibreOffice and Word all show a finished TOC, and
 * Word's own update (the F9 key) still rebuilds it exactly.
 *
 * Page numbers come from ONE layout estimate over neutral layout units (title,
 * heading, text, footnote, page break, table, figure …) in the renderer's own
 * geometry (A4, 1" margins, the body font size, footnote space, keep-with-next
 * headings). The units come from a create_document spec (`docxSpecLayoutUnits`)
 * or from an edited file's XML (`office-edit/docx-layout-units.ts`). Explicit
 * page breaks reset the estimate, so a paper whose chapters start on new pages
 * gets exact numbers; long running text may be off by a page until Word
 * updates the field.
 */

import { asScalarString } from "../utils/unknown-record.js";
import type { DocumentBlock, DocxSpec } from "./document-writer-types.js";

export interface DocxTocEntry {
  title: string;
  level: number;
  page: number;
  href: string;
}

export interface DocxTocPlan {
  /** Bookmark name for each heading block index (its `id`, else a `_Toc` name). */
  headingBookmarks: Map<number, string>;
  /** Entries per TOC block index, filtered to that TOC's depth. */
  entriesByToc: Map<number, DocxTocEntry[]>;
}

/** What the page estimate needs to know about a piece of the document — nothing about where it came from. */
export type DocxLayoutUnit =
  | { kind: "title"; chars: number }
  | { kind: "pageBreak" }
  /** The TOC field (one line per heading), with or without its title paragraph. */
  | { kind: "toc"; titled: boolean }
  | { kind: "heading"; level: number; chars: number }
  /** A body paragraph; `lineBreaks` counts explicit line breaks inside it. */
  | { kind: "text"; chars: number; lineBreaks?: number }
  | { kind: "quote"; chars: number; attributed: boolean }
  | { kind: "listItem"; chars: number }
  | { kind: "footnote"; chars: number }
  | { kind: "code"; lines: number }
  /** A picture or chart, kept whole on one page (default height when unknown). */
  | { kind: "figure"; heightPt?: number; captioned: boolean }
  /** Characters of every cell, header row first; `columns` sets the cell width. */
  | { kind: "table"; columns: number; rows: number[][] };

/** A4 body in points: 841.9 × 595.3 page minus 72 pt margins on every side. */
const BODY_HEIGHT_PT = 697.9; // @provenance derived
const BODY_WIDTH_PT = 451.3; // @provenance derived
/** Average glyph advance of proportional body fonts (Calibri/Helvetica), in em. */
const AVG_CHAR_EM = 0.5;
const LINE_HEIGHT_EM = 1.2;
const FOOTNOTE_FONT_PT = 9;
const FOOTNOTE_SEPARATOR_PT = 12;
const PARAGRAPH_AFTER_PT = 6;
const HEADING_SCALE = [1.6, 1.3, 1.15] as const;
const TITLE_SCALE = 2.5;
const PICTURE_DEFAULT_PT = 220;
const CHART_PT = 270;

class PageCursor {
  page = 1;
  private used = 0;
  private footnotesOnPage = 0;

  constructor(private readonly height: number) {}

  breakPage(): void {
    this.page += 1;
    this.used = 0;
    this.footnotesOnPage = 0;
  }

  /** Flowing content: splits across pages. */
  flow(height: number): void {
    this.used += height;
    while (this.used > this.height) {
      this.used -= this.height;
      this.page += 1;
      this.footnotesOnPage = 0;
    }
  }

  /** Content that moves to the next page whole when it does not fit (keep-with-next). */
  keep(height: number): number {
    if (this.used > 0 && this.used + height > this.height) this.breakPage();
    const page = this.page;
    this.flow(height);
    return page;
  }

  footnote(height: number): void {
    this.flow(height + (this.footnotesOnPage === 0 ? FOOTNOTE_SEPARATOR_PT : 0));
    this.footnotesOnPage += 1;
  }
}

function lines(chars: number, perLine: number): number {
  return Math.max(1, Math.ceil(chars / Math.max(1, perLine)));
}

function cellText(cell: unknown): string {
  if (cell === null || cell === undefined) return "";
  if (typeof cell === "object") {
    const value = (cell as { value?: unknown }).value;
    return asScalarString(value);
  }
  return asScalarString(cell);
}

function blockText(block: DocumentBlock): string {
  if (block.paragraph) return block.paragraph;
  return (block.runs ?? []).map((run) => run.text).join("");
}

function footnoteTexts(block: DocumentBlock): string[] {
  return [
    ...(block.runs ?? []).map((run) => run.footnote ?? "").filter(Boolean),
    ...(block.footnote ? [block.footnote] : []),
    ...(block.footnotes ?? [])
  ];
}

function headingDepth(level: number | undefined): number {
  return Math.max(1, Math.min(3, Math.floor(level ?? 1)));
}

/** The page each `heading` unit lands on, in unit order. */
export function estimateHeadingPages(
  units: readonly DocxLayoutUnit[],
  fontSizePt: number
): number[] {
  const lineHeight = fontSizePt * LINE_HEIGHT_EM;
  const perLine = BODY_WIDTH_PT / (fontSizePt * AVG_CHAR_EM);
  const footnoteLine = FOOTNOTE_FONT_PT * LINE_HEIGHT_EM;
  const footnotePerLine = BODY_WIDTH_PT / (FOOTNOTE_FONT_PT * AVG_CHAR_EM);
  const headingCount = units.filter((unit) => unit.kind === "heading").length;
  const cursor = new PageCursor(BODY_HEIGHT_PT);
  const pages: number[] = [];

  for (const unit of units) {
    switch (unit.kind) {
      case "title":
        cursor.flow(
          lines(unit.chars, perLine / TITLE_SCALE) * lineHeight * TITLE_SCALE + PARAGRAPH_AFTER_PT
        );
        break;
      case "pageBreak":
        cursor.breakPage();
        break;
      case "toc":
        cursor.flow(
          (unit.titled ? fontSizePt * 1.4 * LINE_HEIGHT_EM + PARAGRAPH_AFTER_PT : 0) +
            Math.min(headingCount, 60) * lineHeight
        );
        break;
      case "heading": {
        const scale = HEADING_SCALE[headingDepth(unit.level) - 1]!;
        const height = lines(unit.chars, perLine / scale) * lineHeight * scale + 18;
        // keepNext: the heading travels with the first lines of what follows it.
        pages.push(cursor.keep(height + 2 * lineHeight));
        cursor.flow(-2 * lineHeight);
        break;
      }
      case "quote":
        cursor.flow(
          lines(unit.chars, perLine * 0.85) * lineHeight +
            12 +
            (unit.attributed ? lineHeight + 8 : 0)
        );
        break;
      case "text":
        cursor.flow(
          (lines(unit.chars, perLine) + (unit.lineBreaks ?? 0)) * lineHeight + PARAGRAPH_AFTER_PT
        );
        break;
      case "footnote":
        cursor.footnote(lines(unit.chars, footnotePerLine) * footnoteLine);
        break;
      case "listItem":
        cursor.flow(lines(unit.chars, perLine - 6) * lineHeight);
        break;
      case "code":
        cursor.flow(unit.lines * footnoteLine + PARAGRAPH_AFTER_PT);
        break;
      case "figure":
        cursor.keep(
          Math.min(unit.heightPt ?? PICTURE_DEFAULT_PT, BODY_HEIGHT_PT) +
            (unit.captioned ? lineHeight + 8 : 0)
        );
        break;
      case "table": {
        const perCell = perLine / unit.columns;
        for (const row of unit.rows)
          cursor.flow(Math.max(1, ...row.map((chars) => lines(chars, perCell))) * lineHeight + 9);
        cursor.flow(lineHeight + PARAGRAPH_AFTER_PT);
        break;
      }
    }
  }
  return pages;
}

/** Layout units of a create_document spec, in the order the renderer writes them. */
export function docxSpecLayoutUnits(spec: DocxSpec): DocxLayoutUnit[] {
  const units: DocxLayoutUnit[] = [];
  if (spec.title) units.push({ kind: "title", chars: spec.title.length });
  for (const block of spec.blocks) {
    if (block.pageBreak) units.push({ kind: "pageBreak" });
    if (block.toc) units.push({ kind: "toc", titled: true });
    if (block.heading)
      units.push({
        kind: "heading",
        level: headingDepth(block.level),
        chars: block.heading.length
      });
    if (block.quote?.text) {
      units.push({
        kind: "quote",
        chars: block.quote.text.length,
        attributed: Boolean(block.quote.author || block.quote.source)
      });
    }
    const text = blockText(block);
    if (text) units.push({ kind: "text", chars: text.length });
    for (const note of footnoteTexts(block)) units.push({ kind: "footnote", chars: note.length });
    for (const item of block.bullets ?? []) units.push({ kind: "listItem", chars: item.length });
    if (block.code?.text) units.push({ kind: "code", lines: block.code.text.split("\n").length });
    if (block.chart)
      units.push({ kind: "figure", heightPt: CHART_PT, captioned: Boolean(block.chart.title) });
    if (block.image) {
      units.push({
        kind: "figure",
        ...(block.image.height ? { heightPt: block.image.height * 0.75 } : {}),
        captioned: Boolean(block.image.caption)
      });
    }
    if (block.table && block.table.columns.length > 0) {
      const rows = [block.table.columns, ...block.table.rows].map((row) =>
        row.map((cell) => cellText(cell).length)
      );
      units.push({ kind: "table", columns: block.table.columns.length, rows });
    }
  }
  return units;
}

export function buildDocxTocPlan(spec: DocxSpec, fontSizePt: number): DocxTocPlan {
  const headingBookmarks = new Map<number, string>();
  const tocIndexes: number[] = [];
  spec.blocks.forEach((block, index) => {
    if (block.toc) tocIndexes.push(index);
    if (block.heading)
      headingBookmarks.set(index, block.id || `_Toc${String(index).padStart(4, "0")}`);
  });
  const entriesByToc = new Map<number, DocxTocEntry[]>();
  if (tocIndexes.length === 0) return { headingBookmarks, entriesByToc };

  // Heading units follow block order, as `headingBookmarks` does.
  const pages = estimateHeadingPages(docxSpecLayoutUnits(spec), fontSizePt);
  const headingPages = new Map(
    [...headingBookmarks.keys()].map((index, order) => [index, pages[order] ?? 1])
  );

  for (const tocIndex of tocIndexes) {
    const depth = headingDepth(spec.blocks[tocIndex]!.toc?.depth ?? 3);
    const entries: DocxTocEntry[] = [];
    for (const [index, href] of headingBookmarks) {
      const block = spec.blocks[index]!;
      const level = headingDepth(block.level);
      if (level > depth) continue;
      entries.push({ title: block.heading!, level, page: headingPages.get(index) ?? 1, href });
    }
    entriesByToc.set(tocIndex, entries);
  }
  return { headingBookmarks, entriesByToc };
}
