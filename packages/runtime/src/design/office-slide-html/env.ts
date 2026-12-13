import type { OoxmlPackage } from "../../tools/office-edit/ooxml-package.js";
import type { TemplateStructure } from "../design-system-office-catalog.js";
import type { ColorScope, ColorTokens, Rgba } from "./colors.js";
import type { ThemeFonts } from "./text-css.js";
import type { ThemeFormats } from "./fill.js";
import type { XmlElement } from "./xml.js";

/**
 * What a conversion shares: the caller's context, the package, the slide's
 * theme and text styles, and the notes about what was approximated.
 */

export interface SlideHtmlContext {
  structure: TemplateStructure;
  /** The system's color tokens: a color equal to a token's value is written as `var(--name)`. */
  tokens: ReadonlyArray<{ name: string; value: string }>;
  /** Theme fonts that are `var(--font-display)` / `var(--font-body)` in the system. */
  fonts?: { display?: string; body?: string };
  /** The design-system file of a media part (an icon, a logo): its path, or more; undefined = an image slot. */
  media: (part: string) => string | ResolvedMedia | undefined;
  canvas?: { width: 1920; height: 1080 };
}

/**
 * A design-system file for a media part. A monochrome icon is marked as one:
 * the snippet shows its file through a mask in the color of the placement (an
 * `<img>` shows `currentColor` black whatever the slide painted it in).
 */
export interface ResolvedMedia {
  path: string;
  icon?: {
    name: string;
    /** `RRGGBB` the placement paints it in; absent = the page's text color. */
    color?: string;
  };
}

/** The design-system file of a media part (the caller may answer with a bare path). */
export function resolveMedia(context: SlideHtmlContext, part: string): ResolvedMedia | undefined {
  const found = context.media(part);
  return typeof found === "string" ? { path: found } : found;
}

export interface SlideHtml {
  html: string;
  /** What was approximated or skipped, one short line each, in the order met. */
  notes: string[];
}

/** The master's text styles a placeholder inherits by its kind. */
export interface MasterTextStyles {
  title?: XmlElement;
  body?: XmlElement;
  other?: XmlElement;
}

/** What a slot holds: a paragraph's text, a picture, an icon, a table, a chart. */
export type SlotKind = "t" | "img" | "icon" | "tbl" | "chart";

export interface RenderEnv {
  pkg: OoxmlPackage;
  context: SlideHtmlContext;
  tokens: ColorTokens;
  /** Pixels per EMU of the slide on the canvas. */
  k: number;
  formats: ThemeFormats;
  theme: ThemeFonts;
  /** The theme's hyperlink color. */
  hyperlink: Rgba;
  defaultText?: XmlElement;
  masterText: MasterTextStyles;
  /** The slide, layout and master trees' placeholder shapes, for inheritance. */
  layoutShapes: XmlElement[];
  masterShapes: XmlElement[];
  tableStyles?: XmlElement;
  note(message: string): void;
  /** The next `data-slot` value of a kind (`t1`, `t2`, `img1`, ...), numbered in document order within one snippet. */
  slot(kind: SlotKind): string;
}

/** The part a shape tree belongs to: where its relationships and colors are read from. */
export interface PartScope {
  part: string;
  colors: ColorScope;
  /** Chrome of a layout or master: marked `data-layout-part`. */
  chrome: boolean;
}
