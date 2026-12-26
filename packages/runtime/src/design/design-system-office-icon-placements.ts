/**
 * Where a template's shown slides place small vector pictures, gathered into
 * one drawing per distinct file (`design-system-office-icons.ts` names and
 * writes them).
 */

import { resolvePartPath } from "../tools/document/zip-read.js";
import { unescapeXml, type OoxmlPackage } from "../tools/office-edit/ooxml-package.js";
import { rels } from "../tools/office-edit/pptx-template-master.js";
import { sha256 } from "../tools/artifact/design-content-key.js";
import type { TemplateStructure } from "./design-system-office-catalog.js";
import {
  inheritedXfrm,
  type InheritanceShapes,
  type PhInfo
} from "./office-slide-html/placeholders.js";
import { slideInheritance } from "./office-slide-html/slide.js";
import { slidePartsOf } from "./design-system-office-usage.js";
import { attrOf, GroupScales, numAttr, tail, walkTags } from "./design-system-office-xml.js";
import { ICON_MAX_SIDE_FRACTION } from "./design-system-icons.js";

/**
 * Distinct drawings kept; a template with more is a picture library.
 * @provenance cap
 */
const MAX_ICONS = 1_000;
/**
 * Slides read; icons repeat on far fewer.
 * @provenance cap
 */
const MAX_SLIDES = 500;
/** Where a name came from; the lower rank wins. */
export type NameRank = 0 | 1 | 2;
export const SHAPE_NAME: NameRank = 2;

interface Placement {
  bytes: Uint8Array;
  /** The media parts the picture embeds: the SVG, and its raster fallback. */
  media: string[];
  name: { text: string; rank: NameRank } | null;
  part: string;
}

interface OpenPicture {
  scaleX: number;
  scaleY: number;
  cx: number;
  cy: number;
  /** The placeholder the picture fills: its size is the layout's when it has none. */
  ph: PhInfo | null;
  hidden: boolean;
  blip: string | null;
  svgBlip: string | null;
  names: Array<string | undefined>;
}

const text = (value: string | undefined): string =>
  unescapeXml(value ?? "")
    .replace(/\s+/g, " ")
    .trim();

function nameOf(picture: OpenPicture): Placement["name"] {
  const index = picture.names.findIndex((value) => value);
  return index < 0 ? null : { text: picture.names[index]!, rank: index as NameRank };
}

/** The picture as an icon placement: small, shown, and an SVG (its blip extension, or the media itself). */
function iconPlacement(
  pkg: OoxmlPackage,
  open: OpenPicture,
  targets: ReadonlyMap<string, string>,
  limit: number,
  label: string
): Placement | null {
  const width = open.cx * open.scaleX;
  const height = open.cy * open.scaleY;
  if (open.hidden || width <= 0 || height <= 0 || width > limit || height > limit) return null;
  const fallback = open.blip ? targets.get(open.blip) : undefined;
  const target = open.svgBlip
    ? targets.get(open.svgBlip)
    : fallback && /\.svg$/i.test(fallback)
      ? fallback
      : undefined;
  const bytes = target ? pkg.bytes(target) : null;
  if (!target || !bytes) return null;
  return {
    bytes,
    name: nameOf(open),
    part: label,
    media: fallback && fallback !== target ? [target, fallback] : [target]
  };
}

/** The small vector pictures of one part, with their names. */
function placementsIn(
  pkg: OoxmlPackage,
  part: string,
  label: string,
  slide: TemplateStructure["slideSize"]
): Placement[] {
  const xml = pkg.text(part) ?? "";
  const targets = new Map(
    rels(pkg, part)
      .filter((rel) => !rel.external)
      .map((rel): [string, string] => [rel.id, resolvePartPath(part, rel.target)])
  );
  const limit = Math.min(slide.widthEmu, slide.heightEmu) * ICON_MAX_SIDE_FRACTION;
  const groups = new GroupScales();
  const path: string[] = [];
  const found: Placement[] = [];
  let picture: OpenPicture | null = null;
  let inherited: InheritanceShapes | undefined;
  walkTags(xml, path, {
    open(name, attrs) {
      if (name === "p:grpSp") groups.enter();
      else if (name === "p:pic") {
        const { sx, sy } = groups.scale();
        picture = {
          scaleX: sx,
          scaleY: sy,
          cx: 0,
          cy: 0,
          ph: null,
          hidden: false,
          blip: null,
          svgBlip: null,
          names: []
        };
      } else if (name === "p:cNvPr" && picture && picture.names.length === 0) {
        picture.hidden = attrOf(attrs, "hidden") === "1";
        picture.names = ["descr", "title", "name"].map(
          (key) => text(attrOf(attrs, key)) || undefined
        );
      } else if (name === "p:ph" && picture && !picture.ph) {
        picture.ph = {
          type: attrOf(attrs, "type") ?? "obj",
          idx: numAttr(attrs, "idx") ?? 0
        };
      } else if (name === "a:blip" && picture) picture.blip = attrOf(attrs, "r:embed") ?? null;
      else if (name.endsWith(":svgBlip") && picture) {
        picture.svgBlip = attrOf(attrs, "r:embed") ?? null;
      } else if (name === "a:ext" || name === "a:chExt") {
        const cx = numAttr(attrs, "cx");
        const cy = numAttr(attrs, "cy");
        if (cx === null || cy === null) return;
        if (tail(path, 3) === "p:grpSp/p:grpSpPr/a:xfrm") groups.extent(name, cx, cy);
        else if (picture && name === "a:ext" && tail(path, 2) === "p:spPr/a:xfrm") {
          picture.cx = cx;
          picture.cy = cy;
        }
      }
    },
    close(name) {
      if (name === "p:grpSp") groups.leave();
      else if (name === "p:pic" && picture) {
        if (picture.cx <= 0 && picture.ph) {
          inherited ??= slideInheritance(pkg, part);
          const frame = inheritedXfrm(picture.ph, inherited);
          if (frame) [picture.cx, picture.cy] = [frame.cx, frame.cy];
        }
        const placement = iconPlacement(pkg, picture, targets, limit, label);
        if (placement) found.push(placement);
        picture = null;
      }
    }
  });
  return found;
}

/** The slides a presentation shows, with a label. */
function iconParts(pkg: OoxmlPackage) {
  return slidePartsOf(pkg, MAX_SLIDES).flatMap((part) =>
    /<p:sld\b[^>]*\bshow="(?:0|false)"/.test(pkg.text(part) ?? "")
      ? []
      : [{ part, label: `slide-${/(\d+)\.xml$/.exec(part)![1]}` }]
  );
}

/** Content keys of every media part a master or layout embeds: chrome, never an icon. */
function chromeKeys(pkg: OoxmlPackage, structure: TemplateStructure): Set<string> {
  const keys = new Set<string>();
  for (const { part } of [...structure.masters, ...structure.layouts]) {
    for (const rel of rels(pkg, part)) {
      if (rel.external) continue;
      const bytes = pkg.bytes(resolvePartPath(part, rel.target));
      if (bytes && /\/image$/.test(rel.type)) keys.add(sha256(bytes));
    }
  }
  return keys;
}

export interface Drawing {
  bytes: Uint8Array;
  /** Content key of `bytes`. */
  key: string;
  uses: number;
  parts: string[];
  media: Set<string>;
  names: Map<string, { text: string; rank: NameRank; count: number }>;
}

export function collectDrawings(pkg: OoxmlPackage, structure: TemplateStructure): Drawing[] {
  const drawings = new Map<string, Drawing>();
  const chrome = chromeKeys(pkg, structure);
  for (const { part, label } of iconParts(pkg)) {
    for (const placement of placementsIn(pkg, part, label, structure.slideSize)) {
      const key = sha256(placement.bytes);
      if (chrome.has(key)) continue;
      let drawing = drawings.get(key);
      if (!drawing) {
        if (drawings.size >= MAX_ICONS) continue;
        drawing = {
          bytes: placement.bytes,
          key,
          uses: 0,
          parts: [],
          media: new Set(),
          names: new Map()
        };
        drawings.set(key, drawing);
      }
      drawing.uses += 1;
      for (const media of placement.media) drawing.media.add(media);
      if (!drawing.parts.includes(placement.part)) drawing.parts.push(placement.part);
      if (!placement.name) continue;
      const nameKey = placement.name.text.normalize("NFKC").toLowerCase();
      const known = drawing.names.get(nameKey);
      if (known) known.count += 1;
      else drawing.names.set(nameKey, { ...placement.name, count: 1 });
    }
  }
  return [...drawings.values()];
}
