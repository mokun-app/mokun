import type { OoxmlPackage } from "../tools/office-edit/ooxml-package.js";
import type { TemplateStructure } from "./design-system-office-catalog.js";
import { prepareIconSvg, type PreparedIcon } from "./design-system-office-icons-svg.js";
import { sha256 } from "../tools/artifact/design-content-key.js";
import { formatHtml } from "./design-html-format.js";
import { designWarning, type DesignWarning } from "./design-warning.js";
import type { ColorToken } from "../tools/artifact/design-system-office-palette.js";
import { truncate } from "../utils/text-utils.js";
import type { IconEntry } from "./design-system-icons.js";
import {
  collectDrawings,
  SHAPE_NAME,
  type Drawing,
  type NameRank
} from "./design-system-office-icon-placements.js";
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
 * Parts listed per icon.
 * @provenance cap
 */
const MAX_LISTED_PARTS = 8;
/**
 * Alt text kept per name; a longer one is a sentence, not a name.
 * @provenance cap
 */
const MAX_NAME_LENGTH = 120;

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
  const { tinted, left } = mergeTints(collectDrawings(pkg, structure));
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
