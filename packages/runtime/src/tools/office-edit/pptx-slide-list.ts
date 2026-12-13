/**
 * The one owner of which slides a presentation lists, and of everything else
 * that names or describes them: the section list and custom shows (they name
 * slide ids), and, when slides leave, the history and authorship parts
 * (tracked changes, revision info, comment authors), the first slide's
 * thumbnail, the slide-naming show and view settings and the document
 * properties that count and title the old slides. Parts are told apart by
 * relationship type, never by part name.
 */

import { decodeXmlEntities, parseXml, slideListEntries } from "../document/xml-lite.js";
import { OoxmlPackage } from "./ooxml-package.js";
import {
  contentTypeOf,
  dropRelationships,
  dropUnreachableParts,
  rels,
  targetOf
} from "./pptx-package-graph.js";

const PRESENTATION = "ppt/presentation.xml";
const OFFICE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const CORE_PROPERTIES =
  "http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties";
const THUMBNAIL = "http://schemas.openxmlformats.org/package/2006/relationships/metadata/thumbnail";
const EXTENDED_PROPERTIES = `${OFFICE}/extended-properties`;
export const REL_SLIDE = `${OFFICE}/slide`;

/** Last segment of the relationship types that record who changed a deck and when (the namespaces carry a version). */
const HISTORY_KINDS = new Set(["changesInfo", "revisionInfo", "commentAuthors", "authors"]);
const SETTINGS_KINDS = new Set(["presProps", "viewProps"]);
/** A show or view setting that selects slides by position, range or custom show. */
const NAMES_SLIDES = /<p:(?:sldRg|custShow|sldLst)\b/;

const kindOf = (type: string): string => type.slice(type.lastIndexOf("/") + 1);

const SECTION_EXT_RE =
  /<((?:\w+:)?)ext\b[^>]*>\s*<(?:\w+:)?sectionLst\b[\s\S]*?<\/(?:\w+:)?sectionLst>\s*<\/\1ext>/g;
const CUSTOM_SHOWS_RE = /<((?:\w+:)?)custShowLst\b[\s\S]*?<\/\1custShowLst>/g;
const EMPTY_EXT_LIST_RE = /<((?:\w+:)?)extLst>\s*<\/\1extLst>|<(?:\w+:)?extLst\s*\/>/g;
/** One `sldId` element as raw text, self-closing or as an open/close pair, any prefix (the section list's included). */
export const SLIDE_ID_RE =
  /<(?:\w+:)?sldId\b[^>]*?\/>|<(?:\w+:)?sldId\b[^>]*>\s*<\/(?:\w+:)?sldId>/g;

/** The relationship id a raw `sldId` tag names. */
export const slideTagRId = (tag: string): string =>
  decodeXmlEntities(/\b\w+:id="([^"]*)"/.exec(tag)?.[1] ?? "");

/** The raw `<p:sldId …>` element of the slide list that names `rId`. */
export function findSlideIdTag(presentationXml: string, rId: string): string | undefined {
  return presentationXml
    .match(SLIDE_ID_RE)
    ?.find((tag) => tag.startsWith("<p:") && slideTagRId(tag) === rId);
}

/** A presentation's XML without the lists that name slide ids: sections and custom shows. */
export function stripSlideNaming(presentationXml: string): string {
  return presentationXml
    .replace(SECTION_EXT_RE, "")
    .replace(CUSTOM_SHOWS_RE, "")
    .replace(EMPTY_EXT_LIST_RE, "");
}

/** The slide list exists and has separate open and close tags: slides are registered by writing before the close. */
function ensureSlideList(xml: string): string {
  const open = xml.replace(/<p:sldIdLst\s*\/>/, "<p:sldIdLst></p:sldIdLst>");
  if (open.includes("</p:sldIdLst>")) return open;
  // A .potx often has no slide list at all; schema order: sldMasterIdLst, notesMasterIdLst, handoutMasterIdLst, sldIdLst.
  return open.replace(
    /(<\/p:handoutMasterIdLst>|<\/p:notesMasterIdLst>|<\/p:sldMasterIdLst>)(?![\s\S]*<\/p:(?:handoutMasterIdLst|notesMasterIdLst)>)/,
    "$1<p:sldIdLst></p:sldIdLst>"
  );
}

/**
 * Keep only the slides `keep` accepts (by part name) in the presentation. The
 * slide list loses the others together with what names slide ids, the history
 * and authorship of the deck, its thumbnail and its document properties;
 * parts nothing reaches any more go with them.
 */
export function keepSlides(pkg: OoxmlPackage, keep: (slidePart: string) => boolean): void {
  const dropped = new Set(
    rels(pkg, PRESENTATION)
      .filter(
        (rel) => rel.type === REL_SLIDE && !rel.external && !keep(targetOf(PRESENTATION, rel))
      )
      .map((rel) => rel.id)
  );
  const namesSlides = (part: string): boolean => NAMES_SLIDES.test(pkg.text(part) ?? "");
  dropRelationships(
    pkg,
    PRESENTATION,
    (rel) =>
      dropped.has(rel.id) ||
      HISTORY_KINDS.has(kindOf(rel.type)) ||
      (SETTINGS_KINDS.has(kindOf(rel.type)) && namesSlides(targetOf(PRESENTATION, rel)))
  );
  dropRelationships(pkg, "", (rel) =>
    [CORE_PROPERTIES, EXTENDED_PROPERTIES, THUMBNAIL].includes(rel.type)
  );
  const xml = (pkg.text(PRESENTATION) ?? "").replace(SLIDE_ID_RE, (entry) =>
    dropped.has(slideTagRId(entry)) ? "" : entry
  );
  pkg.setText(PRESENTATION, ensureSlideList(stripSlideNaming(xml)));
  dropUnreachableParts(pkg);
}

/** The deck's own document properties (title, authors, slide count and titles) replace the template's. */
export function carryDocumentProperties(source: OoxmlPackage, result: OoxmlPackage): void {
  for (const rel of rels(source, "").filter((r) =>
    [CORE_PROPERTIES, EXTENDED_PROPERTIES].includes(r.type)
  )) {
    const part = targetOf("", rel);
    const bytes = source.bytes(part);
    if (rel.external || !bytes) continue;
    dropRelationships(result, "", (existing) => existing.type === rel.type);
    result.setBytes(part, bytes);
    result.addRelationship("", rel.type, rel.target);
    const type = contentTypeOf(source, part);
    if (type) result.ensureOverride(part, type);
  }
}

/** The ids of the presentation's slides in list order (not the section list's references to them). */
const slideIds = (pkg: OoxmlPackage): string[] =>
  slideListEntries(parseXml(pkg.text(PRESENTATION) ?? "")).map((entry) => entry.id);

/**
 * The section list of `source` written into `result`, whose slides are the
 * same slides in the same order under their own ids. `result` has no section
 * list of its own (`keepSlides` removed the template's).
 */
export function carrySections(source: OoxmlPackage, result: OoxmlPackage): void {
  const from = source.text(PRESENTATION) ?? "";
  const sections = from.match(new RegExp(SECTION_EXT_RE.source))?.[0];
  if (!sections) return;
  const to = slideIds(result);
  const ids = new Map(slideIds(source).map((id, index) => [id, to[index]]));
  const moved = sections.replace(
    /(<(?:\w+:)?sldId\b[^>]*\bid=")(\d+)"/g,
    (_m, head: string, id: string) => `${head}${ids.get(id) ?? id}"`
  );
  const into = result.text(PRESENTATION) ?? "";
  result.setText(
    PRESENTATION,
    /<\/p:extLst>\s*<\/p:presentation>\s*$/.test(into)
      ? into.replace(/<\/p:extLst>(\s*<\/p:presentation>\s*)$/, `${moved}</p:extLst>$1`)
      : into.replace("</p:presentation>", `<p:extLst>${moved}</p:extLst></p:presentation>`)
  );
}
