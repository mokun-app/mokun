/**
 * What the selection bar and the page panel's element fields derive from the picked element: which
 * controls the element gets, whether its weight reads as bold, and how a colour names a page token.
 * Pure — the drafts live in `use-design-edit.ts`.
 */

import type { DesignEditTargetView } from "./design-edit.js";

/** An image gets the image controls, an element with text of its own (one string or inline runs) the text controls; any other one is a box. */
export type DesignElementKind = "text" | "box" | "image";

export function designElementKind(
  target: Pick<DesignEditTargetView, "text" | "runs" | "image">
): DesignElementKind {
  if (target.image !== undefined) return "image";
  return target.text !== undefined || target.runs !== undefined ? "text" : "box";
}

/** What the image kind adds to the bar and the panel: replace the file, how it fits its box, its alt text. */
export type ImageControl = "replace" | "fit" | "alt";

/** The `object-fit` values the fit menu writes: "Fill" covers the box, "Fit" shows the whole picture. */
export const IMAGE_FITS = { fill: "cover", fit: "contain" } as const;

/** One field of the edit view. */
export type EditControl =
  | "size"
  | "weight"
  | "alignment"
  | "color"
  | "background"
  | "padding"
  | "margin"
  | "radius"
  | "gap"
  | "layout";

/**
 * The panel's sections for an element: what each holds, in the order shown. "More options" is a
 * disclosure, closed until the user opens it.
 */
export interface EditGroups {
  image: readonly ImageControl[];
  text: readonly EditControl[];
  color: readonly EditControl[];
  spacing: readonly EditControl[];
  corners: readonly EditControl[];
  more: readonly EditControl[];
}

/**
 * The fields the edit view shows for an element kind, by section. An element with text sets its
 * text colour or its background; a box only its background; an image has no colour of its own.
 */
export function editGroups(kind: DesignElementKind): EditGroups {
  return {
    image: kind === "image" ? ["replace", "fit", "alt"] : [],
    text: kind === "text" ? ["size", "weight", "alignment"] : [],
    color: kind === "image" ? [] : [kind === "text" ? "color" : "background"],
    spacing: ["padding", "margin"],
    corners: ["radius"],
    more: ["gap", "layout"]
  };
}

/** The weights the Bold toggle writes. */
const BOLD_WEIGHT = "700";
const REGULAR_WEIGHT = "400";

/**
 * The first numeric weight that reads as bold (CSS "semi-bold" and above).
 * @provenance design
 */
const BOLD_FROM = 600;

/** Whether a computed `font-weight` reads as bold (`bold` or 600 and heavier). */
export function isBold(weight: string): boolean {
  const value = weight.trim().toLowerCase();
  if (value === "bold" || value === "bolder") return true;
  const number = Number(value);
  return Number.isFinite(number) && number >= BOLD_FROM;
}

/** The weight the Bold toggle writes from `weight`: regular when bold now, bold otherwise. */
export function toggledWeight(weight: string): string {
  return isBold(weight) ? REGULAR_WEIGHT : BOLD_WEIGHT;
}

const TOKEN_REFERENCE = /^var\(\s*(--[\w-]+)\s*\)$/;

/** The token a style value names (`var(--accent)`), or null for a plain colour. */
export function tokenReference(value: string): string | null {
  return TOKEN_REFERENCE.exec(value.trim())?.[1] ?? null;
}

/** The style value that uses a token. */
export function tokenValueRef(name: string): string {
  return `var(${name})`;
}

/** The token as a person reads it: `--accent-strong` is "accent strong". */
export function tokenLabel(name: string): string {
  return name.replace(/^--/, "").replace(/[-_]+/g, " ");
}
