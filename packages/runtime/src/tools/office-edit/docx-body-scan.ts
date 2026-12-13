/**
 * Read-only structure of a Word body for the TOC refresh and its page
 * estimate: the top-level blocks (paragraphs, tables) with their offsets in
 * word/document.xml, which paragraphs are headings, and the style facts the
 * layout needs. Headings are the built-in heading styles by style NAME
 * ("heading 1" in every Word language, whatever the style id), plus — for a
 * TOC with `\u` — a paragraph's own outline level. Headings inside tables or
 * text boxes are not read. Offsets let the caller patch the XML in place.
 */

import { unescapeXml } from "./ooxml-package.js";

export interface XmlSpan {
  name: string;
  start: number;
  end: number;
}

/** Top-level `w:<name>` elements in `[from, to)`; nested ones belong to their parent. */
export function topLevelElements(
  xml: string,
  names: readonly string[],
  from = 0,
  to = xml.length
): XmlSpan[] {
  const re = new RegExp(`<(/?)w:(${names.join("|")})(?=[\\s>/])[^>]*?(/?)>`, "g");
  re.lastIndex = from;
  const spans: XmlSpan[] = [];
  const stack: Array<{ name: string; start: number }> = [];
  for (let match = re.exec(xml); match && match.index < to; match = re.exec(xml)) {
    const [tag, closing, name = "", selfClosing] = match;
    if (closing) {
      const at = stack.map((open) => open.name).lastIndexOf(name);
      if (at < 0) continue;
      const open = stack[at]!;
      stack.length = at;
      if (at === 0) spans.push({ name, start: open.start, end: match.index + tag.length });
    } else if (selfClosing) {
      if (stack.length === 0)
        spans.push({ name, start: match.index, end: match.index + tag.length });
    } else {
      stack.push({ name, start: match.index });
    }
  }
  return spans;
}

/** Text boxes and the fallback copy of alternate content — not part of the paragraph's own line. */
const HIDDEN_RE =
  /<w:txbxContent\b[\s\S]*?<\/w:txbxContent>|<mc:Fallback\b[\s\S]*?<\/mc:Fallback>/g;

export function withoutHiddenContent(fragment: string): string {
  return fragment.replace(HIDDEN_RE, "");
}

/** Visible text of a paragraph or run fragment; a tab in a run reads as a space ("1<tab>Einleitung"). */
export function visibleText(fragment: string): string {
  let text = "";
  for (const match of withoutHiddenContent(fragment).matchAll(
    /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\/>/g
  )) {
    text += match[1] === undefined ? " " : unescapeXml(match[1]);
  }
  return text;
}

/** The paragraph's open tag plus its `w:pPr` (the first child), as one prefix. */
export function paragraphHead(paragraph: string): string {
  return (
    /^<w:p\b[^>]*>(?:\s*(?:<w:pPr\b[^>]*>[\s\S]*?<\/w:pPr>|<w:pPr\/>))?/.exec(paragraph)?.[0] ?? ""
  );
}

/** An on/off property (`<w:keepNext/>`, `<w:pageBreakBefore w:val="0"/>`); undefined when absent. */
export function onOff(xml: string, name: string): boolean | undefined {
  const match = new RegExp(`<w:${name}(?:\\s+w:val="([^"]*)")?\\s*/>`).exec(xml);
  if (!match) return undefined;
  return !/^(?:0|false|off)$/i.test(match[1] ?? "true");
}

function headingIdLevel(id: string | undefined): number | undefined {
  const level = id ? /^Heading([1-9])$/.exec(id)?.[1] : undefined;
  return level ? Number(level) : undefined;
}

function numbering(xml: string): boolean | undefined {
  const id = /<w:numPr>[\s\S]*?<w:numId w:val="(\d+)"/.exec(xml)?.[1];
  return id === undefined ? undefined : id !== "0";
}

interface StyleRecord {
  name: string;
  basedOn?: string;
  headingLevel?: number;
  title: boolean;
  pageBreakBefore?: boolean;
  keepNext?: boolean;
  numbered?: boolean;
  sizeHalfPt?: number;
}

export interface DocxStyleFacts {
  name: string;
  headingLevel?: number;
  title: boolean;
  pageBreakBefore: boolean;
  keepNext: boolean;
  numbered: boolean;
}

export interface DocxStyles {
  /** Facts of a paragraph style (the default paragraph style when absent), basedOn chain resolved. */
  facts(styleId: string | undefined): DocxStyleFacts;
  /** Body font size from the default paragraph style or the document defaults, in half points. */
  bodySizeHalfPt?: number;
}

export function readDocxStyles(stylesXml: string | null): DocxStyles {
  const records = new Map<string, StyleRecord>();
  let defaultId: string | undefined;
  for (const match of (stylesXml ?? "").matchAll(/<w:style\b([^>]*)>([\s\S]*?)<\/w:style>/g)) {
    const attrs = match[1]!;
    const inner = match[2]!;
    const id = /w:styleId="([^"]*)"/.exec(attrs)?.[1];
    if (!id || !/w:type="paragraph"/.test(attrs)) continue;
    if (/w:default="(?:1|true|on)"/.test(attrs)) defaultId = id;
    const name = unescapeXml(/<w:name w:val="([^"]*)"/.exec(inner)?.[1] ?? id);
    // Outline level first (language-free structure), then the canonical
    // built-in name / id Word writes in English in every UI language.
    const outline = /<w:outlineLvl w:val="(\d)"/.exec(inner)?.[1];
    const level =
      (outline !== undefined && Number(outline) <= 8 ? Number(outline) + 1 : 0) ||
      Number(/^heading\s*([1-9])$/i.exec(name)?.[1] ?? 0) ||
      headingIdLevel(id);
    const size = /<w:sz w:val="(\d+)"/.exec(inner)?.[1];
    const basedOn = /<w:basedOn w:val="([^"]*)"/.exec(inner)?.[1];
    const pageBreakBefore = onOff(inner, "pageBreakBefore");
    const keepNext = onOff(inner, "keepNext");
    const numbered = numbering(inner);
    records.set(id, {
      name,
      title: /^title$/i.test(name),
      ...(basedOn ? { basedOn } : {}),
      ...(level ? { headingLevel: level } : {}),
      ...(pageBreakBefore !== undefined ? { pageBreakBefore } : {}),
      ...(keepNext !== undefined ? { keepNext } : {}),
      ...(numbered !== undefined ? { numbered } : {}),
      ...(size ? { sizeHalfPt: Number(size) } : {})
    });
  }
  const inherited = <K extends "pageBreakBefore" | "keepNext" | "numbered" | "sizeHalfPt">(
    id: string | undefined,
    key: K
  ): StyleRecord[K] | undefined => {
    for (let depth = 0, at = id; at && depth < 12; depth += 1) {
      const record = records.get(at);
      if (!record) break;
      if (record[key] !== undefined) return record[key];
      at = record.basedOn;
    }
    return undefined;
  };
  const docDefaultSize = /<w:rPrDefault>[\s\S]*?<w:sz w:val="(\d+)"/.exec(stylesXml ?? "")?.[1];
  const bodySize =
    inherited(defaultId, "sizeHalfPt") ?? (docDefaultSize ? Number(docDefaultSize) : undefined);
  return {
    facts(styleId) {
      const id = styleId ?? defaultId;
      const record = id ? records.get(id) : undefined;
      // A style id without a styles.xml entry still names the built-in style.
      const level = record ? record.headingLevel : headingIdLevel(id);
      return {
        name: record?.name ?? id ?? "",
        ...(level ? { headingLevel: level } : {}),
        title: record ? record.title : id === "Title",
        pageBreakBefore: inherited(id, "pageBreakBefore") ?? false,
        keepNext: inherited(id, "keepNext") ?? false,
        numbered: inherited(id, "numbered") ?? false
      };
    },
    ...(bodySize ? { bodySizeHalfPt: bodySize } : {})
  };
}

export interface DocxParagraph {
  start: number;
  end: number;
  xml: string;
  /** Open tag + `w:pPr`. */
  head: string;
  style: DocxStyleFacts;
  /** Built-in heading style level. */
  styleLevel?: number;
  /** The paragraph's own outline level (`w:outlineLvl` 0–8 → 1–9). */
  outlineLevel?: number;
  /** Direct numbering, else the style's. */
  numbered: boolean;
  pageBreakBefore: boolean;
  keepNext: boolean;
}

export function describeParagraph(xml: string, span: XmlSpan, styles: DocxStyles): DocxParagraph {
  const paragraph = xml.slice(span.start, span.end);
  const head = paragraphHead(paragraph);
  const style = styles.facts(/<w:pStyle w:val="([^"]*)"/.exec(head)?.[1]);
  const outline = /<w:outlineLvl w:val="(\d)"/.exec(head)?.[1];
  return {
    start: span.start,
    end: span.end,
    xml: paragraph,
    head,
    style,
    ...(style.headingLevel ? { styleLevel: style.headingLevel } : {}),
    ...(outline !== undefined && Number(outline) < 9 ? { outlineLevel: Number(outline) + 1 } : {}),
    numbered: numbering(head) ?? style.numbered,
    pageBreakBefore: onOff(head, "pageBreakBefore") ?? style.pageBreakBefore,
    keepNext: onOff(head, "keepNext") ?? style.keepNext
  };
}

/** Heading level for layout and change detection: the heading style, else the outline level. */
export function headingLevel(paragraph: DocxParagraph): number | undefined {
  return paragraph.styleLevel ?? paragraph.outlineLevel;
}

export interface DocxBody {
  xml: string;
  /** Top-level paragraphs and tables of `w:body`, in order. */
  blocks: XmlSpan[];
  styles: DocxStyles;
}

export function scanDocxBody(xml: string, stylesXml: string | null): DocxBody {
  const from = xml.indexOf("<w:body");
  const to = xml.lastIndexOf("</w:body>");
  const blocks = from < 0 || to < from ? [] : topLevelElements(xml, ["p", "tbl"], from, to);
  return { xml, blocks, styles: readDocxStyles(stylesXml) };
}

/** Heading texts in document order (the snapshot an edit compares before and after). */
export function bodyHeadingTexts(body: DocxBody): string[] {
  return body.blocks
    .filter((block) => block.name === "p")
    .map((block) => describeParagraph(body.xml, block, body.styles))
    .filter((paragraph) => headingLevel(paragraph) !== undefined)
    .map((paragraph) => visibleText(paragraph.xml));
}
