import { resolvePartPath } from "../tools/document/zip-read.js";
import type { OoxmlPackage } from "../tools/office-edit/ooxml-package.js";
import { rels } from "../tools/office-edit/pptx-template-master.js";
import { noteSuppressedError, unknownErrorMessage } from "../utils/unknown-error.js";
import { designWarning, type DesignWarning } from "./design-warning.js";
import { assetMediaFiles, type TemplateAsset } from "./design-system-office-assets.js";
import type { TemplateStructure } from "./design-system-office-catalog.js";
import {
  sectionsBySlideId,
  shownSlides,
  slideContents,
  slideRoot,
  slideTitle,
  type DeckSlide
} from "./design-system-office-components-read.js";
import { iconSourceOf, type TemplateIcons } from "./design-system-office-icons.js";
import type { ColorToken } from "../tools/artifact/design-system-office-palette.js";
import type { RenderDeckPages } from "./design-system-office-render.js";
import { renderSlidePictures } from "./design-system-office-slide-pictures.js";
import {
  COMPONENTS_FILE,
  COMPONENT_MARK,
  type ComponentEntry
} from "./design-system-components.js";
import { formatHtml } from "./design-html-format.js";
import { parseHtmlTree } from "../utils/html-tree.js";
import { isElement, markElements, writtenRoots } from "./design-component-mark.js";
import { SlugRegistry } from "./fig-slug.js";
import { convertSlideToHtml, type ResolvedMedia } from "./office-slide-html/index.js";

/**
 * The components of a sample deck: every shown slide of an imported PowerPoint
 * package becomes `components/NN-<slug>.html` (the slide as an exact snippet on
 * the deck stage, `office-slide-html/`) and `components/NN-<slug>.jpg` (a
 * picture of the original slide), listed in `components.json` in deck order
 * with the slide's title, section, layout and what it holds. A template without
 * slides has none. Pictures the snippet links are the system's own files — the
 * icons and the pictures of masters and layouts, by the path a page of a
 * project that applied the system loads (`design-system/<file>`); any other
 * picture of a slide (a sample photo) stays an image slot.
 */

/**
 * Components written; a deck with more shown slides is a library of examples.
 * @provenance cap
 */
const MAX_COMPONENTS = 200;

const DIR = "components";
const FILES_PREFIX = "design-system";
const encoder = new TextEncoder();

export interface OfficeComponentsInput {
  pkg: OoxmlPackage;
  /** The package bytes the slide pictures are rendered from. */
  original: Uint8Array;
  structure: TemplateStructure;
  /** The system's color tokens: a color equal to a token's value is written as `var(--name)`. */
  tokens: readonly ColorToken[];
  /** The theme's heading and body families: written as `var(--font-display)` / `var(--font-body)`. */
  fonts: { display?: string | undefined; body?: string | undefined };
  icons: TemplateIcons;
  assets: readonly TemplateAsset[];
  render?: RenderDeckPages;
  /** Told after each rendered batch of slide pictures with the share done (0…1). */
  progress?: (fraction: number) => void;
}

export interface OfficeComponents {
  /** `components/*` and `components.json`; empty when the package shows no slides. */
  files: Map<string, Uint8Array>;
  /** `components.json`'s entries, in deck order. */
  index: ComponentEntry[];
  warnings: DesignWarning[];
}

/**
 * The design-system file of a media part, as a page of a project that applied
 * it loads it. An icon is found by the content of the part, whichever media
 * part carries the drawing; a monochrome one is marked with the color its own
 * file was drawn in, so the snippet shows its file in that color.
 */
function mediaResolver(
  input: OfficeComponentsInput
): (part: string) => string | ResolvedMedia | undefined {
  const assets = assetMediaFiles(input.assets);
  return (part) => {
    const icon = iconSourceOf(input.icons, input.pkg.bytes(part));
    if (icon) {
      const path = `${FILES_PREFIX}/${icon.file}`;
      return icon.monochrome
        ? {
            path,
            icon: {
              name: icon.name,
              ...(icon.color ? { color: icon.color } : {})
            }
          }
        : path;
    }
    const file = assets.get(part);
    return file ? `${FILES_PREFIX}/${file}` : undefined;
  };
}

/** The name of the layout a slide sits on, or an empty string. */
function layoutNameOf(pkg: OoxmlPackage, slidePart: string, structure: TemplateStructure): string {
  const rel = rels(pkg, slidePart).find((entry) => entry.type.endsWith("/slideLayout"));
  const part = rel ? resolvePartPath(slidePart, rel.target) : undefined;
  return structure.layouts.find((layout) => layout.part === part)?.name ?? "";
}

interface Converted {
  slide: DeckSlide;
  html: string;
  notes: string[];
}

function convertAll(
  input: OfficeComponentsInput,
  slides: readonly DeckSlide[],
  warnings: DesignWarning[]
): Array<Converted | null> {
  const media = mediaResolver(input);
  return slides.map((slide) => {
    try {
      const { html, notes } = convertSlideToHtml(input.pkg, slide.part, {
        structure: input.structure,
        tokens: input.tokens,
        fonts: {
          ...(input.fonts.display ? { display: input.fonts.display } : {}),
          ...(input.fonts.body ? { body: input.fonts.body } : {})
        },
        media
      });
      return { slide, html, notes };
    } catch (error) {
      noteSuppressedError("design-system-office-components.convert-slide", error, "best-effort");
      warnings.push(
        designWarning("slide_not_converted", {
          slide: slide.position,
          detail: unknownErrorMessage(error)
        })
      );
      return null;
    }
  });
}

/**
 * The snippet with `data-component="<id>"` on its slide and on each of the
 * slide's top-level elements, so a page built from it says which component it
 * took, whole or in part. Only start tags change.
 */
export function stampComponent(html: string, id: string): string {
  const slide = writtenRoots(parseHtmlTree(html))[0];
  if (!slide) return html;
  const marked = [slide, ...slide.children.filter(isElement)];
  return markElements(html, marked, `${COMPONENT_MARK}="${id}"`);
}

/** Components of a package's shown slides as files and their `components.json` entries. */
export async function officeComponentFiles(
  input: OfficeComponentsInput
): Promise<OfficeComponents> {
  const out: OfficeComponents = { files: new Map(), index: [], warnings: [] };
  const shown = shownSlides(input.pkg);
  const slides = shown.slice(0, MAX_COMPONENTS);
  if (slides.length === 0) return out;
  if (shown.length > slides.length) {
    out.warnings.push(
      designWarning("components_capped", { count: slides.length, total: shown.length })
    );
  }
  const converted = convertAll(input, slides, out.warnings);
  const rendered = await renderSlidePictures(
    input.original,
    slides.map((slide) => slide.part),
    input.render,
    undefined,
    input.progress
  );
  out.warnings.push(...rendered.warnings);
  const sections = sectionsBySlideId(input.pkg);
  const iconNameOf = (media: string): string | undefined =>
    iconSourceOf(input.icons, input.pkg.bytes(media))?.name;
  const names = new SlugRegistry();
  const width = Math.max(2, String(slides.length).length);
  for (const [index, entry] of converted.entries()) {
    if (!entry) continue;
    const { slide } = entry;
    const layout = layoutNameOf(input.pkg, slide.part, input.structure);
    const title =
      slideTitle(slideRoot(input.pkg, slide.part)) || layout || `Slide ${slide.position}`;
    const id = `${String(index + 1).padStart(width, "0")}-${names.take(title, "slide")}`;
    const jpeg = rendered.pictures.get(index);
    const section = sections.get(slide.slideId);
    out.files.set(
      `${DIR}/${id}.html`,
      encoder.encode(`${formatHtml(stampComponent(entry.html, id))}\n`)
    );
    if (jpeg) out.files.set(`${DIR}/${id}.jpg`, jpeg);
    out.index.push({
      id,
      title,
      ...(section ? { section } : {}),
      layout,
      ...(jpeg ? { picture: `${DIR}/${id}.jpg` } : {}),
      html: `${DIR}/${id}.html`,
      contains: slideContents(input.pkg, slide.part, iconNameOf),
      notes: entry.notes
    });
  }
  out.files.set(COMPONENTS_FILE, encoder.encode(`${JSON.stringify(out.index, null, 2)}\n`));
  return out;
}
