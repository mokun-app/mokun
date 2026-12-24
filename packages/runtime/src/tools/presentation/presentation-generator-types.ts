/** Public presentation spec types shared by the generator and normalizer. */

import type { ChartSpec } from "../chart/chart-spec.js";

export type HexColor = string; // e.g. "1E3A5F" (no #)

/** Overrides layered over a preset; every unset field keeps the preset's value. */
export interface PresentationTheme {
  /** Slide background color. */
  background?: HexColor;
  /** Primary accent (kickers, markers, first chart series). */
  accent?: HexColor;
  /** Secondary accent (second column, second chart series, ornaments). */
  accentSecondary?: HexColor;
  /** Body text color. */
  textColor?: HexColor;
  /** Muted text color (subtitles, captions, labels). */
  mutedColor?: HexColor;
  /** Font family for headings. */
  headingFont?: string;
  /** Font family for body text. */
  bodyFont?: string;
}

export type SlideLayout =
  | "title" // Large centered title + subtitle
  | "title-content" // Heading + body text / bullets
  | "two-column" // Heading + two equal columns
  | "image-right" // Text left, image placeholder right
  | "image-left" // Image placeholder left, text right
  | "quote" // Large pull-quote centered
  | "section" // Section divider — big number + label
  | "bullets" // Heading + bullet list
  | "table" // Heading + styled data table (header fill, zebra rows)
  | "chart" // Heading + native chart (bar/line/pie/stacked/scatter)
  | "blank"; // No chrome — full manual control

export interface SlideTableSpec {
  columns: string[];
  rows: Array<Array<string | number | boolean | null>>;
  /** Zebra striping on alternating body rows. Default: on when zebraFill is set, else hairline rows. */
  zebra?: boolean;
  /** Header row fill (default: no fill, muted header over a strong rule). */
  headerFill?: HexColor;
  /** Header text color. Default: "FFFFFF" on a headerFill, else the muted theme color. */
  headerColor?: HexColor;
  /** Zebra row fill. Default: the theme surface tint. */
  zebraFill?: HexColor;
  /** Row rule color. Default: the theme hairline. */
  borderColor?: HexColor;
}

export interface BulletItem {
  text: string;
  /** Indent level 0–3. Default: 0 */
  level?: number;
  /** Bold this bullet. Default: false */
  bold?: boolean;
  /** Optional emoji/icon prefix, e.g. "✅" */
  icon?: string;
}

export interface ColumnContent {
  heading?: string;
  body?: string;
  bullets?: BulletItem[];
}

export interface SlideSpec {
  layout: SlideLayout;
  /** Main heading / title */
  title?: string;
  /** Sub-heading or subtitle */
  subtitle?: string;
  /** Body paragraph text */
  body?: string;
  /** Bullet list items */
  bullets?: BulletItem[];
  /** Left column (two-column layout) */
  columnLeft?: ColumnContent;
  /** Right column (two-column layout) */
  columnRight?: ColumnContent;
  /** Pull-quote text (quote layout) */
  quote?: string;
  /** Attribution for quote */
  quoteAttribution?: string;
  /** Section number (section layout) */
  sectionNumber?: string | number;
  /** Data table (table layout) — replicate designs via headerFill/zebraFill hex colors */
  table?: SlideTableSpec;
  /** Native chart (chart layout) — the shared chart spec, normalized. */
  chart?: ChartSpec;
  /** Image URL or local path (image-right / image-left layouts) */
  imageUrl?: string;
  /** Alt text / caption for image */
  imageCaption?: string;
  /** Override accent color for this slide only */
  accentOverride?: HexColor;
  /** Footnote / source line at bottom */
  footnote?: string;
  /** Speaker notes (not visible on slide) */
  notes?: string;
  /** Inline-formatted body (overrides `body` when present). */
  bodyRuns?: Array<{
    text: string;
    bold?: boolean;
    italic?: boolean;
    underline?: boolean;
    color?: string;
    fontSize?: number;
    link?: string;
  }>;
  /** Freely placed text boxes (inches, 16:9 widescreen). */
  textBoxes?: Array<{
    x: number;
    y: number;
    width: number;
    height: number;
    text?: string;
    fontSize?: number;
    bold?: boolean;
    color?: string;
    link?: string;
  }>;
  /** Extra hyperlinks drawn as text. */
  links?: Array<{ text: string; url?: string; targetSlide?: number }>;
  /** Solid per-slide background hex (no #). */
  background?: HexColor;
  /** PowerPoint slide transition (OOXML extra). */
  transition?: "fade" | "push" | "wipe" | "split" | "reveal" | "cover" | "none";
  /** Entrance animation (OOXML extra). */
  animation?: "appear" | "fade" | "none";
  /** Section title this slide belongs to. */
  section?: string;
}

export type PresentationThemePreset = "studio" | "midnight" | "editorial";

export interface PresentationSpec {
  /** Deck title (used for filename if outputPath not set) */
  title: string;
  /** Author name */
  author?: string;
  /** Company / organisation */
  company?: string;
  /** Output file path (relative to workspace root). Default: "<title>.pptx" */
  outputPath?: string;
  /**
   * Curated look. Pick a preset NAME (see PRESENTATION_THEME_PRESETS) — the
   * renderer owns the palette + font pairing so a compact spec still looks
   * designed. `theme` overrides are layered on top for fine-tuning.
   */
  // `string & {}` keeps editor autocomplete for the known presets while still
  // accepting whatever loose value a local model emits (resolved at runtime).
  themePreset?: PresentationThemePreset | (string & {});
  /** Template ref (theme fonts / colors); kept for append / patch re-renders. */
  template?: string;
  /** Explicit theme overrides (layered over the preset). Accepts a preset name too. */
  theme?: PresentationTheme | PresentationThemePreset | (string & {});
  /** Slides in order */
  slides: SlideSpec[];
  /** Show a slide number (bottom-right). */
  slideNumber?: boolean;
  /** Named sections spanning slide ranges (PowerPoint section pane). */
  sections?: Array<{ title: string; startSlide: number }>;
}

export interface GeneratePresentationOptions {
  /** Checkpoint sink so Restore checkpoint covers generated decks. */
  checkpointManager?: { recordBeforeWrite(filePath: string): void };
  /** Workspace grants — local image sources may sit in a granted folder. */
  grants?: readonly import("../definitions/handlers/sandbox-roots.js").WorkspaceGrant[];
  /**
   * Pre-validated output target (`resolveDeliverableFileTarget`). When set it
   * replaces `spec.outputPath` resolution — the handler owns the boundary.
   */
  output?: { abs: string; rel: string; checkpointPath: string };
}
