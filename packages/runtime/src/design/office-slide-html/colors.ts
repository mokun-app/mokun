import type { ThemeScheme } from "../../tools/office-edit/template-theme.js";
import {
  applyColorOps,
  rgbOf,
  schemeHex,
  systemHex,
  type ColorMap,
  type ColorOp
} from "../design-system-office-color.js";
import { FRACTION_UNIT } from "./units.js";
import { attr, childElements, localName, type XmlElement } from "./xml.js";

/**
 * DrawingML colors as CSS. A color is resolved with the part's color map into
 * the theme scheme (`design-system-office-color.ts`), its alpha read apart, and
 * written as `var(--token)` when it equals a design-system color token, else as
 * hex / rgba.
 */

export interface Rgba {
  /** `RRGGBB`, upper case. */
  hex: string;
  alpha: number;
}

/** What colors resolve against: the theme, the effective color map and the style's `phClr`. */
export interface ColorScope {
  scheme: ThemeScheme;
  map: ColorMap;
  /** `schemeClr val="phClr"`: the color a style reference supplies. */
  placeholder?: Rgba;
}

export interface ColorTokens {
  /** `RRGGBB` → token name, the first token of a value wins. */
  byHex: ReadonlyMap<string, string>;
}

const COLOR_ELEMENTS = new Set(["srgbClr", "schemeClr", "sysClr", "prstClr"]);
/** Preset color names (`prstClr`) PowerPoint writes; the rest are not resolved. */
const PRESET_COLORS: Readonly<Record<string, string>> = {
  black: "000000",
  white: "FFFFFF",
  red: "FF0000",
  green: "008000",
  blue: "0000FF",
  yellow: "FFFF00",
  gray: "808080",
  grey: "808080",
  orange: "FFA500"
};

/** The tokens whose value is one plain hex color. */
export function colorTokens(tokens: ReadonlyArray<{ name: string; value: string }>): ColorTokens {
  const byHex = new Map<string, string>();
  for (const { name, value } of tokens) {
    const match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value.trim());
    if (!match) continue;
    const digits = match[1]!;
    const hex = (
      digits.length === 3 ? [...digits].map((digit) => digit + digit).join("") : digits
    ).toUpperCase();
    if (!byHex.has(hex)) byHex.set(hex, name);
  }
  return { byHex };
}

/** The color element among an element's children (or the element itself). */
export function colorElement(element: XmlElement | undefined): XmlElement | undefined {
  if (!element) return undefined;
  if (COLOR_ELEMENTS.has(localName(element.name))) return element;
  return childElements(element).find((child) => COLOR_ELEMENTS.has(localName(child.name)));
}

function baseHex(element: XmlElement, scope: ColorScope): Rgba | null {
  const name = localName(element.name);
  const val = attr(element, "val") ?? "";
  if (name === "srgbClr")
    return /^[0-9a-f]{6}$/i.test(val) ? { hex: val.toUpperCase(), alpha: 1 } : null;
  if (name === "prstClr") {
    const hex = PRESET_COLORS[val];
    return hex ? { hex, alpha: 1 } : null;
  }
  if (name === "sysClr") {
    const hex = systemHex(attr(element, "lastClr"), val);
    return hex ? { hex, alpha: 1 } : null;
  }
  if (val === "phClr") return scope.placeholder ?? null;
  const hex = schemeHex(val, scope.scheme, scope.map);
  return hex ? { hex, alpha: 1 } : null;
}

/** The color a color element (or an element holding one) stands for, or null. */
export function readColor(element: XmlElement | undefined, scope: ColorScope): Rgba | null {
  const source = colorElement(element);
  if (!source) return null;
  const base = baseHex(source, scope);
  if (!base) return null;
  const ops: ColorOp[] = [];
  let alpha = base.alpha;
  for (const child of childElements(source)) {
    const name = localName(child.name);
    const val = Number(attr(child, "val")) / FRACTION_UNIT;
    if (!Number.isFinite(val)) continue;
    if (name === "alpha") alpha = val;
    else if (name === "alphaMod") alpha *= val;
    else ops.push({ name, val });
  }
  return { hex: applyColorOps(base.hex, ops), alpha: Math.min(1, Math.max(0, alpha)) };
}

const alphaText = (alpha: number): string => String(Math.round(alpha * 1000) / 1000);

/** A color as CSS: a token reference where a token holds the color, else hex / rgba. */
export function cssColor(color: Rgba, tokens: ColorTokens): string {
  const token = tokens.byHex.get(color.hex);
  if (color.alpha >= 1) return token ? `var(--${token})` : `#${color.hex.toLowerCase()}`;
  if (token) {
    return `color-mix(in srgb, var(--${token}) ${alphaText(color.alpha * 100)}%, transparent)`;
  }
  const [r, g, b] = rgbOf(color.hex);
  return `rgba(${r}, ${g}, ${b}, ${alphaText(color.alpha)})`;
}
