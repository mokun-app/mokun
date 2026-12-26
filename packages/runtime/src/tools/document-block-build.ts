/**
 * Typed-block construction for create_document: one builder per block type,
 * each filling the output block from a loosely-typed input object or
 * rejecting it with an actionable drop reason.
 */

import { asScalarString } from "../utils/unknown-record.js";
import { normalizeDocumentRef } from "../utils/document-ref.js";
import { normalizeChartSpec } from "./chart/chart-spec.js";
import {
  applyFootnotes,
  collectFootnoteTexts,
  companions,
  footnoteNoteText,
  headingText,
  listItems,
  paragraphText,
  parseTextRuns,
  stringField,
  type DocumentBlockType
} from "./document-block-fields.js";
import type { DocumentBlock, DocumentTheme } from "./document-writer-types.js";
import { capWithDropped, type OfficeDroppedItem } from "./office-dropped.js";
import { OFFICE_LIMITS } from "./definitions/office-spec-limits.js";
import {
  coerceArray,
  coerceObject,
  normalizeTable,
  normalizeMergeRanges
} from "./office-table-normalize.js";

import { truncate } from "../utils/text-utils.js";
/** `keep: false` drops the block; `dropped` is reported either way. */
interface BuildOutcome {
  keep: boolean;
  dropped: OfficeDroppedItem[];
}

const KEEP: BuildOutcome = { keep: true, dropped: [] };

function reject(index: number, reason: string): BuildOutcome {
  return { keep: false, dropped: [{ index, kind: "block", reason }] };
}

function parseTable(
  block: Record<string, unknown>,
  theme: DocumentTheme | undefined,
  index: number
): { table: DocumentBlock["table"]; dropped: OfficeDroppedItem[] } {
  const dropped: OfficeDroppedItem[] = [];
  const blockTheme = coerceObject(block.theme) as DocumentTheme | null;
  const tableRaw = block.table
    ? {
        ...coerceObject(block.table),
        ...(typeof block.zebra === "boolean" ? { zebra: block.zebra } : {})
      }
    : null;
  const table = tableRaw
    ? normalizeTable(tableRaw, blockTheme ?? theme, {
        columns: OFFICE_LIMITS.xlsxColumns,
        rows: OFFICE_LIMITS.xlsxRows
      })
    : null;
  if (block.table && !table) {
    dropped.push({ index, kind: "table", reason: "table needs columns[] and rows[]" });
  }
  if (table?.dropped.length) dropped.push(...table.dropped);
  if (!table) return { table: undefined, dropped };
  const rawTable = coerceObject(block.table) ?? {};
  const widths = coerceArray(rawTable.widths ?? block.widths)
    .filter((w): w is number => typeof w === "number" && w > 0)
    .slice(0, table.columns.length);
  const merges = normalizeMergeRanges(rawTable.mergeCells ?? block.mergeCells);
  return {
    table: {
      columns: table.columns,
      // Rich cells keep their formatting; Word has no formulas, so a formula cell shows its value.
      rows: table.rows.map((row) =>
        row.map((cell) => {
          if (!cell || typeof cell !== "object") return cell;
          const { formula: _formula, ...rest } = cell;
          return rest;
        })
      ),
      ...(typeof table.zebra === "boolean" ? { zebra: table.zebra } : {}),
      ...(table.theme ? { theme: table.theme } : {}),
      ...(widths.length ? { widths } : {}),
      ...(merges.length ? { mergeCells: merges } : {})
    },
    dropped
  };
}

/**
 * Why a heading/paragraph carried no text, in terms the model can act on: what
 * it sent instead. "empty block" alone made a retry repeat the same shape.
 */
function missingTextDrop(
  index: number,
  type: "heading" | "paragraph",
  block: Record<string, unknown>
): OfficeDroppedItem {
  const sent = Object.keys(block).filter((key) => key !== "type");
  const example =
    type === "heading" ? '{type:"heading", text:"…", level:1}' : '{type:"paragraph", text:"…"}';
  return {
    index,
    kind: "block",
    reason: `${type} without text (sent ${sent.length ? sent.join(", ") : "only type"}) — send ${example}`
  };
}

function buildHeading(
  out: DocumentBlock,
  block: Record<string, unknown>,
  index: number
): BuildOutcome {
  const text = headingText(block);
  if (!text) return { keep: false, dropped: [missingTextDrop(index, "heading", block)] };
  out.heading = text;
  if (typeof block.level === "number") out.level = block.level;
  return KEEP;
}

function buildParagraph(
  out: DocumentBlock,
  block: Record<string, unknown>,
  index: number
): BuildOutcome {
  // {type:"footnote", text} — the block's text IS the note (stitched onto the
  // previous paragraph), not running text.
  const noteBlock = typeof block.type === "string" && block.type.trim() === "footnote";
  const text = noteBlock ? "" : paragraphText(block);
  const runs = noteBlock ? undefined : parseTextRuns(block.runs);
  const ownNote = noteBlock
    ? footnoteNoteText(stringField(block, "footnote", "text", "content"))
    : "";
  const notes = noteBlock ? (ownNote ? [ownNote] : []) : collectFootnoteTexts(block);
  if (text) out.paragraph = text;
  if (runs) out.runs = runs;
  applyFootnotes(out, notes);
  if (!out.paragraph && !out.runs && notes.length === 0 && !out.pageBreak) {
    // A blank or empty text ({text:" "} / {text:""}) is a deliberate spacer, not
    // lost content (title-page spacing).
    const raw = [block.text, block.paragraph, block.content].find(
      (value) => typeof value === "string"
    );
    if (typeof raw === "string") {
      out.paragraph = " ";
      return KEEP;
    }
    return { keep: false, dropped: [missingTextDrop(index, "paragraph", block)] };
  }
  return KEEP;
}

function buildToc(out: DocumentBlock, block: Record<string, unknown>): BuildOutcome {
  const toc = block.toc === true ? { depth: 3 } : coerceObject(block.toc);
  out.toc = {
    depth: typeof toc?.depth === "number" ? toc.depth : 3,
    ...(typeof toc?.title === "string" && toc.title.trim()
      ? { title: truncate(toc.title.trim(), 200, "") }
      : {})
  };
  return KEEP;
}

function buildTable(
  out: DocumentBlock,
  block: Record<string, unknown>,
  theme: DocumentTheme | undefined,
  index: number
): BuildOutcome {
  const parsed = parseTable(block, theme, index);
  if (!parsed.table) return { keep: false, dropped: parsed.dropped };
  out.table = parsed.table;
  return { keep: true, dropped: parsed.dropped };
}

function buildChart(
  out: DocumentBlock,
  block: Record<string, unknown>,
  index: number
): BuildOutcome {
  const chart = normalizeChartSpec(block.chart ?? block);
  if (!chart.ok) return reject(index, `chart: ${chart.error}`);
  out.chart = chart.spec;
  return KEEP;
}

function buildCode(
  out: DocumentBlock,
  block: Record<string, unknown>,
  index: number
): BuildOutcome {
  const code = coerceObject(block.code);
  const text =
    code && typeof code.text === "string" && code.text
      ? code.text
      : stringField(block, "text", "content");
  if (!text) return reject(index, "code needs text");
  out.code = {
    text,
    ...(typeof code?.language === "string" ? { language: code.language } : {})
  };
  return KEEP;
}

/** The first `·` with its surrounding whitespace becomes `#` (`Sheet1 · B2` -> `Sheet1#B2`). */
function citationRefWithAnchor(ref: string): string {
  const dot = ref.indexOf("·");
  if (dot < 0) return ref;
  return `${ref.slice(0, dot).trimEnd()}#${ref.slice(dot + 1).trimStart()}`;
}

function buildCitation(
  out: DocumentBlock,
  block: Record<string, unknown>,
  index: number
): BuildOutcome {
  const citation = coerceObject(block.citation) ?? block;
  // A ref alone is enough: it becomes the id ("cite this cell/page").
  const ref =
    typeof citation.ref === "string" && citation.ref.trim()
      ? normalizeDocumentRef(citationRefWithAnchor(citation.ref))
      : "";
  const id = typeof citation.id === "string" && citation.id.trim() ? citation.id.trim() : ref;
  if (!id) return reject(index, "citation needs id or ref");
  out.citation = {
    id,
    ...(ref ? { ref } : {}),
    ...(typeof citation.author === "string" ? { author: citation.author } : {}),
    ...(citation.year !== undefined ? { year: asScalarString(citation.year) } : {}),
    ...(typeof citation.title === "string" ? { title: citation.title } : {}),
    ...(typeof citation.source === "string" ? { source: citation.source } : {}),
    ...(typeof citation.url === "string" ? { url: citation.url } : {}),
    ...(typeof citation.pages === "string" ? { pages: citation.pages } : {})
  };
  return KEEP;
}

function buildXref(
  out: DocumentBlock,
  block: Record<string, unknown>,
  index: number
): BuildOutcome {
  const xref = coerceObject(block.xref) ?? block;
  if (typeof xref.target !== "string" || !xref.target.trim()) {
    return reject(index, "xref needs target");
  }
  const kind =
    xref.kind === "heading" || xref.kind === "figure" || xref.kind === "citation"
      ? xref.kind
      : undefined;
  out.xref = { target: xref.target.trim(), ...(kind ? { kind } : {}) };
  return KEEP;
}

function buildImage(
  out: DocumentBlock,
  block: Record<string, unknown>,
  index: number
): BuildOutcome {
  const image = coerceObject(block.image) ?? block;
  if (typeof image.src !== "string" || !image.src.trim()) {
    return reject(index, "image needs src");
  }
  out.image = {
    src: image.src,
    ...(typeof image.width === "number" ? { width: image.width } : {}),
    ...(typeof image.height === "number" ? { height: image.height } : {}),
    ...(typeof image.caption === "string" ? { caption: image.caption } : {}),
    ...(typeof image.id === "string" ? { id: image.id } : {})
  };
  return KEEP;
}

function buildQuote(
  out: DocumentBlock,
  block: Record<string, unknown>,
  index: number
): BuildOutcome {
  const quote = coerceObject(block.quote) ?? block;
  const text = typeof quote.text === "string" ? quote.text : stringField(block, "text", "content");
  if (!text) return reject(index, "quote needs text");
  out.quote = {
    text,
    ...(typeof quote.author === "string" ? { author: quote.author } : {}),
    ...(typeof quote.source === "string" ? { source: quote.source } : {})
  };
  return KEEP;
}

function buildList(
  out: DocumentBlock,
  block: Record<string, unknown>,
  type: "bullets" | "numbered"
): BuildOutcome {
  const capped = capWithDropped(
    listItems(block),
    OFFICE_LIMITS.docxBullets,
    "bullet",
    `bullet cap ${OFFICE_LIMITS.docxBullets}`
  );
  if (capped.kept.length === 0) return { keep: false, dropped: capped.dropped };
  out.bullets = capped.kept;
  if (type === "numbered" || block.numbered === true || block.listStyle === "numbered") {
    out.numbered = true;
  }
  return { keep: true, dropped: capped.dropped };
}

function buildPayload(
  type: DocumentBlockType,
  out: DocumentBlock,
  block: Record<string, unknown>,
  theme: DocumentTheme | undefined,
  index: number
): BuildOutcome {
  switch (type) {
    case "heading":
      return buildHeading(out, block, index);
    case "paragraph":
      return buildParagraph(out, block, index);
    case "pageBreak":
      out.pageBreak = true;
      return KEEP;
    case "toc":
      return buildToc(out, block);
    case "bibliography":
      out.bibliography = true;
      return KEEP;
    case "figureList":
      out.figureList = true;
      return KEEP;
    case "index":
      out.index = true;
      return KEEP;
    case "table":
      return buildTable(out, block, theme, index);
    case "chart":
      return buildChart(out, block, index);
    case "code":
      return buildCode(out, block, index);
    case "citation":
      return buildCitation(out, block, index);
    case "xref":
      return buildXref(out, block, index);
    case "image":
      return buildImage(out, block, index);
    case "quote":
      return buildQuote(out, block, index);
    case "bullets":
    case "numbered":
      return buildList(out, block, type);
  }
}

export function buildTypedBlock(
  type: DocumentBlockType,
  block: Record<string, unknown>,
  theme: DocumentTheme | undefined,
  index: number
): { block: DocumentBlock | null; dropped: OfficeDroppedItem[] } {
  const out: DocumentBlock = { ...companions(block) };
  const outcome = buildPayload(type, out, block, theme, index);
  if (!outcome.keep) return { block: null, dropped: outcome.dropped };
  return { block: Object.keys(out).length > 0 ? out : null, dropped: outcome.dropped };
}
