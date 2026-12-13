import { resolvePartPath } from "../tools/document/zip-read.js";
import { unescapeXml, type OoxmlPackage } from "../tools/office-edit/ooxml-package.js";
import { rels } from "../tools/office-edit/pptx-template-master.js";

/**
 * The structure of a PowerPoint template, read from its package: the slide
 * size, the masters in `presentation.xml` order, each master's layouts in
 * `sldLayoutIdLst` order, and every layout's placeholders with the geometry
 * they end up with (a layout placeholder without its own position inherits the
 * master's placeholder of the same kind). Read from OOXML structure only — no
 * layout is recognised by its name. `design-system-office.ts` writes it as
 * `office-template.json`.
 */

const PRESENTATION = "ppt/presentation.xml";
const DEFAULT_SLIDE_EMU = { widthEmu: 12_192_000, heightEmu: 6_858_000 };

export interface TemplatePlaceholder {
  /** The `ph` type; ECMA-376 makes an absent type `obj`. */
  type: string;
  idx: number;
  name: string;
  /** Percent of the slide, one decimal; absent when neither layout nor master position it. */
  x?: number;
  y?: number;
  w?: number;
  h?: number;
}

export interface TemplateLayout {
  /** The layout's `cSld` name exactly as in the file. */
  name: string;
  /** 1-based position of its master. */
  master: number;
  part: string;
  placeholders: TemplatePlaceholder[];
}

export interface TemplateMaster {
  part: string;
  themePart: string | null;
  /** `bg1` / `tx1` / `bg2` / `tx2` → the theme color slot the master maps them to. */
  colorMap: Record<string, string>;
  layouts: string[];
}

export interface TemplateStructure {
  slideSize: { widthEmu: number; heightEmu: number };
  masters: TemplateMaster[];
  layouts: TemplateLayout[];
}

const attr = (tag: string, name: string): string | undefined =>
  new RegExp(`\\b${name}="([^"]*)"`).exec(tag)?.[1];

/** Placeholder types a master positions through its title / body placeholder. */
const MASTER_KIND: Readonly<Record<string, string>> = {
  ctrTitle: "title",
  subTitle: "body",
  obj: "body",
  chart: "body",
  tbl: "body",
  clipArt: "body",
  dgm: "body",
  media: "body",
  pic: "body"
};
export const masterKind = (type: string): string => MASTER_KIND[type] ?? type;

interface RawPlaceholder {
  type: string;
  idx: number;
  name: string;
  box: { x: number; y: number; cx: number; cy: number } | null;
}

function boxOf(block: string): RawPlaceholder["box"] {
  const xfrm = /<(?:a|p):xfrm(?:\s[^>/]*)?>([\s\S]*?)<\/(?:a|p):xfrm>/.exec(block)?.[1];
  const off = /<a:off\b[^>]*>/.exec(xfrm ?? "")?.[0];
  const ext = /<a:ext\b[^>]*>/.exec(xfrm ?? "")?.[0];
  if (!off || !ext) return null;
  const numbers = [attr(off, "x"), attr(off, "y"), attr(ext, "cx"), attr(ext, "cy")].map(Number);
  if (numbers.some((value) => !Number.isFinite(value))) return null;
  return { x: numbers[0]!, y: numbers[1]!, cx: numbers[2]!, cy: numbers[3]! };
}

/** Placeholder shapes (`sp`, `pic`, `graphicFrame` carrying a `ph`) of a master or layout part. */
function placeholdersOf(xml: string): RawPlaceholder[] {
  const found: RawPlaceholder[] = [];
  for (const [block] of xml.matchAll(/<p:(sp|pic|graphicFrame)\b[\s\S]*?<\/p:\1>/g)) {
    const ph = /<p:ph\b([^>]*)>/.exec(block)?.[1];
    if (ph === undefined) continue;
    const idx = Number(attr(ph, "idx") ?? 0);
    found.push({
      type: attr(ph, "type") ?? "obj",
      idx: Number.isFinite(idx) ? idx : 0,
      name: unescapeXml(attr(/<p:cNvPr\b[^>]*>/.exec(block)?.[0] ?? "", "name") ?? ""),
      box: boxOf(block)
    });
  }
  return found;
}

/** The master placeholder a layout placeholder inherits from: same type and index, else same kind. */
function inheritedFrom(
  placeholder: RawPlaceholder,
  master: readonly RawPlaceholder[]
): RawPlaceholder | undefined {
  const kind = masterKind(placeholder.type);
  const sameKind = master.filter((entry) => masterKind(entry.type) === kind);
  return (
    sameKind.find((entry) => entry.type === placeholder.type && entry.idx === placeholder.idx) ??
    sameKind[0]
  );
}

const percent = (value: number, total: number): number => Math.round((value / total) * 1000) / 10;

function resolvePlaceholders(
  layoutXml: string,
  masterPlaceholders: readonly RawPlaceholder[],
  size: TemplateStructure["slideSize"]
): TemplatePlaceholder[] {
  return placeholdersOf(layoutXml).map((placeholder) => {
    const box = placeholder.box ?? inheritedFrom(placeholder, masterPlaceholders)?.box ?? null;
    return {
      type: placeholder.type,
      idx: placeholder.idx,
      name: placeholder.name,
      ...(box
        ? {
            x: percent(box.x, size.widthEmu),
            y: percent(box.y, size.heightEmu),
            w: percent(box.cx, size.widthEmu),
            h: percent(box.cy, size.heightEmu)
          }
        : {})
    };
  });
}

function slideSizeOf(presentation: string): TemplateStructure["slideSize"] {
  const tag = /<p:sldSz\b[^>]*>/.exec(presentation)?.[0] ?? "";
  const widthEmu = Number(attr(tag, "cx"));
  const heightEmu = Number(attr(tag, "cy"));
  return widthEmu > 0 && heightEmu > 0 ? { widthEmu, heightEmu } : DEFAULT_SLIDE_EMU;
}

/** Parts a list of `r:id`s names among a part's relationships of one kind, in list order. */
function partsInOrder(pkg: OoxmlPackage, from: string, ids: string[], kind: string): string[] {
  const relationships = rels(pkg, from).filter((rel) => rel.type.endsWith(`/${kind}`));
  return ids.flatMap((id) => {
    const rel = relationships.find((entry) => entry.id === id);
    const part = rel ? resolvePartPath(from, rel.target) : null;
    return part && pkg.has(part) ? [part] : [];
  });
}

const listedIds = (xml: string, tag: string): string[] =>
  [...xml.matchAll(new RegExp(`<p:${tag}\\b[^>]*\\br:id="([^"]+)"`, "g"))].map((m) => m[1]!);

function colorMapOf(masterXml: string): Record<string, string> {
  const tag = /<p:clrMap\b[^>]*>/.exec(masterXml)?.[0] ?? "";
  return Object.fromEntries(
    ["bg1", "tx1", "bg2", "tx2"].flatMap((key) => {
      const slot = attr(tag, key);
      return slot ? [[key, slot]] : [];
    })
  );
}

const partStem = (part: string): string => (part.split("/").pop() ?? part).replace(/\.[^.]+$/, "");

/** Masters, layouts and placeholders of a presentation / template package. */
export function readTemplateStructure(pkg: OoxmlPackage): TemplateStructure {
  const presentation = pkg.text(PRESENTATION) ?? "";
  const slideSize = slideSizeOf(presentation);
  const masterParts = partsInOrder(
    pkg,
    PRESENTATION,
    listedIds(presentation, "sldMasterId"),
    "slideMaster"
  );
  const masters: TemplateMaster[] = [];
  const layouts: TemplateLayout[] = [];
  for (const [index, part] of masterParts.entries()) {
    const xml = pkg.text(part) ?? "";
    const theme = rels(pkg, part).find((rel) => rel.type.endsWith("/theme"));
    const layoutParts = partsInOrder(pkg, part, listedIds(xml, "sldLayoutId"), "slideLayout");
    const themePart = theme ? resolvePartPath(part, theme.target) : null;
    masters.push({
      part,
      themePart: themePart && pkg.has(themePart) ? themePart : null,
      colorMap: colorMapOf(xml),
      layouts: layoutParts
    });
    const masterPlaceholders = placeholdersOf(xml);
    for (const layoutPart of layoutParts) {
      const layoutXml = pkg.text(layoutPart) ?? "";
      const name = /<p:cSld\b[^>]*\bname="([^"]*)"/.exec(layoutXml)?.[1];
      layouts.push({
        name: name ? unescapeXml(name) : partStem(layoutPart),
        master: index + 1,
        part: layoutPart,
        placeholders: resolvePlaceholders(layoutXml, masterPlaceholders, slideSize)
      });
    }
  }
  return { slideSize, masters, layouts };
}
