/**
 * Wire readers and value helpers of the Design tab's Edit mode and Tweaks
 * (`getDesignPageTokens`, `browserPanePick` purpose `edit`): a page's design
 * tokens, a picked element's text and style, and the slider / color-input
 * conversions. Pure and tolerant — the runtime owns every rule.
 */

import { isRecord } from "./is-record.js";
import { readDesignPinAnchor, type DesignPinAnchor } from "./design-catalog.js";
import { readTextRuns } from "./design-text-runs.js";

const str = (value: unknown): string => (typeof value === "string" ? value : "");

/** A design token of a page (`getDesignPageTokens`): a `:root` custom property. */
export interface DesignTokenView {
  name: string;
  value: string;
  kind: "color" | "length" | "number" | "text";
  edited?: true;
}

export function readDesignTokens(value: unknown): DesignTokenView[] {
  const list = isRecord(value) && Array.isArray(value.tokens) ? value.tokens : [];
  return list.flatMap((entry) => {
    if (!isRecord(entry) || !str(entry.name).startsWith("--") || typeof entry.value !== "string") {
      return [];
    }
    const kind =
      entry.kind === "color" || entry.kind === "length" || entry.kind === "number"
        ? entry.kind
        : "text";
    return [
      {
        name: str(entry.name),
        value: entry.value,
        kind,
        ...(entry.edited === true ? { edited: true as const } : {})
      }
    ];
  });
}

/**
 * The element Edit mode works on: its anchor, its own text (text-only elements) or its text runs (an element
 * with only inline children: one string per run, in document order) and computed style.
 */
export interface DesignEditTargetView {
  anchor: DesignPinAnchor;
  text?: string;
  runs?: string[];
  style: Record<string, string>;
  /** The element is an image (or a picture holding one): the page agent's facts of it. */
  image?: DesignEditImageView;
}

/** The facts the page agent reports of a picked image; the runtime's `image` / `attribute` / `object-fit` edits address `selector`. */
export interface DesignEditImageView {
  selector: string;
  src: string;
  /** Absent when the image has no `alt` attribute; empty when it is marked decorative. */
  alt?: string;
  /** Computed `object-fit` (`fill` when none is set). */
  objectFit: string;
}

export function readDesignEditTarget(value: unknown): DesignEditTargetView | null {
  const anchor = isRecord(value) ? readDesignPinAnchor(value.anchor) : null;
  if (!anchor || !isRecord(value)) return null;
  const element = isRecord(value.element) ? value.element : {};
  const style = isRecord(element.style)
    ? Object.fromEntries(
        Object.entries(element.style).filter(
          (entry): entry is [string, string] => typeof entry[1] === "string"
        )
      )
    : {};
  const runs = readTextRuns(element.runs);
  return {
    anchor,
    ...(str(element.text) ? { text: str(element.text) } : {}),
    ...(runs ? { runs } : {}),
    style
  };
}

/** A number with its unit; the slider spans 0 to three times the declared value (Swift `DesignTokenNumber`). */
export function designTokenNumber(css: string): {
  number: number;
  unit: string;
  max: number;
  with: (value: number) => string;
} {
  const match = /^\s*(-?\d*\.?\d+)\s*([a-z%]*)\s*$/i.exec(css);
  const number = match ? Number(match[1]) : 0;
  const unit = match ? match[2]! : "";
  const fine = unit === "" || unit === "rem" || unit === "em";
  return {
    number,
    unit,
    max: Math.max(Math.abs(number) * 3, 1),
    with: (value) => `${fine ? Math.round(value * 100) / 100 : Math.round(value)}${unit}`
  };
}

/** The font sizes the Edit field accepts (px). */
export const FONT_SIZE_RANGE = { min: 6, max: 200 } as const;

/** Typed text → a font size in px, or null while it is empty, no number or out of range (typing passes through such states). */
export function fontSizeFromText(text: string): number | null {
  if (text.trim() === "") return null;
  const value = Number(text);
  return Number.isFinite(value) && value >= FONT_SIZE_RANGE.min && value <= FONT_SIZE_RANGE.max
    ? value
    : null;
}

/** `rgb()` / `rgba()` / hex → `#rrggbb` for a color input; null for anything else. */
export function cssColorToHex(css: string): string | null {
  const value = css.trim();
  if (/^#[0-9a-f]{6}$/i.test(value)) return value.toLowerCase();
  if (/^#[0-9a-f]{3}$/i.test(value)) {
    return `#${[...value.slice(1)].map((digit) => digit + digit).join("")}`.toLowerCase();
  }
  const rgb = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i.exec(value);
  if (!rgb) return null;
  return `#${[rgb[1], rgb[2], rgb[3]]
    .map((channel) => Math.min(255, Number(channel)).toString(16).padStart(2, "0"))
    .join("")}`;
}

/** A computed color with no opacity (`transparent`, `rgba(0, 0, 0, 0)`): a color input cannot show it. */
export function isTransparentColor(css: string): boolean {
  const value = css.trim().toLowerCase();
  if (value === "transparent") return true;
  const inner = /^rgba?\(([^)]*)\)$/.exec(value)?.[1];
  const alpha = inner?.split(/[\s,/]+/).filter(Boolean)[3];
  return alpha !== undefined && Number.parseFloat(alpha) === 0;
}

/** A color input needs a hex value even for a color it cannot read (black, like the native default). */
export function colorInputValue(css: string): string {
  return cssColorToHex(css) ?? "#000000";
}
