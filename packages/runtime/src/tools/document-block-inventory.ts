/** Block inventory and patch-merge: what type a built block is, and how an edit lands on it. */

import type { DocumentBlock } from "./document-writer-types.js";
import type { DocumentBlockType } from "./document-block-fields.js";

export interface DocumentBlockInventoryEntry {
  index: number;
  type: DocumentBlockType;
  id?: string;
  preview: string;
}

export function describeDocumentBlockType(block: DocumentBlock): DocumentBlockType {
  if (block.heading) return "heading";
  if (block.toc) return "toc";
  if (block.figureList) return "figureList";
  if (block.bibliography) return "bibliography";
  if (block.index) return "index";
  if (block.table) return "table";
  if (block.chart) return "chart";
  if (block.code) return "code";
  if (block.citation) return "citation";
  if (block.xref) return "xref";
  if (block.image) return "image";
  if (block.quote) return "quote";
  if (block.bullets?.length) return block.numbered ? "numbered" : "bullets";
  if (block.paragraph || block.runs || block.footnote || block.footnotes?.length)
    return "paragraph";
  if (block.pageBreak) return "pageBreak";
  return "paragraph";
}

/** Fields that ARE a block's content; everything else (level, numbered, footnotes, style…) is an attribute. */
const BLOCK_CONTENT_KEYS = [
  "heading",
  "paragraph",
  "runs",
  "bullets",
  "quote",
  "code",
  "table",
  "chart",
  "image",
  "citation",
  "xref"
] as const;

/**
 * A patch onto an existing block: same type → the patch's content replaces the
 * old content whole (never two spellings of it), attributes it does not set
 * are kept ("rename heading" keeps its level); another type → a new block.
 */
export function mergeDocumentBlock(previous: DocumentBlock, patch: DocumentBlock): DocumentBlock {
  if (describeDocumentBlockType(previous) !== describeDocumentBlockType(patch)) return patch;
  const setsContent = BLOCK_CONTENT_KEYS.some((key) => patch[key] !== undefined);
  const base: DocumentBlock = { ...previous };
  if (setsContent) for (const key of BLOCK_CONTENT_KEYS) delete base[key];
  return { ...base, ...patch };
}

function blockPreview(block: DocumentBlock): string {
  const candidates = [
    block.heading,
    block.paragraph,
    block.quote?.text,
    block.code?.text,
    block.table?.columns?.join(", "),
    block.chart?.title,
    block.citation?.id,
    block.xref?.target,
    block.image?.caption,
    block.footnote,
    block.footnotes?.[0],
    block.toc ? "toc" : "",
    block.figureList ? "figureList" : "",
    block.bibliography ? "bibliography" : "",
    block.index ? "index" : "",
    block.pageBreak ? "pageBreak" : ""
  ];
  const raw = candidates.find((value) => typeof value === "string" && value.trim()) ?? "";
  return raw.replace(/\s+/g, " ").trim().slice(0, 80);
}

export function documentBlockInventory(blocks: DocumentBlock[]): DocumentBlockInventoryEntry[] {
  return blocks.map((block, index) => ({
    index,
    type: describeDocumentBlockType(block),
    ...(block.id ? { id: block.id } : {}),
    preview: blockPreview(block)
  }));
}
