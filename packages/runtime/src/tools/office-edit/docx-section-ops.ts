/**
 * Word section removal on the package: a heading and everything under it up to
 * the next heading of the same or a higher level, cut out of word/document.xml
 * by offset so every byte outside the cut stays as it was. Headings are read by
 * `docx-body-scan.ts` (style level, else outline level).
 */

import {
  describeParagraph,
  headingLevel,
  scanDocxBody,
  visibleText,
  type DocxBody,
  type XmlSpan
} from "./docx-body-scan.js";
import type { OpOutcome } from "./docx-ops.js";
import type { OoxmlPackage } from "./ooxml-package.js";

const DOCUMENT = "word/document.xml";
/** Headings named in a failure; a longer outline is cut with a count. @provenance cap */
const LISTED_HEADINGS = 40;
/** Block-level wrappers whose open and close tag must both lie inside, or both outside, a cut. */
const WRAPPERS = ["sdt", "customXml", "ins", "del", "moveFrom", "moveTo"] as const;

export interface DocxHeading {
  text: string;
  level: number;
  /** Index of the block in `body.blocks`. */
  block: number;
}

function normalized(text: string): string {
  return text.normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase();
}

function readHeadings(xml: string, stylesXml: string | null) {
  const body = scanDocxBody(xml, stylesXml);
  const headings: DocxHeading[] = [];
  body.blocks.forEach((block, index) => {
    if (block.name !== "p") return;
    const paragraph = describeParagraph(xml, block, body.styles);
    const level = headingLevel(paragraph);
    if (level !== undefined)
      headings.push({ text: visibleText(paragraph.xml).trim(), level, block: index });
  });
  return { body, headings };
}

/** Quoted heading texts with their levels — the outline a failed heading lookup shows, so the retry can name one. */
function describe(headings: DocxHeading[]): string {
  if (headings.length === 0) return "the document has none";
  const listed = headings
    .slice(0, LISTED_HEADINGS)
    .map((h) => `"${h.text}" (H${h.level})`)
    .join(", ");
  return headings.length > LISTED_HEADINGS
    ? `${listed}, … ${headings.length - LISTED_HEADINGS} more`
    : listed;
}

export function docxHeadingOutline(pkg: OoxmlPackage): string {
  return describe(readHeadings(pkg.text(DOCUMENT) ?? "", pkg.text("word/styles.xml")).headings);
}

function unbalancedWrapper(fragment: string): boolean {
  return WRAPPERS.some((name) => {
    const opened = fragment.match(new RegExp(`<w:${name}(?=[\\s>])`, "g"))?.length ?? 0;
    const closed = fragment.match(new RegExp(`</w:${name}>`, "g"))?.length ?? 0;
    return opened !== closed;
  });
}

/** The section break a paragraph carries in its `w:pPr`, as an empty paragraph — cutting it would merge two layouts. */
function sectionBreakKeeper(paragraph: string): string {
  const head = /^<w:p\b[^>]*>\s*<w:pPr\b[^>]*>[\s\S]*?<\/w:pPr>/.exec(paragraph)?.[0] ?? "";
  const open = head.indexOf("<w:sectPr");
  if (open < 0) return "";
  const close = head.lastIndexOf("</w:sectPr>");
  const selfClosing = /^<w:sectPr\b[^>]*\/>/.exec(head.slice(open))?.[0];
  const sectPr =
    selfClosing ?? (close > open ? head.slice(open, close + "</w:sectPr>".length) : "");
  return sectPr ? `<w:p><w:pPr>${sectPr}</w:pPr></w:p>` : "";
}

function pick(
  headings: DocxHeading[],
  op: { heading: string; level?: number; occurrence?: number }
): { heading: DocxHeading } | { reason: string } {
  const pool = op.level ? headings.filter((h) => h.level === op.level) : headings;
  const wanted = op.heading.trim();
  const exact = pool.filter((h) => h.text === wanted);
  const matches =
    exact.length > 0 ? exact : pool.filter((h) => normalized(h.text) === normalized(wanted));
  if (matches.length === 0)
    return {
      reason: `no heading "${op.heading}"${op.level ? ` at level ${op.level}` : ""} — headings: ${describe(headings)}`
    };
  if (op.occurrence !== undefined) {
    const chosen = matches[op.occurrence - 1];
    return chosen
      ? { heading: chosen }
      : {
          reason: `"${op.heading}" occurs ${matches.length}× — occurrence ${op.occurrence} does not exist`
        };
  }
  if (matches.length > 1)
    return {
      reason: `"${op.heading}" is ambiguous — ${matches.length} headings match (${matches.map((h, i) => `#${i + 1} H${h.level}`).join(", ")}); nothing deleted. Send level, or occurrence (1-based) to pick one`
    };
  return { heading: matches[0]! };
}

/** What a cut took besides its heading, by kind: paragraphs, list items, tables, images — a count alone hides a list or a picture. */
function removedByKind(body: DocxBody, removed: XmlSpan[], cut: string): string {
  const kinds = { paragraph: 0, "sub-heading": 0, "list item": 0, table: 0 };
  for (const block of removed.slice(1)) {
    if (block.name === "tbl") {
      kinds.table += 1;
      continue;
    }
    const paragraph = describeParagraph(body.xml, block, body.styles);
    if (headingLevel(paragraph) !== undefined) kinds["sub-heading"] += 1;
    else if (paragraph.numbered) kinds["list item"] += 1;
    else kinds.paragraph += 1;
  }
  const images = cut.match(/<w:(?:drawing|pict)\b/g)?.length ?? 0;
  const parts = [
    `${kinds.paragraph} paragraph(s)`,
    ...(kinds["sub-heading"] ? [`${kinds["sub-heading"]} sub-heading(s)`] : []),
    ...(kinds["list item"] ? [`${kinds["list item"]} list item(s)`] : []),
    ...(kinds.table ? [`${kinds.table} table(s)`] : []),
    ...(images ? [`${images} image(s)`] : [])
  ];
  return parts.join(", ");
}

export function docxDeleteSection(
  pkg: OoxmlPackage,
  op: { heading: string; level?: number; occurrence?: number }
): OpOutcome {
  const xml = pkg.text(DOCUMENT);
  if (!xml) return { ok: false, reason: "word/document.xml missing" };
  if (!op.heading.trim())
    return { ok: false, reason: "delete_section needs heading (the section's heading text)" };
  const { body, headings } = readHeadings(xml, pkg.text("word/styles.xml"));
  const picked = pick(headings, op);
  if ("reason" in picked) return { ok: false, reason: picked.reason };
  const { heading } = picked;
  const next = headings.find((h) => h.block > heading.block && h.level <= heading.level);
  const lastBlock = next ? next.block : body.blocks.length;
  const removed: XmlSpan[] = body.blocks.slice(heading.block, lastBlock);
  const start = removed[0]!.start;
  const end = next ? body.blocks[next.block]!.start : removed[removed.length - 1]!.end;
  const cut = xml.slice(start, end);
  if (unbalancedWrapper(cut))
    return {
      ok: false,
      reason: `section "${heading.text}" starts or ends inside a content control or tracked change; nothing deleted`
    };
  const keepers = removed
    .filter((block) => block.name === "p")
    .map((block) => sectionBreakKeeper(xml.slice(block.start, block.end)))
    .join("");
  // A table must not end the body, and a body must not be empty: Word needs a paragraph after it.
  const before = body.blocks[heading.block - 1];
  const needsParagraph = !next && !keepers && (!before || before.name === "tbl");
  const tail = xml.slice(end);
  const at = needsParagraph ? "<w:p/>" : "";
  pkg.setText(DOCUMENT, xml.slice(0, start) + keepers + at + tail);
  return {
    ok: true,
    summary: `deleted section "${heading.text}" (H${heading.level}): heading + ${removedByKind(body, removed, cut)}${keepers ? "; its section break was kept" : ""}`
  };
}

/** Paragraph and first-run formatting a new paragraph copies, without a section break. */
export interface DocxParagraphFormat {
  pPr: string;
  rPr: string;
}

function paragraphFormat(paragraph: string): DocxParagraphFormat {
  const pPr = (/^<w:p\b[^>]*>\s*(<w:pPr\b[\s\S]*?<\/w:pPr>)/.exec(paragraph)?.[1] ?? "")
    .replace(/<w:sectPr\b[\s\S]*?<\/w:sectPr>|<w:sectPr\b[^>]*\/>/g, "")
    .replace(/<w:rPr\b[\s\S]*?<\/w:rPr>/, "");
  const rPr = /<w:r\b[^>]*>\s*(<w:rPr\b[\s\S]*?<\/w:rPr>)/.exec(paragraph)?.[1] ?? "";
  return { pPr, rPr };
}

/**
 * Where a section goes after `heading`'s: before the next heading of the same
 * or a higher level (or after the body's last block), with the formatting of
 * that heading and of the section's last body paragraph for the new one to copy.
 */
export function sectionInsertPoint(
  pkg: OoxmlPackage,
  op: { heading: string; level?: number; occurrence?: number }
):
  | {
      offset: number;
      heading: DocxHeading;
      headingFormat: DocxParagraphFormat;
      bodyFormat?: DocxParagraphFormat;
    }
  | { reason: string } {
  const xml = pkg.text(DOCUMENT) ?? "";
  const { body, headings } = readHeadings(xml, pkg.text("word/styles.xml"));
  const picked = pick(headings, op);
  if ("reason" in picked)
    return { reason: picked.reason.replace("nothing deleted", "nothing inserted") };
  const { heading } = picked;
  const next = headings.find((h) => h.block > heading.block && h.level <= heading.level);
  const blocks = body.blocks.slice(heading.block, next ? next.block : body.blocks.length);
  const offset = next ? body.blocks[next.block]!.start : blocks[blocks.length - 1]!.end;
  const lastBody = blocks
    .slice(1)
    .filter((block) => block.name === "p")
    .map((block) => describeParagraph(xml, block, body.styles))
    .filter(
      (paragraph) =>
        headingLevel(paragraph) === undefined &&
        !paragraph.numbered &&
        visibleText(paragraph.xml).trim()
    )
    .at(-1);
  const headingBlock = body.blocks[heading.block]!;
  return {
    offset,
    heading,
    headingFormat: paragraphFormat(xml.slice(headingBlock.start, headingBlock.end)),
    ...(lastBody ? { bodyFormat: paragraphFormat(lastBody.xml) } : {})
  };
}
