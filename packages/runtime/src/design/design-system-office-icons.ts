import { resolvePartPath } from "../tools/document/zip-read.js";
import { unescapeXml, type OoxmlPackage } from "../tools/office-edit/ooxml-package.js";
import { rels } from "../tools/office-edit/pptx-template-master.js";
import type { TemplateStructure } from "./design-system-office-catalog.js";
import { prepareIconSvg, type PreparedIcon } from "./design-system-office-icons-svg.js";
import { sha256 } from "../tools/artifact/design-content-key.js";
import { formatHtml } from "./design-html-format.js";
import { designWarning, type DesignWarning } from "./design-warning.js";
import {
  inheritedXfrm,
  type InheritanceShapes,
  type PhInfo
} from "./office-slide-html/placeholders.js";
import { slideInheritance } from "./office-slide-html/slide.js";
import type { ColorToken } from "../tools/artifact/design-system-office-palette.js";
import { slidePartsOf } from "./design-system-office-usage.js";
import { attrOf, GroupScales, numAttr, tail, walkTags } from "./design-system-office-xml.js";
import { truncate } from "../utils/text-utils.js";
import { ICON_MAX_SIDE_FRACTION, type IconEntry } from "./design-system-icons.js";
import { SlugRegistry } from "./fig-slug.js";

/**
 * The icon set of a PowerPoint template: every vector picture (an SVG blip, or
 * a media part that is an SVG) that a shown slide places small. Pictures of
 * masters and layouts are the template's own chrome (a logo, a mark) and stay
 * assets, also where a slide repeats the same drawing. Pictures of other kinds,
 * and large vector artwork, stay untouched.
 *
 * - small: both sides, scaled through every enclosing group, within
 *   `ICON_MAX_SIDE_FRACTION` of the slide's shorter side; a picture in a
 *   placeholder without a size of its own has the size of the layout's (else
 *   the master's) placeholder it fills (`inheritedXfrm`, the converter's rule);
 * - name: the picture's alt text, else its title, else its shape name — data in
 *   the user's language, never interpreted. A name that came from the alt text
 *   or title outranks shape names ("Graphic 12"), which survive only for a
 *   drawing nothing else described;
 * - one file per distinct drawing (content hash): its other names are
 *   `aliases`, `uses` counts the small placements, `parts` where they sit;
 * - the file is made safe and, drawn in one color, tintable
 *   (`design-system-office-icons-svg.ts`); the color is matched to the token
 *   that holds the same value;
 * - a placement is found again by the content of its media part, whichever
 *   part carries it (`sources`), with the color its own file was drawn in:
 *   drawings that differ only in that color share the file, the slide
 *   snippet shows each in its own.
 *
 * Written as `assets/icons/<name>.svg` and `icons.json` (`design-system-icons.ts`).
 */

export const ICONS_DIR = "assets/icons";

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
/**
 * Parts listed per icon.
 * @provenance cap
 */
const MAX_LISTED_PARTS = 8;
/**
 * Alt text kept per name; a longer one is a sentence, not a name.
 * @provenance cap
 */
const MAX_NAME_LENGTH = 120;

/** Where a name came from; the lower rank wins. */
type NameRank = 0 | 1 | 2;
const SHAPE_NAME: NameRank = 2;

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

/** An icon file as one placement of it was drawn. */
export interface IconSource {
  name: string;
  /** Path relative to the system's files folder. */
  file: string;
  monochrome: boolean;
  /** `RRGGBB` the original drawing painted (a monochrome icon). */
  color?: string;
}

export interface TemplateIcons {
  files: Array<{ path: string; bytes: Uint8Array }>;
  index: IconEntry[];
  /** Media parts the icons were made from (SVGs and raster fallbacks): not also assets. */
  claimed: Set<string>;
  /** Content key of every collected drawing's original bytes → the icon it became (the slide converter finds pictures by it). */
  sources: Map<string, IconSource>;
  warnings: DesignWarning[];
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

interface Drawing {
  bytes: Uint8Array;
  /** Content key of `bytes`. */
  key: string;
  uses: number;
  parts: string[];
  media: Set<string>;
  names: Map<string, { text: string; rank: NameRank; count: number }>;
}

function collect(pkg: OoxmlPackage, structure: TemplateStructure): Drawing[] {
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

/** The name to call a drawing by and the other names it was given: described names outrank shape names. */
function namesOf(drawing: Drawing): { primary: string; aliases: string[] } {
  const all = [...drawing.names.values()];
  const best = Math.min(...all.map((entry) => entry.rank), SHAPE_NAME);
  const kept = all
    .filter((entry) => (best < SHAPE_NAME ? entry.rank < SHAPE_NAME : true))
    .sort((a, b) => a.rank - b.rank || b.count - a.count);
  return {
    primary: kept[0]?.text ?? "",
    aliases: kept.slice(1).map((entry) => entry.text)
  };
}

const clip = (value: string): string => truncate(value, MAX_NAME_LENGTH, "…");

interface TintedDrawing {
  drawing: Drawing;
  prepared: PreparedIcon;
  /** `#RRGGBB` the source painted it in, most placements first. */
  colors: string[];
  /** Content key of each original file merged into this icon → `RRGGBB` it painted (monochrome). */
  originals: Map<string, string | undefined>;
}

/**
 * One icon per drawing as the page uses it: drawings that differ only in their
 * one color are the same icon once it is `currentColor`, so they merge (uses,
 * parts, names) and keep their source colors. `left` counts unsafe drawings.
 */
function mergeTints(drawings: readonly Drawing[]): { tinted: TintedDrawing[]; left: number } {
  const merged = new Map<string, TintedDrawing & { counts: Map<string, number> }>();
  let left = 0;
  for (const drawing of drawings) {
    const prepared = prepareIconSvg(drawing.bytes);
    if (!prepared) {
      left += 1;
      continue;
    }
    const key = sha256(new TextEncoder().encode(prepared.markup));
    const color = prepared.color ? `#${prepared.color}` : undefined;
    const known = merged.get(key);
    if (!known) {
      const counts = new Map(color ? [[color, drawing.uses]] : []);
      merged.set(key, {
        drawing,
        prepared,
        colors: [],
        counts,
        originals: new Map([[drawing.key, prepared.color]])
      });
      continue;
    }
    known.originals.set(drawing.key, prepared.color);
    known.drawing.uses += drawing.uses;
    for (const media of drawing.media) known.drawing.media.add(media);
    for (const part of drawing.parts) {
      if (!known.drawing.parts.includes(part)) known.drawing.parts.push(part);
    }
    for (const [nameKey, entry] of drawing.names) {
      const name = known.drawing.names.get(nameKey);
      if (!name) known.drawing.names.set(nameKey, { ...entry });
      else {
        name.count += entry.count;
        name.rank = Math.min(name.rank, entry.rank) as NameRank;
      }
    }
    if (color) known.counts.set(color, (known.counts.get(color) ?? 0) + drawing.uses);
  }
  const tinted = [...merged.values()].map(({ counts, ...entry }) => ({
    ...entry,
    colors: [...counts].sort((a, b) => b[1] - a[1]).map(([color]) => color)
  }));
  return { tinted, left };
}

/** Icons of a template package as files and their `icons.json` entries. */
export function readTemplateIcons(
  pkg: OoxmlPackage,
  structure: TemplateStructure,
  tokens: readonly ColorToken[]
): TemplateIcons {
  const { tinted, left } = mergeTints(collect(pkg, structure));
  const named = tinted
    .map((entry) => ({ ...entry, ...namesOf(entry.drawing) }))
    .sort((a, b) => b.drawing.uses - a.drawing.uses || (a.primary < b.primary ? -1 : 1));
  const slugs = new SlugRegistry();
  const out: TemplateIcons = {
    files: [],
    index: [],
    claimed: new Set(),
    sources: new Map(),
    warnings: []
  };
  for (const { drawing, prepared, colors, originals, primary, aliases } of named) {
    const name = slugs.take(primary, "icon");
    const file = `${ICONS_DIR}/${name}.svg`;
    const color = colors[0];
    const token = color ? tokens.find((entry) => entry.value.toUpperCase() === color) : undefined;
    for (const media of drawing.media) out.claimed.add(media);
    for (const [key, own] of originals) {
      out.sources.set(key, {
        name,
        file,
        monochrome: prepared.monochrome,
        ...(own ? { color: own } : {})
      });
    }
    out.files.push({
      path: file,
      bytes: new TextEncoder().encode(`${formatHtml(prepared.markup)}\n`)
    });
    out.index.push({
      name,
      file,
      ...(primary && primary !== name ? { label: clip(primary) } : {}),
      aliases: aliases.map(clip),
      monochrome: prepared.monochrome,
      ...(color ? { color } : {}),
      ...(colors.length > 1 ? { colors } : {}),
      ...(token ? { colorToken: token.name } : {}),
      uses: drawing.uses,
      parts: drawing.parts.slice(0, MAX_LISTED_PARTS)
    });
  }
  if (left > 0) {
    out.warnings.push(designWarning("icons_unsafe", { count: left }));
  }
  return out;
}

/** The icon a media part's bytes are the drawing of, or undefined (also for a part the package lacks). */
export const iconSourceOf = (
  icons: Pick<TemplateIcons, "sources">,
  bytes: Uint8Array | null | undefined
): IconSource | undefined => (bytes ? icons.sources.get(sha256(bytes)) : undefined);
