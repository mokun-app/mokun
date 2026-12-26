/**
 * The TOC fields of a Word body: their switches, and the region of a field
 * result that can be replaced without touching anything else.
 */

import { paragraphHead, type DocxBody, type XmlSpan } from "./docx-body-scan.js";
import { unescapeXml } from "./ooxml-package.js";

const FIELD_TOKEN_RE =
  /<w:fldChar\b[^>]*w:fldCharType="(begin|separate|end)"[^>]*>|<w:instrText\b[^>]*>([\s\S]*?)<\/w:instrText>/g;
export const DIRTY_RE = /\sw:dirty="(?:true|1|on)"/;
/** Content that must not be dropped with an old TOC result, or carried with the kept field code. */
const VISIBLE_RE =
  /<w:(?:t|delText|tab|br|cr|sym|drawing|pict|object|hyperlink|fldSimple|footnoteReference|endnoteReference)\b/;
const ANNOTATION_RE =
  /<w:(?:commentRangeStart|commentRangeEnd|commentReference|footnoteReference|endnoteReference)\b/;
interface ComplexField {
  begin: { start: number; tag: string };
  separate?: number;
  end: number;
  instruction: string;
  /** Another field inside the field code. */
  nestedCode: boolean;
}

export function complexFields(xml: string): ComplexField[] {
  const open: Array<Omit<ComplexField, "end">> = [];
  const fields: ComplexField[] = [];
  for (const match of xml.matchAll(FIELD_TOKEN_RE)) {
    const top = open.at(-1);
    if (match[1] === "begin") {
      if (top && top.separate === undefined) top.nestedCode = true;
      open.push({
        begin: { start: match.index, tag: match[0] },
        instruction: "",
        nestedCode: false
      });
    } else if (match[1] === "separate") {
      if (top && top.separate === undefined) top.separate = match.index;
    } else if (match[1] === "end") {
      const field = open.pop();
      if (field) fields.push({ ...field, end: match.index });
    } else if (top && top.separate === undefined) {
      top.instruction += unescapeXml(match[2] ?? "");
    }
  }
  return fields;
}

interface TocSwitches {
  from: number;
  to: number;
  hyperlink: boolean;
  outline: boolean;
  /** `\c` / `\a`: a table of figures, not built from headings. */
  captions: boolean;
  unsupported: string[];
}

export function tocSwitches(instruction: string): TocSwitches {
  const switches: TocSwitches = {
    from: 1,
    to: 3,
    hyperlink: false,
    outline: false,
    captions: false,
    unsupported: []
  };
  for (const [whole, name, arg] of instruction.matchAll(/\\([A-Za-z])(?:\s+"([^"]*)")?/g)) {
    const key = name!.toLowerCase();
    if (key === "o") {
      const range = /^\s*([1-9])\s*(?:-\s*([1-9]))?\s*$/.exec(arg ?? "");
      if (range) [switches.from, switches.to] = [Number(range[1]), Number(range[2] ?? range[1])];
      else if (arg === undefined) [switches.from, switches.to] = [1, 9];
      else switches.unsupported.push(whole);
    } else if (key === "h") switches.hyperlink = true;
    else if (key === "u") switches.outline = true;
    else if (key === "c" || key === "a") switches.captions = true;
    else if (!"zwx".includes(key)) switches.unsupported.push(whole);
  }
  return switches;
}

export interface TocSite {
  /** First to last paragraph of the field result (incl. the paragraphs holding the field code and end). */
  region: { start: number; end: number };
  /** Kept verbatim: what precedes the field code in its paragraph, the code runs (dirty cleared), the end run, what follows it. */
  lead: string;
  code: string;
  close: string;
  trail: string;
  /** A section break the last paragraph carried. */
  sectPr: string;
  switches: TocSwitches;
  /** Bookmarks the old entries linked to. */
  anchors: Set<string>;
}

function runStartBefore(xml: string, at: number, floor: number): number {
  let start = -1;
  for (const match of xml.slice(floor, at).matchAll(/<w:r[\s>]/g)) start = floor + match.index;
  return start;
}

function bookmarkIds(xml: string, kind: "Start" | "End"): string[] {
  return [...xml.matchAll(new RegExp(`<w:bookmark${kind}\\b[^>]*w:id="(\\d+)"`, "g"))]
    .map((match) => match[1]!)
    .sort();
}

/** The first and last paragraph of a field that is a plain run of paragraphs, or why it is not one. */
function fieldParagraphs(
  body: DocxBody,
  field: ComplexField,
  separate: number
): { firstBlock: XmlSpan; lastBlock: XmlSpan } | { reason: string } {
  const { xml, blocks } = body;
  const blockAt = (at: number) => blocks.findIndex((block) => block.start <= at && at < block.end);
  const first = blockAt(field.begin.start);
  const last = blockAt(field.end);
  const span = blocks.slice(first, last + 1);
  if (
    first < 0 ||
    last < first ||
    blockAt(separate) !== first ||
    span.some((block) => block.name !== "p")
  ) {
    return { reason: "it is not a plain run of paragraphs" };
  }
  if (
    span.some(
      (block, index) => index > 0 && xml.slice(span[index - 1]!.end, block.start).trim() !== ""
    )
  ) {
    return { reason: "it spans content controls or other markup" };
  }
  return { firstBlock: span[0]!, lastBlock: span.at(-1)! };
}

/** Where the result of a TOC field can be replaced without touching anything else, or why not. */
export function tocSite(
  body: DocxBody,
  field: ComplexField,
  switches: TocSwitches
): TocSite | { reason: string } {
  const { xml } = body;
  if (field.separate === undefined || field.nestedCode)
    return { reason: "its field code has an unusual structure" };
  const paragraphs = fieldParagraphs(body, field, field.separate);
  if ("reason" in paragraphs) return paragraphs;
  const { firstBlock, lastBlock } = paragraphs;
  const codeStart = runStartBefore(xml, field.begin.start, firstBlock.start);
  const codeEnd = xml.indexOf("</w:r>", field.separate) + "</w:r>".length;
  const closeStart = runStartBefore(xml, field.end, lastBlock.start);
  const closeEnd = xml.indexOf("</w:r>", field.end) + "</w:r>".length;
  const leadStart =
    firstBlock.start + paragraphHead(xml.slice(firstBlock.start, firstBlock.end)).length;
  const trailEnd = lastBlock.end - "</w:p>".length;
  if (
    codeStart < leadStart ||
    codeEnd > firstBlock.end ||
    closeStart < 0 ||
    closeEnd > trailEnd ||
    codeEnd > closeStart
  ) {
    return { reason: "its field code shares runs with other content" };
  }
  const lead = xml.slice(leadStart, codeStart);
  const rawCode = xml.slice(codeStart, codeEnd);
  const close = xml.slice(closeStart, closeEnd);
  const trail = xml.slice(closeEnd, trailEnd);
  if (
    [lead, rawCode, close, trail].some((kept) => VISIBLE_RE.test(kept) || /<\/?w:p\b/.test(kept))
  ) {
    return { reason: "its field code shares paragraphs with text" };
  }
  const lastHead = paragraphHead(xml.slice(lastBlock.start, lastBlock.end));
  const sectPr = /<w:sectPr\b[\s\S]*?<\/w:sectPr>|<w:sectPr\b[^>]*\/>/.exec(lastHead)?.[0] ?? "";
  const dropped = (
    xml.slice(firstBlock.start, leadStart) +
    xml.slice(codeEnd, closeStart) +
    xml.slice(trailEnd, lastBlock.end)
  ).replace(sectPr, "");
  if (
    ANNOTATION_RE.test(dropped) ||
    /<w:sectPr\b/.test(dropped) ||
    bookmarkIds(dropped, "Start").join() !== bookmarkIds(dropped, "End").join()
  ) {
    return { reason: "its entries carry comments, notes, bookmarks or a section break" };
  }
  const begin = field.begin.start - codeStart;
  const cleanBegin = field.begin.tag.replace(DIRTY_RE, ' w:dirty="false"');
  return {
    region: { start: firstBlock.start, end: lastBlock.end },
    lead,
    code: rawCode.slice(0, begin) + cleanBegin + rawCode.slice(begin + field.begin.tag.length),
    close,
    trail,
    sectPr,
    switches,
    anchors: new Set(
      [...xml.slice(codeEnd, closeStart).matchAll(/w:anchor="([^"]+)"/g)].map((match) =>
        unescapeXml(match[1]!)
      )
    )
  };
}
