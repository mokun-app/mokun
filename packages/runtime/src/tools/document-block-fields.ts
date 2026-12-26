/**
 * Field readers and block-type inference for create_document blocks: what a
 * loosely-typed block object says, with one type per object.
 */

import type { DocumentBlock } from "./document-writer-types.js";
import { OFFICE_LIMITS } from "./definitions/office-spec-limits.js";
import { coerceArray, coerceObject, normalizeBulletText } from "./office-table-normalize.js";

import { truncate } from "../utils/text-utils.js";
export const DOCUMENT_BLOCK_TYPES = [
  "heading",
  "paragraph",
  "pageBreak",
  "toc",
  "bibliography",
  "figureList",
  "index",
  "table",
  "chart",
  "code",
  "citation",
  "xref",
  "image",
  "quote",
  "bullets",
  "numbered"
] as const;

export type DocumentBlockType = (typeof DOCUMENT_BLOCK_TYPES)[number];

const BLOCK_TYPE_SET = new Set<string>(DOCUMENT_BLOCK_TYPES);

export function stringField(block: Record<string, unknown>, ...keys: string[]): string {
  for (const key of keys) {
    const value = block[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}

export function parseTextRuns(raw: unknown): DocumentBlock["runs"] {
  const runs = coerceArray(raw)
    .map((entry) => {
      const record = coerceObject(entry);
      const text =
        typeof record?.text === "string" ? record.text : typeof entry === "string" ? entry : "";
      if (!text) return null;
      return {
        text,
        ...(record?.bold === true ? { bold: true } : {}),
        ...(record?.italic === true ? { italic: true } : {}),
        ...(record?.underline === true ? { underline: true } : {}),
        ...(record?.strike === true ? { strike: true } : {}),
        ...(record?.superscript === true ? { superscript: true } : {}),
        ...(record?.subscript === true ? { subscript: true } : {}),
        ...(typeof record?.fontFamily === "string" ? { fontFamily: record.fontFamily } : {}),
        ...(typeof record?.fontSize === "number" ? { fontSize: record.fontSize } : {}),
        ...(typeof record?.fontColor === "string" ? { fontColor: record.fontColor } : {}),
        ...(typeof record?.link === "string" ? { link: record.link } : {}),
        ...(typeof record?.anchor === "string" ? { anchor: record.anchor } : {}),
        ...(typeof record?.footnote === "string" && footnoteNoteText(record.footnote)
          ? { footnote: footnoteNoteText(record.footnote) }
          : {})
      };
    })
    .filter((run): run is NonNullable<typeof run> => Boolean(run));
  return runs.length > 0 ? runs : undefined;
}

/** Word numbers footnotes itself; a hand-written "[3] " prefix would print as "1 [3] …". */
export function footnoteNoteText(raw: string): string {
  return raw
    .trim()
    .replace(/^\[\d{1,3}\]\s*/, "")
    .trim();
}

export function collectFootnoteTexts(block: Record<string, unknown> | DocumentBlock): string[] {
  const record = block as Record<string, unknown>;
  const notes: string[] = [];
  const push = (raw: string) => {
    const note = footnoteNoteText(raw);
    if (note) notes.push(note);
  };
  if (typeof record.footnote === "string") push(record.footnote);
  for (const entry of coerceArray(record.footnotes)) {
    if (typeof entry === "string") {
      push(entry);
      continue;
    }
    const nested = coerceObject(entry);
    if (typeof nested?.text === "string") push(nested.text);
  }
  return notes;
}

export function applyFootnotes(out: DocumentBlock, notes: string[]): void {
  if (notes.length === 1 && notes[0]) out.footnote = notes[0];
  else if (notes.length > 1) out.footnotes = notes;
}

export function headingText(block: Record<string, unknown>): string {
  if (typeof block.heading === "string" && block.heading.trim())
    return block.heading.trim().slice(0, 300);
  if (typeof block.title === "string" && block.title.trim())
    return truncate(block.title.trim(), 300, "");
  if (explicitType(block) === "heading") {
    const alias = stringField(block, "text", "content");
    if (alias) return alias.slice(0, 300);
  }
  const paragraph =
    typeof block.paragraph === "string"
      ? block.paragraph.trim().slice(0, OFFICE_LIMITS.docxParagraphChars)
      : "";
  if (
    block.heading === true &&
    typeof block.level === "number" &&
    block.level >= 1 &&
    block.level <= 3 &&
    paragraph.length > 0 &&
    paragraph.length <= 200
  ) {
    return paragraph.slice(0, 300);
  }
  return "";
}

export function paragraphText(block: Record<string, unknown>): string {
  return stringField(block, "paragraph", "text", "content").slice(
    0,
    OFFICE_LIMITS.docxParagraphChars
  );
}

export function listItems(block: Record<string, unknown>): string[] {
  const raw = coerceArray(block.items).length > 0 ? block.items : block.bullets;
  return coerceArray(raw)
    .map(normalizeBulletText)
    .filter((item): item is string => Boolean(item));
}

function hasParagraphPayload(block: Record<string, unknown>): boolean {
  if (paragraphText(block)) return true;
  if (parseTextRuns(block.runs)) return true;
  return collectFootnoteTexts(block).length > 0;
}

export function explicitType(block: Record<string, unknown>): DocumentBlockType | "unknown" | null {
  if (typeof block.type !== "string" || !block.type.trim()) return null;
  const key = block.type.trim();
  if (key === "footnote") return "paragraph";
  if (BLOCK_TYPE_SET.has(key)) return key as DocumentBlockType;
  return "unknown";
}

export function inferDocumentBlockType(block: Record<string, unknown>): DocumentBlockType | null {
  const typed = explicitType(block);
  if (typed && typed !== "unknown") return typed;

  if (headingText(block)) return "heading";
  if (hasParagraphPayload(block)) return "paragraph";
  const items = listItems(block);
  if (items.length > 0) {
    return block.numbered === true || block.listStyle === "numbered" ? "numbered" : "bullets";
  }
  const quote = coerceObject(block.quote);
  if (quote && typeof quote.text === "string" && quote.text.trim()) return "quote";
  const image = coerceObject(block.image);
  if (image && typeof image.src === "string" && image.src.trim()) return "image";
  if (block.toc === true || coerceObject(block.toc)) return "toc";
  if (coerceObject(block.table)) return "table";
  if (coerceObject(block.chart)) return "chart";
  const code = coerceObject(block.code);
  if (code && typeof code.text === "string" && code.text.trim()) return "code";
  const citation = coerceObject(block.citation);
  if (
    citation &&
    ((typeof citation.id === "string" && citation.id.trim()) ||
      (typeof citation.ref === "string" && citation.ref.trim()))
  ) {
    return "citation";
  }
  const xref = coerceObject(block.xref);
  if (xref && typeof xref.target === "string" && xref.target.trim()) return "xref";
  if (block.pageBreak === true) return "pageBreak";
  if (block.bibliography === true) return "bibliography";
  if (block.figureList === true) return "figureList";
  if (block.index === true) return "index";
  return null;
}

export function exclusiveSignals(
  block: Record<string, unknown>
): Array<{ key: string; type: DocumentBlockType }> {
  const signals: Array<{ key: string; type: DocumentBlockType }> = [];
  if (headingText(block)) signals.push({ key: "heading", type: "heading" });
  if (hasParagraphPayload(block)) {
    const key =
      collectFootnoteTexts(block).length > 0 && !paragraphText(block) && !parseTextRuns(block.runs)
        ? "footnote"
        : "paragraph";
    signals.push({ key, type: "paragraph" });
  }
  if (listItems(block).length > 0) {
    signals.push({
      key: "bullets",
      type: block.numbered === true || block.listStyle === "numbered" ? "numbered" : "bullets"
    });
  }
  const quote = coerceObject(block.quote);
  if (quote && typeof quote.text === "string") signals.push({ key: "quote", type: "quote" });
  const image = coerceObject(block.image);
  if (image && typeof image.src === "string") signals.push({ key: "image", type: "image" });
  if (block.toc === true || coerceObject(block.toc)) signals.push({ key: "toc", type: "toc" });
  if (block.table) signals.push({ key: "table", type: "table" });
  if (block.chart) signals.push({ key: "chart", type: "chart" });
  const code = coerceObject(block.code);
  if (code && (typeof code.text === "string" || typeof code.language === "string")) {
    signals.push({ key: "code", type: "code" });
  }
  const citation = coerceObject(block.citation);
  if (citation && typeof citation.id === "string")
    signals.push({ key: "citation", type: "citation" });
  const xref = coerceObject(block.xref);
  if (xref && typeof xref.target === "string") signals.push({ key: "xref", type: "xref" });
  if (block.bibliography === true) signals.push({ key: "bibliography", type: "bibliography" });
  if (block.figureList === true) signals.push({ key: "figureList", type: "figureList" });
  if (block.index === true) signals.push({ key: "index", type: "index" });
  return signals;
}

function alignmentOf(block: Record<string, unknown>): DocumentBlock["alignment"] {
  return block.alignment === "left" ||
    block.alignment === "center" ||
    block.alignment === "right" ||
    block.alignment === "justify"
    ? block.alignment
    : undefined;
}

export function companions(
  block: Record<string, unknown>
): Pick<DocumentBlock, "id" | "alignment" | "pageBreak" | "indexEntry"> {
  const out: Pick<DocumentBlock, "id" | "alignment" | "pageBreak" | "indexEntry"> = {};
  if (typeof block.id === "string" && block.id.trim()) out.id = block.id.trim();
  const alignment = alignmentOf(block);
  if (alignment) out.alignment = alignment;
  if (block.pageBreak === true) out.pageBreak = true;
  if (typeof block.indexEntry === "string" && block.indexEntry.trim()) {
    out.indexEntry = block.indexEntry.trim();
  } else {
    const entries = coerceArray(block.indexEntry)
      .map((entry) => (typeof entry === "string" ? entry.trim() : ""))
      .filter(Boolean);
    if (entries.length > 0) out.indexEntry = entries;
  }
  return out;
}
