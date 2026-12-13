/**
 * Templates for the Office creators:
 * `template: ref` points at a .dotx/.potx/.xltx or any .docx/.pptx/.xlsx the
 * chat can read. Word takes the template's whole style sheet (`externalStyles`:
 * headings, body, tables, spacing); decks and workbooks take its theme — fonts
 * and the accent / text / background colors — because pptxgenjs and ExcelJS
 * cannot import masters or cell styles. Content always comes from the spec.
 */

import { readFile } from "node:fs/promises";

import { OoxmlPackage } from "./ooxml-package.js";

export interface TemplateTheme {
  headingFont?: string;
  bodyFont?: string;
  /** Hex without `#`. */
  accent?: string;
  accentSecondary?: string;
  text?: string;
  background?: string;
}

export interface TemplateParts {
  theme: TemplateTheme;
  /** word/styles.xml of a Word template. */
  wordStyles?: string;
}

const TEMPLATE_EXT = /\.(docx|dotx|docm|dotm|pptx|potx|pptm|potm|xlsx|xltx|xlsm|xltm)$/i;

export function isTemplatePath(file: string): boolean {
  return TEMPLATE_EXT.test(file);
}

function color(block: string | undefined): string | undefined {
  if (!block) return undefined;
  return (
    /<a:srgbClr val="([0-9A-Fa-f]{6})"/.exec(block)?.[1]?.toUpperCase() ??
    /<a:sysClr[^>]*lastClr="([0-9A-Fa-f]{6})"/.exec(block)?.[1]?.toUpperCase()
  );
}

/** The twelve slots of a theme's color scheme (`<a:clrScheme>`), in schema order. */
export const THEME_COLOR_SLOTS = [
  "dk1",
  "lt1",
  "dk2",
  "lt2",
  "accent1",
  "accent2",
  "accent3",
  "accent4",
  "accent5",
  "accent6",
  "hlink",
  "folHlink"
] as const;
export type ThemeColorSlot = (typeof THEME_COLOR_SLOTS)[number];

/** What a font element states about its family class: `pitchFamily` (a byte) and `panose` (ten bytes in hex). */
export interface FontClassHints {
  pitchFamily?: number;
  panose?: string;
}

export interface ThemeScheme {
  /** `<a:theme name>`. */
  name?: string;
  /** Hex without `#`, per slot the theme declares. */
  colors: Partial<Record<ThemeColorSlot, string>>;
  headingFont?: string;
  bodyFont?: string;
  headingHints?: FontClassHints;
  bodyHints?: FontClassHints;
}

const themeSlot = (xml: string, name: string): string | undefined =>
  new RegExp(`<a:${name}>([\\s\\S]*?)</a:${name}>`).exec(xml)?.[1];

/** A theme part's whole color scheme and its major / minor Latin fonts. */
export function parseThemeScheme(xml: string): ThemeScheme {
  const latin = (kind: "majorFont" | "minorFont") =>
    /<a:latin typeface="([^"]+)"/.exec(themeSlot(xml, kind) ?? "")?.[1];
  const hints = (kind: "majorFont" | "minorFont"): FontClassHints | undefined => {
    const tag = /<a:latin\b[^>]*>/.exec(themeSlot(xml, kind) ?? "")?.[0] ?? "";
    const pitch = /\bpitchFamily="(\d+)"/.exec(tag)?.[1];
    const panose = /\bpanose="([0-9A-Fa-f]{20})"/.exec(tag)?.[1];
    return pitch || panose
      ? { ...(pitch ? { pitchFamily: Number(pitch) } : {}), ...(panose ? { panose } : {}) }
      : undefined;
  };
  const colors: ThemeScheme["colors"] = {};
  for (const slot of THEME_COLOR_SLOTS) {
    const value = color(themeSlot(xml, slot));
    if (value) colors[slot] = value;
  }
  const name = /<a:theme\b[^>]*\bname="([^"]*)"/.exec(xml)?.[1];
  const headingFont = latin("majorFont");
  const bodyFont = latin("minorFont");
  const headingHints = hints("majorFont");
  const bodyHints = hints("minorFont");
  return {
    ...(name ? { name } : {}),
    colors,
    ...(headingFont ? { headingFont } : {}),
    ...(bodyFont ? { bodyFont } : {}),
    ...(headingHints ? { headingHints } : {}),
    ...(bodyHints ? { bodyHints } : {})
  };
}

export function parseThemeXml(xml: string): TemplateTheme {
  const { colors, headingFont, bodyFont } = parseThemeScheme(xml);
  const theme: TemplateTheme = {};
  if (headingFont) theme.headingFont = headingFont;
  if (bodyFont) theme.bodyFont = bodyFont;
  if (colors.accent1) theme.accent = colors.accent1;
  if (colors.accent2) theme.accentSecondary = colors.accent2;
  if (colors.dk1) theme.text = colors.dk1;
  if (colors.lt1) theme.background = colors.lt1;
  return theme;
}

export async function readTemplateParts(abs: string): Promise<TemplateParts> {
  const pkg = await OoxmlPackage.open(new Uint8Array(await readFile(abs)));
  const themePart =
    pkg.names().find((n) => /^(ppt|word|xl)\/theme\/theme1\.xml$/.test(n)) ??
    pkg.names().find((n) => /\/theme\/theme\d+\.xml$/.test(n));
  const theme = themePart ? parseThemeXml(pkg.text(themePart) ?? "") : {};
  const wordStyles = pkg.text("word/styles.xml") ?? undefined;
  return { theme, ...(wordStyles ? { wordStyles } : {}) };
}
