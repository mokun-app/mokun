import { cssColor, type ColorTokens, type Rgba } from "./colors.js";
import { cssPaint } from "./fill.js";
import { EMU_PER_PT, HUNDREDTHS, LINE_ADVANCE, fmt, pxText } from "./units.js";
import type { BulletProps, FontRef, GenericFamily, ParaProps, RunProps } from "./text-model.js";

/**
 * CSS for character and paragraph properties: sizes on the canvas scale,
 * theme fonts as the design system's font variables, list markers.
 */

/**
 * The size text has when no level states one: PowerPoint's 18 pt default.
 * @provenance external
 */
export const DEFAULT_SIZE = 1800;

/** The theme's major (headings) and minor (body) Latin fonts. */
export interface ThemeFonts {
  major?: FontRef;
  minor?: FontRef;
}

export interface TextStyleEnv {
  /** Pixels per EMU. */
  k: number;
  tokens: ColorTokens;
  themeFonts: ThemeFonts;
  fonts?: { display?: string; body?: string };
}

/** Font size in canvas pixels of a size in hundredths of a point. */
export const sizePx = (size: number, k: number): number => (size / HUNDREDTHS) * EMU_PER_PT * k;

const sameFont = (a: string | undefined, b: string | undefined): boolean =>
  a !== undefined && b !== undefined && a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * A `font-family` value that always ends in a generic family: the design
 * system's variable (with the name and generic as its fallback) where the theme
 * font is the system's, else the quoted name. The generic comes from the font's
 * `pitchFamily`, sans-serif without one.
 */
export function fontFamily(font: FontRef, env: TextStyleEnv): string {
  const resolved = font.typeface.startsWith("+mj-")
    ? env.themeFonts.major
    : font.typeface.startsWith("+mn-")
      ? env.themeFonts.minor
      : font;
  if (!resolved) return "inherit";
  const generic: GenericFamily = resolved.family ?? font.family ?? "sans-serif";
  const stack = `'${resolved.typeface.replace(/['"\\]/g, "")}', ${generic}`;
  if (sameFont(resolved.typeface, env.fonts?.display)) return `var(--font-display, ${stack})`;
  if (sameFont(resolved.typeface, env.fonts?.body)) return `var(--font-body, ${stack})`;
  return stack;
}

const sameColor = (a: Rgba | undefined, b: Rgba | undefined): boolean =>
  a === b || (a !== undefined && b !== undefined && a.hex === b.hex && a.alpha === b.alpha);

/** A gradient fill of text: painted as the element's background and clipped to the glyphs. */
function gradientDeclarations(gradient: RunProps["gradient"], env: TextStyleEnv): string[] {
  const css = gradient ? cssPaint(gradient, env.tokens) : undefined;
  return css
    ? [
        `background-image:${css}`,
        "-webkit-background-clip:text",
        "background-clip:text",
        "-webkit-text-fill-color:transparent"
      ]
    : ["background-image:none", "-webkit-text-fill-color:currentcolor"];
}

const sameFontRef = (a: FontRef, b: FontRef | undefined): boolean =>
  b !== undefined && a.typeface === b.typeface && a.family === b.family;

/**
 * Declarations of a run's properties. With a `base`, only what differs from it
 * is written (a run inside a paragraph that already states the rest).
 */
export function runDeclarations(props: RunProps, env: TextStyleEnv, base?: RunProps): string[] {
  const out: string[] = [];
  const changed = <K extends keyof RunProps>(key: K): boolean =>
    props[key] !== undefined && (base === undefined || props[key] !== base[key]);
  if (changed("size")) out.push(`font-size:${pxText(sizePx(props.size!, env.k))}`);
  if (props.font && !sameFontRef(props.font, base?.font)) {
    out.push(`font-family:${fontFamily(props.font, env)}`);
  }
  if (changed("bold") && (props.bold || base?.bold))
    out.push(`font-weight:${props.bold ? 700 : 400}`);
  if (changed("italic") && (props.italic || base?.italic))
    out.push(`font-style:${props.italic ? "italic" : "normal"}`);
  if (props.color && !sameColor(props.color, base?.color))
    out.push(`color:${cssColor(props.color, env.tokens)}`);
  if (props.gradient !== undefined && props.gradient !== (base?.gradient ?? null)) {
    out.push(...gradientDeclarations(props.gradient, env));
  }
  const lines = [props.underline ? "underline" : "", props.strike ? "line-through" : ""].filter(
    Boolean
  );
  const baseLines = base ? [base.underline, base.strike] : [];
  if (
    lines.length > 0 &&
    (!base || props.underline !== baseLines[0] || props.strike !== baseLines[1])
  ) {
    out.push(`text-decoration:${lines.join(" ")}`);
  } else if (lines.length === 0 && (baseLines[0] || baseLines[1])) out.push("text-decoration:none");
  if (changed("cap") && props.cap === "all") out.push("text-transform:uppercase");
  else if (changed("cap") && props.cap === "small") out.push("font-variant:small-caps");
  else if (changed("cap") && base?.cap) out.push("text-transform:none;font-variant:normal");
  if (changed("baseline") && props.baseline)
    out.push(`vertical-align:${props.baseline > 0 ? "super" : "sub"}`);
  if (changed("spacing"))
    out.push(`letter-spacing:${pxText(((props.spacing ?? 0) / HUNDREDTHS) * EMU_PER_PT * env.k)}`);
  return out;
}

const ALIGN: Readonly<Record<NonNullable<ParaProps["align"]>, string>> = {
  l: "left",
  ctr: "center",
  r: "right",
  just: "justify",
  dist: "justify"
};

/** Length of a spacing property in pixels, for text of `fontPx`. */
function spacingPx(spacing: ParaProps["spaceBefore"], fontPx: number, k: number): number {
  if (!spacing) return 0;
  if (spacing.pts !== undefined) return (spacing.pts / HUNDREDTHS) * EMU_PER_PT * k;
  return (spacing.pct ?? 0) * LINE_ADVANCE * fontPx;
}

/** Block declarations of a paragraph (alignment, line height, indents, spacing). */
export function paragraphDeclarations(
  props: ParaProps,
  env: TextStyleEnv,
  options: { first: boolean; bulleted: boolean }
): string[] {
  const fontPx = sizePx(props.run?.size ?? DEFAULT_SIZE, env.k);
  const line = props.lineSpacing;
  const out = [
    "margin:0",
    `text-align:${ALIGN[props.align ?? "l"]}`,
    line?.pts !== undefined
      ? `line-height:${pxText(sizePx(line.pts, env.k))}`
      : `line-height:${fmt((line?.pct ?? 1) * LINE_ADVANCE)}`
  ];
  const before = options.first ? 0 : spacingPx(props.spaceBefore, fontPx, env.k);
  const after = spacingPx(props.spaceAfter, fontPx, env.k);
  if (before > 0) out.push(`margin-top:${pxText(before)}`);
  if (after > 0) out.push(`margin-bottom:${pxText(after)}`);
  if (!options.bulleted) {
    if (props.marginLeft) out.push(`padding-left:${pxText(props.marginLeft * env.k)}`);
    if (props.indent) out.push(`text-indent:${pxText(props.indent * env.k)}`);
  }
  if (props.rtl) out.push("direction:rtl");
  if (props.align === "dist") out.push("text-align-last:justify");
  return out;
}

/** Characters a symbol font draws for the code points PowerPoint's bullet lists store. */
const SYMBOL_BULLETS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  wingdings: { "§": "▪", ü: "✓", Ø: "➢", q: "❑", v: "❖", n: "■", l: "●", o: "□" },
  symbol: { "·": "•" }
};

/** `disc` / `circle` / `square` for the plain bullets the editable export reads, else the character as a string. */
export function bulletStyleType(bullet: BulletProps): string {
  const raw = bullet.char ?? "•";
  const font = (bullet.font ?? "").toLowerCase();
  const char = SYMBOL_BULLETS[font]?.[raw] ?? raw;
  if (["•", "●", "·"].includes(char)) return "disc";
  if (["o", "○", "◦"].includes(char)) return "circle";
  if (["▪", "■", "◾"].includes(char)) return "square";
  return `'${char.replace(/['"\\]/g, "")} '`;
}

const NUMBER_STYLES: Readonly<Record<string, string>> = {
  arabic: "decimal",
  alphaLc: "lower-alpha",
  alphaUc: "upper-alpha",
  romanLc: "lower-roman",
  romanUc: "upper-roman"
};

/** `list-style-type` of an auto-numbered paragraph and whether the scheme's punctuation is lost. */
export function numberStyleType(scheme: string | undefined): { type: string; exact: boolean } {
  const name = Object.keys(NUMBER_STYLES).find((prefix) => scheme?.startsWith(prefix));
  return {
    type: name ? NUMBER_STYLES[name]! : "decimal",
    exact: scheme === undefined || /Period$/.test(scheme) || /Plain$/.test(scheme)
  };
}
