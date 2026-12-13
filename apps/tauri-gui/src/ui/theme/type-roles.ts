/**
 * Type tokens: font stacks, the size scale, weights and the text roles that
 * combine them — Swift twins `MokunType` / `MokunTextRole` (MokunFonts.swift),
 * pinned by tokens.test. Re-exported from `tokens.ts`, the one import path.
 */

import type { CSSProperties } from "react";

export const fontStacks = {
  /** Chrome/UI sans. Bundled Geist Sans keeps the SF-style face deterministic
   *  across macOS, Windows and Linux; native faces cover unsupported glyphs. */
  chrome:
    '"Geist Sans", -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI Variable Text", "Segoe UI Variable", "Segoe UI", system-ui, sans-serif',
  /** Code and tool rails. */
  /* Chromium ignores `ui-monospace` and cannot reach SF Mono by name, so each
     platform's stock mono is listed before the generic (which is Courier). */
  mono: 'ui-monospace, "SF Mono", Menlo, "Cascadia Mono", "Cascadia Code", Consolas, "DejaVu Sans Mono", "Liberation Mono", "Roboto Mono", monospace',
  /** Prose serif. Bundled "Mokun Prose" (TeX Gyre Pagella) matches the Swift
   * client's Palatino; system Palatino/Georgia remain the metric fallbacks. */
  prose: '"Mokun Prose", Palatino, "Palatino Linotype", "Book Antiqua", Georgia, serif',
  /** Chat body prose (answers, user bubbles, composer): the same face at +5%
   *  size; pair with the `mokun-prose-body` class for the hairline stroke. */
  proseText:
    '"Mokun Prose Text", "Mokun Prose", Palatino, "Palatino Linotype", "Book Antiqua", Georgia, serif'
} as const;

/** className that brings body prose to Palatino's weight (see globals.css). */
export const PROSE_BODY_CLASS = "mokun-prose-body";

export const typeScale = {
  /** Legibility floor: the smallest text a view may set. */
  micro: 10,
  body: 14,
  bodySmall: 13,
  label: 13,
  /** Section header of a Settings page (Swift `sectionTitle`). */
  sectionTitle: 15,
  caption: 12,
  sectionLabel: 11,
  badge: 11,
  monoCaption: 12,
  /** Swift `MokunType.heading` — a settings pane title, an alert title. */
  heading: 17,
  /** Panel and empty-state title (prose face). */
  panelTitle: 20,
  headline: 22,
  modalTitle: 26,
  pageTitle: 28,
  displayTitle: 34,
  /** Default chat prose size (`ChatTextSize.defaultPoints`, points ≈ px at 1x). */
  chatBase: 19,
  /** Tauri's own chat text size before the user steps it: Chromium draws the
   *  Pagella prose face a hair larger than AppKit's Palatino, and the Windows /
   *  Linux windows are denser than the Mac's. `chatBase` stays the Swift
   *  reference for parity captures and fixed-size cards. */
  chatDefault: 14,
  /** Reading column (`MokunTheme.contentColumnWidth`): 880 by the user's
   *  choice — 720 read narrower than ChatGPT and felt cramped. */
  contentColumnWidth: 880,
  /** Composer width (`MokunTheme.composerMaxWidth`): wider than the reading
   *  column so its toolbar stays one row; start pages built around a
   *  composer (the Design tab) share it. */
  composerMaxWidth: 880,
  /** Prose rhythm by role (`MokunType.answerLineSpacing` /
   *  `secondaryLineSpacing`): extra leading as a fraction of the chat size.
   *  The answer reads loosest; thinking and tool chrome are a tighter aside. */
  answerLineSpacing: 0.28,
  secondaryLineSpacing: 0.25,
  /* Tauri-only prose rhythm (no Swift token: SwiftUI lays blocks out natively):
     the four `*Em` values below are measured against the Mac render, not pinned. */
  /** Gap between any two blocks of an answer (paragraph, heading, list, code,
   *  table, quote, rule), as a fraction of the chat size. @provenance design */
  proseBlockGapEm: 0.75,
  /** Gap between list items, bullet and numbered alike, nested too. @provenance design */
  listItemGapEm: 0.3,
  /** Inline code size next to its prose, in em. @provenance design */
  inlineCodeEm: 0.86,
  /** Inline code pill horizontal padding, in em. @provenance design */
  inlineCodePaddingEm: 0.36
} as const;

/**
 * Eyebrow, section title and chip: the values a component cannot take from a
 * shared scale. Swift twins `MokunLabelSpec` / `MokunChipSpec` (MokunFonts.swift);
 * tokens.test pins them. Size, weight and ink come from `typeScale` and the palette.
 */
export const labelSpec = {
  /** Eyebrow letter spacing in px (Swift `eyebrowKerning`, points). */
  eyebrowLetterSpacing: 1.2
} as const;

/** The named weights a view may set (Swift `Font.Weight`); a role's own weight is the default. */
export const weights = { regular: 400, medium: 500, semibold: 600, bold: 700 } as const;

/**
 * Text by role: one record of size, weight, face, extra leading and tracking
 * per role — Swift twin `MokunTextRole` (MokunFonts.swift), pinned by
 * tokens.test. `lineSpacing` is the leading beyond the SF line box
 * (`sfLineHeight`), the same quantity SwiftUI's `.lineSpacing` takes.
 * Titles are set in the prose face, everything else in the chrome sans.
 */
interface TextRole {
  readonly size: number;
  readonly weight: number;
  readonly face: "chrome" | "prose";
  readonly lineSpacing: number;
  readonly tracking: number;
}
const role = (
  size: number,
  weight: number,
  face: TextRole["face"] = "chrome",
  tracking = 0
): TextRole => ({ size, weight, face, lineSpacing: 0, tracking });
export const textRoles = {
  displayTitle: role(typeScale.displayTitle, weights.medium, "prose"),
  pageTitle: role(typeScale.pageTitle, weights.medium, "prose"),
  modalTitle: role(typeScale.modalTitle, weights.medium, "prose"),
  headline: role(typeScale.headline, weights.semibold, "prose"),
  panelTitle: role(typeScale.panelTitle, weights.semibold, "prose"),
  heading: role(typeScale.heading, weights.semibold),
  sectionTitle: role(typeScale.sectionTitle, weights.semibold),
  body: role(typeScale.body, weights.regular),
  bodySmall: role(typeScale.bodySmall, weights.regular),
  label: role(typeScale.label, weights.medium),
  caption: role(typeScale.caption, weights.regular),
  sectionLabel: role(
    typeScale.sectionLabel,
    weights.semibold,
    "chrome",
    labelSpec.eyebrowLetterSpacing
  ),
  badge: role(typeScale.badge, weights.medium, "chrome", 0.2),
  monoCaption: role(typeScale.monoCaption, weights.regular),
  micro: role(typeScale.micro, weights.regular)
} as const satisfies Record<string, TextRole>;
export type TextRoleName = keyof typeof textRoles;

/** The inks a content panel's text ladder uses, darkest to lightest (`inkOrder` in contracts/text-hierarchy.json). */
export type HierarchyInk = "ink" | "inkSecondary" | "inkMuted";
export type HierarchyTierName = "title" | "section" | "row" | "group" | "detail";

/**
 * The text ladder of a content panel (inspector, project home, library lists): no tier is
 * larger, heavier or darker than the one above it, so a heading always outranks what it heads.
 * Source: contracts/text-hierarchy.json; Swift twin `MokunTier` (MokunPanelList.swift);
 * tokens.test pins both. `hierarchy.ts` turns a tier into CSS.
 */
export const hierarchyTiers = {
  title: { role: "body", weight: "semibold", ink: "ink" },
  section: { role: "label", weight: "semibold", ink: "ink" },
  row: { role: "label", weight: "medium", ink: "ink" },
  group: { role: "badge", weight: "medium", ink: "inkMuted" },
  detail: { role: "badge", weight: "regular", ink: "inkMuted" }
} as const satisfies Record<
  HierarchyTierName,
  { role: keyof typeof textRoles; weight: keyof typeof weights; ink: HierarchyInk }
>;

/**
 * Line height (px) of a role's text as CSS: the SF line box + extra leading.
 * Geist's taller default leading would push every Swift-measured stack down.
 */
export const lineHeights = Object.fromEntries(
  Object.entries(textRoles).map(([name, r]) => [name, `${sfLineHeight(r.size) + r.lineSpacing}px`])
) as { readonly [K in TextRoleName]: string };

export type WeightName = keyof typeof weights;

/**
 * The CSS of a whole role: size, weight, line height, tracking and (prose) face.
 * A `weights` step replaces the role's weight; `"inherit"` leaves the weight to the element.
 */
export function roleStyle(name: TextRoleName, weight?: WeightName | "inherit"): CSSProperties {
  const r: TextRole = textRoles[name];
  return {
    fontSize: r.size,
    ...(weight === "inherit" ? {} : { fontWeight: weight ? weights[weight] : r.weight }),
    lineHeight: lineHeights[name],
    letterSpacing: r.tracking,
    ...(r.face === "prose" ? { fontFamily: fontStacks.prose } : {})
  };
}

/**
 * A role's size and, when given, a weight — for text whose line height and
 * face come from its container. Without a weight the element keeps the one it inherits.
 */
export function sizeStyle(name: TextRoleName, weight?: WeightName): CSSProperties {
  return { fontSize: textRoles[name].size, ...(weight ? { fontWeight: weights[weight] } : {}) };
}

/** A role's size (and weight) in one ink color. */
export function inkStyle(color: string, name: TextRoleName, weight?: WeightName): CSSProperties {
  return { color, ...sizeStyle(name, weight) };
}

/** Every text size a view may set — Swift `MokunType.textScale` (10 = floor); each is a `typeScale` role. */
export const textSizeScale = [10, 11, 12, 13, 14, 15, 17, 20, 22, 26, 28, 34] as const;

/**
 * AppKit line box for a system-font (SF Pro) text of `size` pt: ascent 0.952
 * + descent 0.241 em, rounded up the way `Text` lays out single lines
 * (11→14, 12→15, 13→16, 14→17). Geist's taller default leading would push
 * every Swift-measured stack down; views replicating Swift rows pin this.
 */
export function sfLineHeight(size: number): number {
  return Math.ceil(size * 1.193);
}
