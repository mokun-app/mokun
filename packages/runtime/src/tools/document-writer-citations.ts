/**
 * Spec-driven citation / generated-list plane for DOCX.
 * One owner for styles, cross-refs, figure lists, bibliography, and index —
 * the renderer expands these blocks instead of asking the model for OOXML.
 */

import { formatRefAnchor, parseDocumentRef } from "../utils/document-ref.js";
import type { OfficeDroppedItem } from "./office-dropped.js";
import type { DocumentBlock, DocxSpec } from "./document-writer-types.js";

import { unicodeSlug } from "../utils/text-segmentation.js";
export const CITATION_STYLES = ["apa", "mla", "chicago", "harvard", "din1505"] as const;
export type CitationStyle = (typeof CITATION_STYLES)[number];

export interface CitationSource {
  id: string;
  /** Document ref (`file#anchor`) — a local source renders as "file · location". */
  ref?: string;
  author?: string;
  year?: string;
  title?: string;
  source?: string;
  url?: string;
  pages?: string;
}

export function parseCitationStyle(raw: unknown): CitationStyle {
  if (typeof raw === "string") {
    const key = raw
      .trim()
      .toLowerCase()
      .replace(/[\s_-]/g, "");
    if (key === "din" || key === "din1505") return "din1505";
    if ((CITATION_STYLES as readonly string[]).includes(key)) return key as CitationStyle;
  }
  return "apa";
}

/** `Lizenzen.xlsx#Kosten!C5` → { file: "Lizenzen.xlsx", location: "Kosten!C5" }. */
function splitRef(ref: string): { file: string; location: string | null } {
  const parsed = parseDocumentRef(ref);
  return {
    file: parsed.file || ref,
    location: parsed.anchor ? formatRefAnchor(parsed.anchor) : null
  };
}

export function formatBibliographyEntry(style: CitationStyle, cite: CitationSource): string {
  if (cite.ref && !cite.author) {
    const { file, location } = splitRef(cite.ref);
    const title = cite.title?.trim();
    return `${file}${location ? ` · ${location}` : ""}${title ? ` — ${title}` : ""}`;
  }
  const author = cite.author?.trim() || "Unknown";
  const year = cite.year?.trim() || "n.d.";
  const title = cite.title?.trim() || "Untitled";
  const source = cite.source?.trim();
  const url = cite.url?.trim();
  const pages = cite.pages?.trim();
  switch (style) {
    case "mla":
      return `${author}. "${title}."${source ? ` ${source},` : ""} ${year}${pages ? `, ${pages}` : ""}.${url ? ` ${url}` : ""}`;
    case "chicago":
      return `${author}. ${title}.${source ? ` ${source},` : ""} ${year}.${url ? ` ${url}` : ""}`;
    case "harvard":
      return `${author} (${year}) ${title}${source ? `, ${source}` : ""}${pages ? `, ${pages}` : ""}.${url ? ` ${url}` : ""}`;
    case "din1505":
      return `${author}: ${title}.${source ? ` ${source}.` : ""} ${year}.${url ? ` ${url}` : ""}`;
    default:
      return `${author} (${year}). ${title}.${source ? ` ${source}.` : ""}${url ? ` ${url}` : ""}`;
  }
}

export function formatInTextCitation(style: CitationStyle, cite: CitationSource): string {
  if (cite.ref && !cite.author) {
    const { file, location } = splitRef(cite.ref);
    return `(${file}${location ? `, ${location}` : ""})`;
  }
  const author = cite.author?.trim() || "Unknown";
  const year = cite.year?.trim() || "n.d.";
  const pages = cite.pages?.trim();
  switch (style) {
    case "mla":
      return `(${author}${pages ? ` ${pages}` : ""})`;
    case "chicago":
      return `${author} ${year}`;
    case "din1505":
      return `(${author} ${year})`;
    default:
      return `(${author}, ${year})`;
  }
}

function slug(value: string): string {
  return unicodeSlug(value, "heading", 40);
}

/**
 * What generated blocks point at: citations, figures, headings and index terms.
 * Blocks without an anchor get theirs assigned on the way.
 */
function collectDocxReferences(spec: DocxSpec, style: ReturnType<typeof parseCitationStyle>) {
  const citations = new Map<string, CitationSource>();
  const figures: Array<{ bookmark: string; caption: string; number: number }> = [];
  const headings: Array<{ bookmark: string; text: string }> = [];
  const indexTerms = new Set<string>();
  let figureNumber = 0;

  for (const block of spec.blocks) {
    if (block.heading) {
      const bookmark = block.id?.trim() || `h-${slug(block.heading)}`;
      block.id = bookmark;
      headings.push({ bookmark, text: block.heading });
    }
    if (block.image?.caption) {
      figureNumber += 1;
      const bookmark = block.image.id?.trim() || block.id?.trim() || `fig-${figureNumber}`;
      if (block.image) block.image.id = bookmark;
      block.id = block.id ?? bookmark;
      figures.push({ bookmark, caption: block.image.caption, number: figureNumber });
    }
    if (block.citation?.id) {
      const cite: CitationSource = {
        id: block.citation.id.trim(),
        ...(block.citation.ref ? { ref: block.citation.ref } : {}),
        ...(block.citation.author ? { author: block.citation.author } : {}),
        ...(block.citation.year ? { year: String(block.citation.year) } : {}),
        ...(block.citation.title ? { title: block.citation.title } : {}),
        ...(block.citation.source ? { source: block.citation.source } : {}),
        ...(block.citation.url ? { url: block.citation.url } : {}),
        ...(block.citation.pages ? { pages: block.citation.pages } : {})
      };
      citations.set(cite.id, cite);
      block.id = `cite-${cite.id}`;
      if (!block.paragraph && !block.runs) {
        block.paragraph = formatInTextCitation(style, cite);
        block.xref = { target: `cite-${cite.id}`, kind: "citation" };
      }
    }
    const entries = block.indexEntry;
    if (typeof entries === "string" && entries.trim()) indexTerms.add(entries.trim());
    if (Array.isArray(entries)) {
      for (const entry of entries) {
        if (typeof entry === "string" && entry.trim()) indexTerms.add(entry.trim());
      }
    }
  }

  return { citations, figures, headings, indexTerms };
}

/** Expand figure-list / bibliography / index / xref markers into concrete blocks. */
export function expandDocxGeneratedBlocks(spec: DocxSpec): DocxSpec {
  const style = parseCitationStyle(spec.citationStyle);
  const { citations, figures, headings, indexTerms } = collectDocxReferences(spec, style);

  const blocks: DocumentBlock[] = [];
  for (const block of spec.blocks) {
    if (block.figureList) {
      blocks.push({ heading: "List of Figures", level: 1 });
      blocks.push({
        bullets: figures.map((figure) => `Figure ${figure.number}: ${figure.caption}`),
        numbered: true
      });
      continue;
    }
    if (block.bibliography) {
      blocks.push({ heading: "Bibliography", level: 1 });
      const sorted = [...citations.values()].sort((a, b) =>
        (a.author ?? a.id).localeCompare(b.author ?? b.id)
      );
      blocks.push({
        bullets: sorted.map((cite) => formatBibliographyEntry(style, cite))
      });
      continue;
    }
    if (block.index) {
      blocks.push({ heading: "Index", level: 1 });
      blocks.push({
        bullets: [...indexTerms].sort((a, b) => a.localeCompare(b))
      });
      continue;
    }
    if (block.xref?.target) {
      const resolved = resolveXref(block.xref, { citations, figures, headings, style });
      blocks.push({
        ...block,
        paragraph: resolved.text,
        ...(resolved.anchor ? { runs: [{ text: resolved.text, anchor: resolved.anchor }] } : {})
      });
      continue;
    }
    blocks.push(block);
  }

  return { ...spec, blocks, citationStyle: style };
}

function resolveXref(
  xref: NonNullable<DocumentBlock["xref"]>,
  ctx: {
    citations: Map<string, CitationSource>;
    figures: Array<{ bookmark: string; caption: string; number: number }>;
    headings: Array<{ bookmark: string; text: string }>;
    style: CitationStyle;
  }
): { text: string; anchor?: string } {
  const target = xref.target.trim();
  const cite = ctx.citations.get(target) ?? ctx.citations.get(target.replace(/^cite-/, ""));
  if (cite && (xref.kind === "citation" || !xref.kind)) {
    return { text: formatInTextCitation(ctx.style, cite), anchor: `cite-${cite.id}` };
  }
  const figure =
    ctx.figures.find((item) => item.bookmark === target || `fig-${item.number}` === target) ??
    (xref.kind === "figure"
      ? ctx.figures.find((item) => String(item.number) === target)
      : undefined);
  if (figure) {
    return { text: `Figure ${figure.number}`, anchor: figure.bookmark };
  }
  const heading = ctx.headings.find(
    (item) => item.bookmark === target || slug(item.text) === slug(target)
  );
  if (heading) {
    return { text: heading.text, anchor: heading.bookmark };
  }
  return { text: target };
}

function isTocEntryShape(block: DocumentBlock): boolean {
  if (
    block.heading ||
    block.toc ||
    block.table ||
    block.image ||
    block.quote ||
    block.pageBreak ||
    block.code ||
    block.bibliography ||
    block.figureList ||
    block.index
  ) {
    return false;
  }
  const text = (block.paragraph ?? "").trim();
  return Boolean(text) && text.length <= 160;
}

const LEADER_PAGE_TAIL = /(?:\.{2,}|…+|\t|\s{2,})\s*\d+\s*$/u;

/** A title without its outline number and page-number tail, for comparing a TOC line to a heading. */
function tocTitleKey(text: string): string {
  return text
    .trim()
    .replace(LEADER_PAGE_TAIL, "")
    .replace(/^\d+(?:\.\d+)*[.)]?\s+/u, "")
    .replace(/\s+/gu, " ")
    .toLocaleLowerCase();
}

/**
 * Replace a hand-typed table of contents with a real `{toc}` field. Models
 * often write the outline as paragraphs instead of the `toc` block. The
 * evidence is structural: a run of two or more short paragraphs where each
 * line either ends in a page-number leader or repeats a heading that appears
 * later in the same document. Every collapsed run is reported in `dropped`.
 */
export function collapseFakeTocBlocks(blocks: DocumentBlock[]): {
  blocks: DocumentBlock[];
  dropped: OfficeDroppedItem[];
} {
  const out: DocumentBlock[] = [];
  const dropped: OfficeDroppedItem[] = [];
  let hasToc = blocks.some((block) => Boolean(block.toc));
  for (let i = 0; i < blocks.length; i++) {
    const start = i;
    let end = i;
    while (end < blocks.length && isTocEntryShape(blocks[end]!)) {
      const text = (blocks[end]!.paragraph ?? "").trim();
      const afterRun = new Set<string>();
      for (let k = end + 1; k < blocks.length; k++) {
        const heading = blocks[k]!.heading;
        if (heading) afterRun.add(tocTitleKey(heading));
      }
      if (!LEADER_PAGE_TAIL.test(text) && !afterRun.has(tocTitleKey(text))) break;
      end += 1;
    }
    if (end - start < 2) {
      out.push(blocks[i]!);
      continue;
    }
    dropped.push({
      index: start,
      kind: "block",
      reason: `${end - start} outline lines (repeating later headings or ending in page numbers) ${hasToc ? "removed: the document already has a toc block" : "replaced by a {toc} field"}`
    });
    if (!hasToc) {
      out.push({ toc: { depth: 3 } });
      hasToc = true;
    }
    i = end - 1;
  }
  return { blocks: out, dropped };
}
