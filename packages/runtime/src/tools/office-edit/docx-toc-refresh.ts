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
import { bodyHeadingTexts, scanDocxBody } from "./docx-body-scan.js";
import { docxXmlLayout, type DocxHeadingParagraph } from "./docx-layout-units.js";
import { complexFields, DIRTY_RE, tocSite, tocSwitches, type TocSite } from "./docx-toc-site.js";
import { unescapeXml, type OoxmlPackage } from "./ooxml-package.js";

const DOCUMENT = "word/document.xml";
/** The field code and field end exactly as the shared renderer writes them. */
const RENDERED_HEAD_RE =
  /<w:r><w:fldChar w:fldCharType="begin"[^>]*\/><w:instrText\b[^>]*>[\s\S]*?<\/w:instrText><w:fldChar w:fldCharType="separate"\/><\/w:r>/;
const RENDERED_TAIL = '<w:r><w:fldChar w:fldCharType="end"/></w:r>';

export function docxHeadingTexts(pkg: OoxmlPackage): string[] {
  return bodyHeadingTexts(scanDocxBody(pkg.text(DOCUMENT) ?? "", pkg.text("word/styles.xml")));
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

/** The new result of one TOC site from the edited layout, or why it stays. */
async function rebuildSite(
  site: TocSite,
  layout: ReturnType<typeof docxXmlLayout>,
  pages: ReturnType<typeof estimateHeadingPages>,
  bookmarks: ReturnType<typeof bookmarkPlanner>
): Promise<{ xml: string; entries: number } | { reason: string }> {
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
    return { reason: "its headings are numbered by Word, and only Word computes those numbers" };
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
    return { reason: "the entries could not be rendered" };
  }
  return { xml: assembled, entries: entries.length };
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
    const rebuiltSite = await rebuildSite(site, layout, pages, bookmarks);
    if ("reason" in rebuiltSite) {
      untouched.push(rebuiltSite.reason);
      continue;
    }
    edits.push({ ...site.region, xml: rebuiltSite.xml });
    rebuilt.push(rebuiltSite.entries);
  }
  for (const [heading, bookmark] of bookmarks.added)
    edits.push({ start: heading.start, end: heading.end, xml: withBookmark(heading, bookmark) });
  const next = edits
    .sort((a, b) => b.start - a.start)
    .reduce((out, edit) => out.slice(0, edit.start) + edit.xml + out.slice(edit.end), xml);
  if (next !== xml) pkg.setText(DOCUMENT, next);
  return rebuilt.length || untouched.length ? { note: refreshNote(rebuilt, untouched) } : null;
}
