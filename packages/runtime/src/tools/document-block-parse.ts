/**
 * Exclusive Word-block parse for create_document.
 *
 * One type per object: extra scholarly/table/code flags on a paragraph are
 * ignored (not rendered as extra blocks). Untyped legacy objects infer a
 * single type — footnote/paragraph wins over dummy table/figureList fills.
 */

import { asScalarString } from "../utils/unknown-record.js";
import { collapseFakeTocBlocks, parseCitationStyle } from "./document-writer-citations.js";
import { buildTypedBlock } from "./document-block-build.js";
import {
  applyFootnotes,
  collectFootnoteTexts,
  exclusiveSignals,
  explicitType,
  inferDocumentBlockType,
  parseTextRuns,
  type DocumentBlockType
} from "./document-block-fields.js";
import type { DocumentBlock, DocumentTheme, DocxSpec } from "./document-writer-types.js";
import {
  capWithDropped,
  type OfficeDroppedItem,
  type OfficeIgnoredItem
} from "./office-dropped.js";
import { OFFICE_LIMITS } from "./definitions/office-spec-limits.js";
import { coerceArray, coerceObject } from "./office-table-normalize.js";

import { truncate } from "../utils/text-utils.js";
export interface ParsedDocxBlocks {
  blocks: DocumentBlock[];
  dropped: OfficeDroppedItem[];
  ignored: OfficeIgnoredItem[];
  requested: number;
}

export function parseBlock(
  raw: unknown,
  theme: DocumentTheme | undefined,
  index: number
): { block: DocumentBlock | null; dropped: OfficeDroppedItem[]; ignored: OfficeIgnoredItem[] } {
  const ignored: OfficeIgnoredItem[] = [];
  const block = coerceObject(raw);
  if (!block) {
    return { block: null, dropped: [{ index, kind: "block", reason: "not an object" }], ignored };
  }
  const typed = explicitType(block);
  const type = inferDocumentBlockType(block);
  if (!type) {
    const sent = Object.keys(block);
    return {
      block: null,
      dropped: [
        {
          index,
          kind: "block",
          reason: sent.length
            ? `no block type or content (sent ${sent.join(", ")}) — start each block with type`
            : "empty block"
        }
      ],
      ignored
    };
  }
  // `text` / `content` are the generic content keys of every typed block
  // ({type:"heading", text}) — a paragraph signal made of them alone is that
  // block's own text, not a second payload.
  const aliasOnlyParagraph =
    typed !== null &&
    typed !== "unknown" &&
    typeof block.paragraph !== "string" &&
    !parseTextRuns(block.runs) &&
    collectFootnoteTexts(block).length === 0;
  const listFamily = (kind: DocumentBlockType) => (kind === "numbered" ? "bullets" : kind);
  const extras = exclusiveSignals(block)
    .filter(
      (signal) =>
        listFamily(signal.type) !== listFamily(type) &&
        !(signal.key === "paragraph" && aliasOnlyParagraph)
    )
    .map((signal) => signal.key);
  if (typed === "unknown" && typeof block.type === "string") extras.push("type");
  if (extras.length > 0) {
    ignored.push({
      index,
      keys: [...new Set(extras)],
      reason: `block type is ${type}`
    });
  }
  return { ...buildTypedBlock(type, block, theme, index), ignored };
}

function isFootnoteOnly(block: DocumentBlock): boolean {
  const notes = collectFootnoteTexts(block);
  if (notes.length === 0) return false;
  return (
    !block.heading &&
    !block.paragraph &&
    !block.runs &&
    !block.table &&
    !block.toc &&
    !block.figureList &&
    !block.bibliography &&
    !block.index &&
    !block.image &&
    !block.quote &&
    !block.bullets &&
    !block.code &&
    !block.citation &&
    !block.xref &&
    !block.pageBreak
  );
}

function canAcceptFootnote(block: DocumentBlock): boolean {
  return Boolean(block.paragraph || block.runs || block.heading);
}

function stitchFootnoteOnlyBlocks(blocks: DocumentBlock[]): DocumentBlock[] {
  const out: DocumentBlock[] = [];
  for (const block of blocks) {
    if (isFootnoteOnly(block) && out.length > 0 && canAcceptFootnote(out[out.length - 1]!)) {
      const prev = out[out.length - 1]!;
      const merged = [...collectFootnoteTexts(prev), ...collectFootnoteTexts(block)];
      delete prev.footnote;
      delete prev.footnotes;
      applyFootnotes(prev, merged);
      continue;
    }
    out.push(block);
  }
  return out;
}

export function parseBlocks(raw: unknown, theme: DocumentTheme | undefined): ParsedDocxBlocks {
  const items = coerceArray(raw);
  const dropped: OfficeDroppedItem[] = [];
  const ignored: OfficeIgnoredItem[] = [];
  const parsed: DocumentBlock[] = [];
  items.forEach((entry, index) => {
    const result = parseBlock(entry, theme, index);
    dropped.push(...result.dropped);
    ignored.push(...result.ignored);
    if (result.block) parsed.push(result.block);
    else if (result.dropped.length === 0) {
      dropped.push({ index, kind: "block", reason: "empty block" });
    }
  });
  const stitched = stitchFootnoteOnlyBlocks(parsed);
  const collapsed = collapseFakeTocBlocks(stitched);
  dropped.push(...collapsed.dropped);
  const capped = capWithDropped(
    collapsed.blocks,
    OFFICE_LIMITS.docxBlocks,
    "block",
    `block cap ${OFFICE_LIMITS.docxBlocks}`
  );
  return {
    blocks: capped.kept,
    dropped: [...dropped, ...capped.dropped],
    ignored,
    requested: items.length
  };
}

export function parseDocxSpec(
  args: Record<string, unknown>
): DocxSpec & { dropped: OfficeDroppedItem[]; ignored: OfficeIgnoredItem[] } {
  const title = typeof args.title === "string" ? truncate(args.title.trim(), 200, "") : "";
  const theme = (coerceObject(args.theme) ?? undefined) as DocumentTheme | undefined;
  const parsed = parseBlocks(args.blocks, theme);
  const properties = coerceObject(args.properties);
  const header = coerceObject(args.header);
  const footer = coerceObject(args.footer);
  return {
    ...(title ? { title } : {}),
    ...(theme ? { theme } : {}),
    blocks: parsed.blocks,
    ...(properties
      ? {
          properties: {
            ...(typeof properties.author === "string" ? { author: properties.author } : {}),
            ...(typeof properties.title === "string" ? { title: properties.title } : {}),
            ...(typeof properties.subject === "string" ? { subject: properties.subject } : {}),
            ...(typeof properties.keywords === "string" ? { keywords: properties.keywords } : {}),
            ...(typeof properties.company === "string" ? { company: properties.company } : {})
          }
        }
      : {}),
    ...(header
      ? {
          header: {
            ...(typeof header.text === "string" ? { text: header.text } : {}),
            ...(header.alignment === "left" ||
            header.alignment === "center" ||
            header.alignment === "right"
              ? { alignment: header.alignment }
              : {}),
            ...(header.pageNumber === true ? { pageNumber: true } : {})
          }
        }
      : {}),
    ...(footer
      ? {
          footer: {
            ...(typeof footer.text === "string" ? { text: footer.text } : {}),
            ...(footer.alignment === "left" ||
            footer.alignment === "center" ||
            footer.alignment === "right"
              ? { alignment: footer.alignment }
              : {}),
            ...(footer.pageNumber === true ? { pageNumber: true } : {})
          }
        }
      : {}),
    ...(args.pageNumber === true ? { pageNumber: true } : {}),
    ...(args.citationStyle != null && asScalarString(args.citationStyle).trim()
      ? { citationStyle: parseCitationStyle(args.citationStyle) }
      : {}),
    dropped: parsed.dropped,
    ignored: parsed.ignored
  };
}

export function overlayDocxMeta(
  sidecar: DocxSpec,
  incoming: DocxSpec,
  args: Record<string, unknown>
): DocxSpec {
  return {
    ...sidecar,
    ...(typeof args.title === "string" && args.title.trim() && incoming.title
      ? { title: incoming.title }
      : {}),
    ...(args.theme != null && incoming.theme ? { theme: incoming.theme } : {}),
    ...(args.properties != null && incoming.properties ? { properties: incoming.properties } : {}),
    ...(args.header != null && incoming.header ? { header: incoming.header } : {}),
    ...(args.footer != null && incoming.footer ? { footer: incoming.footer } : {}),
    ...(args.pageNumber === true ? { pageNumber: true } : {}),
    ...(args.citationStyle != null && incoming.citationStyle
      ? { citationStyle: incoming.citationStyle }
      : {})
  };
}
