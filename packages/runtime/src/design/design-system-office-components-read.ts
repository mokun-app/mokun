import { parseXml, collectText, findAllDeep, findFirst } from "../tools/document/xml-lite.js";
import { resolvePartPath } from "../tools/document/zip-read.js";
import type { OoxmlPackage } from "../tools/office-edit/ooxml-package.js";
import { rels } from "../tools/office-edit/pptx-template-master.js";
import { truncate } from "../utils/text-utils.js";
import type { ComponentContents } from "./design-system-components.js";
import {
  EMPTY,
  at,
  attr,
  boolAttr,
  firstChild,
  localName,
  shapeChildren,
  type XmlElement
} from "./office-slide-html/xml.js";

/**
 * What the components of a sample deck are made from, read from the package's
 * structure: the shown slides in presentation order, the deck's sections (by
 * slide id), a slide's title (the text of its title placeholder — data, never
 * interpreted) and what the slide holds.
 */

const PRESENTATION = "ppt/presentation.xml";
/** `ph` types of a slide's title: the centered title of a title slide, and the title. */
const TITLE_TYPES: ReadonlySet<string> = new Set(["title", "ctrTitle"]);
const REL_SLIDE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide";

/**
 * Characters of a title kept: a longer text is a sentence in a title placeholder.
 * @provenance cap
 */
const MAX_TITLE_LENGTH = 120;

export interface DeckSlide {
  part: string;
  /** The `p:sldId` id: how the section list names the slide. */
  slideId: string;
  /** 1-based position in the presentation, hidden slides counted. */
  position: number;
}

const root = (pkg: OoxmlPackage, part: string, name: string): XmlElement =>
  at(parseXml(pkg.text(part) ?? ""), name) ?? EMPTY;

/** The slides the presentation lists and shows, in presentation order (`show="0"` slides left out). */
export function shownSlides(pkg: OoxmlPackage): DeckSlide[] {
  const presentation = root(pkg, PRESENTATION, "presentation");
  const relationships = rels(pkg, PRESENTATION).filter(
    (rel) => rel.type === REL_SLIDE && !rel.external
  );
  const list = findAllDeep(at(presentation, "sldIdLst") ?? EMPTY, "sldId");
  return list.flatMap((entry, index): DeckSlide[] => {
    const rel = relationships.find((candidate) => candidate.id === attr(entry, "r:id"));
    const part = rel ? resolvePartPath(PRESENTATION, rel.target) : undefined;
    const id = attr(entry, "id");
    if (!part || !id || !pkg.has(part)) return [];
    if (boolAttr(root(pkg, part, "sld"), "show") === false) return [];
    return [{ part, slideId: id, position: index + 1 }];
  });
}

/** Section name by slide id, from the presentation's section list (`p14:sectionLst`). */
export function sectionsBySlideId(pkg: OoxmlPackage): Map<string, string> {
  const bySlide = new Map<string, string>();
  const presentation = root(pkg, PRESENTATION, "presentation");
  for (const section of findAllDeep(presentation, "section")) {
    const name = (attr(section, "name") ?? "").replace(/\s+/g, " ").trim();
    if (!name) continue;
    for (const slide of findAllDeep(section, "sldId")) {
      const id = attr(slide, "id");
      if (id && !bySlide.has(id)) bySlide.set(id, name);
    }
  }
  return bySlide;
}

export const placeholderType = (shape: XmlElement): string | undefined => {
  const ph = findFirst(at(shape, "nvSpPr") ?? EMPTY, "ph");
  return ph ? (attr(ph, "type") ?? "") : undefined;
};

const paragraphsOf = (shape: XmlElement): string =>
  findAllDeep(at(shape, "txBody") ?? EMPTY, "p")
    .map((paragraph) => collectText(paragraph))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();

/** The text of the slide's title placeholder, or undefined when it has none or none with text. */
export function slideTitle(slide: XmlElement): string | undefined {
  const tree = at(slide, "cSld/spTree");
  if (!tree) return undefined;
  for (const shape of shapeChildren(tree)) {
    if (localName(shape.name) !== "sp") continue;
    const type = placeholderType(shape);
    if (type === undefined || !TITLE_TYPES.has(type)) continue;
    const text = paragraphsOf(shape);
    if (text) return truncate(text, MAX_TITLE_LENGTH, "…");
  }
  return undefined;
}

/** The slide's parsed root. */
export const slideRoot = (pkg: OoxmlPackage, part: string): XmlElement => root(pkg, part, "sld");

const mediaIn = (pic: XmlElement, slideRels: ReadonlyMap<string, string>): string[] =>
  [...findAllDeep(pic, "svgBlip"), ...findAllDeep(pic, "blip")].flatMap((blip) => {
    const media = slideRels.get(attr(blip, "r:embed") ?? "");
    return media ? [media] : [];
  });

interface Tally {
  contents: ComponentContents;
  iconNameOf: (media: string) => string | undefined;
  slideRels: ReadonlyMap<string, string>;
}

/** A shape its properties hide (`cNvPr hidden`): it is not on the slide. */
function isHidden(shape: XmlElement): boolean {
  const properties = shape.children.find(
    (node): node is XmlElement => typeof node !== "string" && localName(node.name).startsWith("nv")
  );
  return boolAttr(properties ? firstChild(properties, "cNvPr") : undefined, "hidden") === true;
}

function count(tree: XmlElement, tally: Tally): void {
  const { contents } = tally;
  for (const child of shapeChildren(tree)) {
    const kind = localName(child.name);
    if (isHidden(child)) continue;
    if (kind === "sp" || kind === "cxnSp") {
      if (collectText(child).trim()) contents.text += 1;
      else contents.shapes += 1;
    } else if (kind === "pic") {
      const icon = mediaIn(child, tally.slideRels)
        .map((media) => tally.iconNameOf(media))
        .find((name) => name !== undefined);
      if (icon === undefined) contents.pictures += 1;
      else if (!contents.icons.includes(icon)) contents.icons.push(icon);
    } else if (kind === "grpSp") {
      contents.groups += 1;
      count(child, tally);
    } else if (kind === "graphicFrame") {
      const data = at(child, "graphic/graphicData");
      if (data && firstChild(data, "tbl")) contents.tables += 1;
      else if (data && firstChild(data, "chart")) contents.charts += 1;
    }
  }
}

/** What a slide's own shape tree holds (its layout's and master's chrome are not counted). */
export function slideContents(
  pkg: OoxmlPackage,
  part: string,
  iconNameOf: (media: string) => string | undefined
): ComponentContents {
  const contents: ComponentContents = {
    text: 0,
    shapes: 0,
    pictures: 0,
    icons: [],
    tables: 0,
    charts: 0,
    groups: 0
  };
  const tree = at(slideRoot(pkg, part), "cSld/spTree");
  const slideRels = new Map(
    rels(pkg, part)
      .filter((rel) => !rel.external)
      .map((rel): [string, string] => [rel.id, resolvePartPath(part, rel.target)])
  );
  if (tree) count(tree, { contents, iconNameOf, slideRels });
  return contents;
}
