/**
 * Keeps a Word TOC honest across surgical edits. Mokun writes the TOC with its
 * entries filled in and never asks Word to update fields (that raises a prompt
 * on every open — `docx-toc-plan.ts`). An edit that adds, removes or renames a
 * heading makes those cached entries stale, so the field's result is rebuilt
 * in place: the field code (instruction, switches) stays byte-for-byte, the
 * entry paragraphs come from the renderer create_document uses
 * (`docx-toc-field.ts`), entries link to the headings' bookmarks (a heading
 * without one gets a `_Toc…` bookmark) and page numbers come from the same
 * layout estimate, read from the edited XML (`docx-layout-units.ts`). Nothing
 * is marked dirty; a dirty flag an earlier edit left on the field is cleared.
 *
 * A TOC whose field this module cannot rewrite safely (a foreign structure,
 * switches it does not reproduce, numbered headings) is left exactly as it is
 * and the edit note says so.
 */

import { renderDocxTocParagraphs } from "../docx-toc-field.js";
import { estimateHeadingPages, type DocxTocEntry } from "../docx-toc-plan.js";
import {
  bodyHeadingTexts,
  paragraphHead,
  scanDocxBody,
  type DocxBody,
  type XmlSpan
} from "./docx-body-scan.js";
import { docxXmlLayout, type DocxHeadingParagraph } from "./docx-layout-units.js";
import { unescapeXml, type OoxmlPackage } from "./ooxml-package.js";

const DOCUMENT = "word/document.xml";
const FIELD_TOKEN_RE =
  /<w:fldChar\b[^>]*w:fldCharType="(begin|separate|end)"[^>]*>|<w:instrText\b[^>]*>([\s\S]*?)<\/w:instrText>/g;
const DIRTY_RE = /\sw:dirty="(?:true|1|on)"/;
/** Content that must not be dropped with an old TOC result, or carried with the kept field code. */
const VISIBLE_RE =
  /<w:(?:t|delText|tab|br|cr|sym|drawing|pict|object|hyperlink|fldSimple|footnoteReference|endnoteReference)\b/;
const ANNOTATION_RE =
  /<w:(?:commentRangeStart|commentRangeEnd|commentReference|footnoteReference|endnoteReference)\b/;
/** The field code and field end exactly as the shared renderer writes them. */
const RENDERED_HEAD_RE =
  /<w:r><w:fldChar w:fldCharType="begin"[^>]*\/><w:instrText\b[^>]*>[\s\S]*?<\/w:instrText><w:fldChar w:fldCharType="separate"\/><\/w:r>/;
const RENDERED_TAIL = '<w:r><w:fldChar w:fldCharType="end"/></w:r>';

export function docxHeadingTexts(pkg: OoxmlPackage): string[] {
  return bodyHeadingTexts(scanDocxBody(pkg.text(DOCUMENT) ?? "", pkg.text("word/styles.xml")));
}

interface ComplexField {
  begin: { start: number; tag: string };
  separate?: number;
  end: number;
  instruction: string;
  /** Another field inside the field code. */
  nestedCode: boolean;
}

function complexFields(xml: string): ComplexField[] {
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

function tocSwitches(instruction: string): TocSwitches {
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

interface TocSite {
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

/** Where the result of a TOC field can be replaced without touching anything else, or why not. */
function tocSite(
  body: DocxBody,
  field: ComplexField,
  switches: TocSwitches
): TocSite | { reason: string } {
  const { xml, blocks } = body;
  if (field.separate === undefined || field.nestedCode)
    return { reason: "its field code has an unusual structure" };
  const blockAt = (at: number) => blocks.findIndex((block) => block.start <= at && at < block.end);
  const first = blockAt(field.begin.start);
  const last = blockAt(field.end);
  const span = blocks.slice(first, last + 1);
  if (
    first < 0 ||
    last < first ||
    blockAt(field.separate) !== first ||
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
  const firstBlock: XmlSpan = span[0]!;
  const lastBlock: XmlSpan = span.at(-1)!;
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

/** The rendered entry paragraphs with the site's own field code, end run and section break put back. */
function assemble(site: TocSite, rendered: string): string | null {
  const head = RENDERED_HEAD_RE.exec(rendered);
  const tail = rendered.lastIndexOf(RENDERED_TAIL);
  if (!head || tail < head.index + head[0].length) return null;
  let out =
    rendered.slice(0, head.index) +
    site.lead +
    site.code +
    rendered.slice(head.index + head[0].length, tail) +
    site.close +
    site.trail +
    rendered.slice(tail + RENDERED_TAIL.length);
  if (site.sectPr) {
    const lastParagraph = Math.max(out.lastIndexOf("<w:p>"), out.lastIndexOf("<w:p "));
    const propsEnd = out.indexOf("</w:pPr>", lastParagraph);
    out =
      propsEnd >= 0
        ? out.slice(0, propsEnd) + site.sectPr + out.slice(propsEnd)
        : out.slice(0, out.indexOf(">", lastParagraph) + 1) +
          `<w:pPr>${site.sectPr}</w:pPr>` +
          out.slice(out.indexOf(">", lastParagraph) + 1);
  }
  return out;
}

/** Bookmark names for headings: an existing one (the one the old TOC linked to first), else a new `_Toc…`. */
function bookmarkPlanner(xml: string, anchors: ReadonlySet<string>) {
  const names = new Set(
    [...xml.matchAll(/<w:bookmarkStart\b[^>]*w:name="([^"]*)"/g)].map((match) =>
      unescapeXml(match[1]!)
    )
  );
  let nextId =
    Math.max(0, ...[...xml.matchAll(/\bw:id="(\d+)"/g)].map((match) => Number(match[1]))) + 1;
  let nextToc =
    Math.max(0, ...[...names].map((name) => Number(/^_Toc(\d{1,12})$/.exec(name)?.[1] ?? 0))) + 1;
  const added = new Map<DocxHeadingParagraph, { name: string; id: number }>();
  return {
    added,
    nameFor(heading: DocxHeadingParagraph): string {
      const own = [...heading.xml.matchAll(/<w:bookmarkStart\b[^>]*w:name="([^"]*)"/g)]
        .map((match) => unescapeXml(match[1]!))
        .filter((name) => name !== "_GoBack");
      const existing =
        own.find((name) => anchors.has(name)) ??
        own.find((name) => name.startsWith("_Toc")) ??
        own[0] ??
        added.get(heading)?.name;
      if (existing) return existing;
      let name = `_Toc${String(nextToc++).padStart(4, "0")}`;
      while (names.has(name)) name = `_Toc${String(nextToc++).padStart(4, "0")}`;
      names.add(name);
      added.set(heading, { name, id: nextId++ });
      return name;
    }
  };
}

/** A heading paragraph with its text wrapped in a bookmark, as create_document writes it. */
function withBookmark(
  heading: DocxHeadingParagraph,
  bookmark: { name: string; id: number }
): string {
  const at = heading.head.length;
  const body = heading.xml.slice(at, heading.xml.length - "</w:p>".length);
  return `${heading.xml.slice(0, at)}<w:bookmarkStart w:name="${bookmark.name}" w:id="${bookmark.id}"/>${body}<w:bookmarkEnd w:id="${bookmark.id}"/></w:p>`;
}

function refreshNote(rebuilt: number[], untouched: string[]): string {
  const notes: string[] = [];
  if (rebuilt.length > 0) {
    const counts = rebuilt
      .map((count) => `${count} ${count === 1 ? "entry" : "entries"}`)
      .join(", ");
    notes.push(
      `${rebuilt.length > 1 ? "Tables" : "Table"} of contents updated (${counts}; page numbers estimated — Word's Update Field recomputes them exactly).`
    );
  }
  if (untouched.length > 0) {
    notes.push(
      `The table of contents was not updated because ${[...new Set(untouched)].join("; ")} — in Word, right-click it → Update Field (F9) to refresh it.`
    );
  }
  return notes.join(" ");
}

/**
 * Rebuilds every TOC field result after an edit that changed the headings (or
 * one that finds a TOC an earlier edit left dirty). Null when there is nothing
 * to refresh.
 */
export async function refreshTocAfterHeadingEdit(
  pkg: OoxmlPackage,
  headingsBefore: readonly string[]
): Promise<{ note: string } | null> {
  const xml = pkg.text(DOCUMENT);
  if (!xml?.includes("TOC")) return null;
  const body = scanDocxBody(xml, pkg.text("word/styles.xml"));
  const after = bodyHeadingTexts(body);
  const changed =
    after.length !== headingsBefore.length ||
    after.some((text, index) => text !== headingsBefore[index]);
  const tocFields = complexFields(xml)
    .filter((field) => /^\s*TOC\b/i.test(field.instruction))
    .map((field) => ({ field, switches: tocSwitches(field.instruction) }))
    .filter(({ switches }) => !switches.captions);
  const simpleToc = /<w:fldSimple\b[^>]*w:instr="\s*TOC\b/i.test(xml);
  if (!changed && !tocFields.some(({ field }) => DIRTY_RE.test(field.begin.tag))) return null;
  if (tocFields.length === 0 && !simpleToc) return null;

  // Not marked dirty on failure: a dirty field makes Word ask about "fields that may refer to other files"
  // on every open, and a TOC the author built differently is theirs to update — the note says how.
  const untouched: string[] =
    simpleToc && changed ? ["it is stored as a simple field this edit does not rewrite"] : [];
  const sites: TocSite[] = [];
  for (const { field, switches } of tocFields) {
    const site = switches.unsupported.length
      ? { reason: `it uses ${switches.unsupported.join(" ")}, which this edit does not reproduce` }
      : tocSite(body, field, switches);
    if ("reason" in site) untouched.push(site.reason);
    else sites.push(site);
  }

  const layout = docxXmlLayout(
    body,
    pkg.text("word/footnotes.xml"),
    sites.map((site) => site.region)
  );
  const pages = estimateHeadingPages(layout.units, layout.fontSizePt);
  const bookmarks = bookmarkPlanner(xml, new Set(sites.flatMap((site) => [...site.anchors])));
  const edits: Array<{ start: number; end: number; xml: string }> = [];
  const rebuilt: number[] = [];
  for (const site of sites) {
    const listed = layout.headings
      .map((heading, index) => ({
        heading,
        page: pages[index] ?? 1,
        level: heading.styleLevel ?? (site.switches.outline ? heading.outlineLevel : undefined)
      }))
      .filter(
        ({ heading, level }) =>
          heading.text.trim() &&
          level !== undefined &&
          level >= site.switches.from &&
          level <= site.switches.to
      );
    if (listed.some(({ heading }) => heading.numbered)) {
      untouched.push("its headings are numbered by Word, and only Word computes those numbers");
      continue;
    }
    // Without `\h` the entries are plain text: no link, so no bookmark is added for them.
    const entries: DocxTocEntry[] = listed.map(({ heading, page, level }) => ({
      title: heading.text,
      level: level!,
      page,
      href: site.switches.hyperlink ? bookmarks.nameFor(heading) : ""
    }));
    const assembled = assemble(
      site,
      await renderDocxTocParagraphs(entries, { hyperlink: site.switches.hyperlink })
    );
    if (assembled === null) {
      untouched.push("the entries could not be rendered");
      continue;
    }
    edits.push({ ...site.region, xml: assembled });
    rebuilt.push(entries.length);
  }
  for (const [heading, bookmark] of bookmarks.added)
    edits.push({ start: heading.start, end: heading.end, xml: withBookmark(heading, bookmark) });
  const next = edits
    .sort((a, b) => b.start - a.start)
    .reduce((out, edit) => out.slice(0, edit.start) + edit.xml + out.slice(edit.end), xml);
  if (next !== xml) pkg.setText(DOCUMENT, next);
  return rebuilt.length || untouched.length ? { note: refreshNote(rebuilt, untouched) } : null;
}
