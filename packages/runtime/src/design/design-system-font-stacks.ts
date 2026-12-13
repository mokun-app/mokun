import type { GenericFamily } from "./office-slide-html/text-model.js";
import { cssQuoted } from "./design-system-tokens.js";

/**
 * The stack half of the design-system font owner (`design-system-fonts.ts`):
 * which families a font stack names, how a stack is written (every family
 * quoted, a metric-compatible open counterpart right after a proprietary
 * family, the generic family last) and how a family that has no file is
 * referenced as an installed font (`@font-face` with `src: local()`).
 */

export type { GenericFamily };

const GENERIC_FAMILIES = new Set([
  "serif",
  "sans-serif",
  "monospace",
  "cursive",
  "fantasy",
  "system-ui",
  "ui-serif",
  "ui-sans-serif",
  "ui-monospace",
  "ui-rounded",
  "emoji",
  "math",
  "fangsong",
  "-apple-system",
  "blinkmacsystemfont",
  "inherit",
  "initial"
]);

/**
 * Proprietary families and the open family on Google Fonts that is published
 * metric-compatible with each (same advance widths, so a page lays out the
 * same with either), by lower-cased name. A family without a published
 * counterpart is not listed: no substitute is guessed.
 * @provenance external
 */
const METRIC_COMPATIBLE_FONTS: Readonly<Record<string, string>> = {
  calibri: "Carlito",
  cambria: "Caladea",
  arial: "Arimo",
  "times new roman": "Tinos",
  "courier new": "Cousine"
};

/** The open family that stands in for a proprietary one, if one is published. */
export const metricSubstitute = (family: string): string | undefined =>
  METRIC_COMPATIBLE_FONTS[family.trim().toLowerCase()];

const sameFamily = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

const unquoted = (value: string): string =>
  value
    .trim()
    .replace(/^(['"])(.*)\1$/, "$2")
    .trim();

/** The non-generic families of a font stack, in order; a name that is not plain text is left out. */
export function stackFamilies(stack: string): string[] {
  return stack.split(",").flatMap((part) => {
    const family = unquoted(part);
    return family &&
      !GENERIC_FAMILIES.has(family.toLowerCase()) &&
      /^[\p{L}\p{N} _-]+$/u.test(family)
      ? [family]
      : [];
  });
}

/**
 * A `font-family` stack: each family quoted, the open counterpart of a
 * proprietary one right after it, the generic family last.
 */
export function designFontStack(families: readonly string[], generic: GenericFamily): string {
  const names: string[] = [];
  const add = (family: string): void => {
    if (!names.some((name) => sameFamily(name, family))) names.push(family);
  };
  for (const family of families) {
    add(family);
    const substitute = metricSubstitute(family);
    if (substitute) add(substitute);
  }
  return [...names.map(cssQuoted), generic].join(", ");
}

/** Style name, weight and face names of the four faces a family is installed as. */
const LOCAL_FACES = [
  { style: "normal", weight: 400, names: ["", " Regular", "-Regular"] },
  { style: "normal", weight: 700, names: [" Bold", "-Bold"] },
  { style: "italic", weight: 400, names: [" Italic", "-Italic"] },
  { style: "italic", weight: 700, names: [" Bold Italic", "-BoldItalic"] }
] as const;

/**
 * `@font-face` rules that name an installed family, regular / bold / italic /
 * bold italic, by its full and PostScript face names: a machine that has the
 * font shows it, one that has not falls on to the next family of the stack.
 * No file is copied, so a proprietary font brings no licence question.
 */
export function localFontFaces(family: string): string {
  return LOCAL_FACES.map(({ style, weight, names }) => {
    const sources = names.map((suffix) => `local(${cssQuoted(`${family}${suffix}`)})`);
    return `@font-face{font-family:${cssQuoted(family)};font-style:${style};font-weight:${weight};src:${sources.join(",")}}`;
  }).join("\n");
}

/** Whether the stylesheet already references `family` as an installed font. */
export const hasLocalFontFace = (css: string, family: string): boolean =>
  css.includes(`font-family:${cssQuoted(family)};font-style:normal;font-weight:400;src:local(`);
