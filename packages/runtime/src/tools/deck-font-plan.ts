/**
 * Which font file each regular / bold / italic / bold italic slot of a deck's
 * typefaces embeds. PowerPoint distinguishes those four slots per typeface; a
 * page distinguishes every CSS weight, so each slot takes the face the browser
 * picked for the weight the deck uses most in it (CSS font matching, then the
 * unicode-range subset that covers most of that text). Pure: the page's faces
 * come from `deck-font-faces-script.ts`, the runs from `deck-slide-text-script.ts`.
 */

import type { DeckSlideText } from "./deck-slide-text-script.js";

export interface DeckFontFace {
  family: string;
  style: "normal" | "italic" | "oblique";
  weightMin: number;
  weightMax: number;
  /** Code point ranges the face covers (`unicode-range`). */
  ranges: Array<[number, number]>;
  urls: Array<{ url: string; format: string }>;
  /** The browser loaded the face while rendering the deck. */
  loaded: boolean;
}

/** The runs of one family in one slot, by weight and code point. */
export interface SlotUsage {
  family: string;
  bold: boolean;
  italic: boolean;
  weights: Map<number, number>;
  codePoints: Map<number, number>;
}

export interface SlotPlan {
  family: string;
  bold: boolean;
  italic: boolean;
  /** The CSS weight the slot shows: the instance to take from a variable file. */
  weight: number;
  /** The loaded subset faces of the matched variant, best coverage first. */
  faces: DeckFontFace[];
  characters: number;
  /** The code points the slot's text uses that some loaded face's unicode-range reaches: what the embedded file has to cover. */
  codePoints: number[];
}

export interface FontPlan {
  slots: SlotPlan[];
  /** Families whose matched face the browser did not load (blocked, missing, failed). */
  unloaded: string[];
  /** Families whose slot shows several weights PowerPoint cannot tell apart. */
  mergedWeights: string[];
}

/**
 * From this CSS weight on PowerPoint's bold slot stands in (the text script's own bold cut).
 * @provenance contract
 */
export const BOLD_WEIGHT = 600;
// @provenance contract
const REGULAR_WEIGHT = 400;
// @provenance contract
const BOLD_SLOT_WEIGHT = 700;

/** The text runs of the slides grouped by family (case-insensitive) and slot. */
export function collectSlotUsage(slides: ReadonlyArray<DeckSlideText | null>): SlotUsage[] {
  const usage = new Map<string, SlotUsage>();
  for (const slide of slides) {
    if (!slide || slide.failed) continue;
    for (const box of slide.boxes) {
      for (const paragraph of box.paragraphs) {
        for (const run of paragraph.runs) {
          const key = `${run.font.toLowerCase()}|${run.bold}|${run.italic}`;
          let slot = usage.get(key);
          if (!slot) {
            slot = {
              family: run.font,
              bold: run.bold,
              italic: run.italic,
              weights: new Map(),
              codePoints: new Map()
            };
            usage.set(key, slot);
          }
          const weight = run.weight ?? (run.bold ? BOLD_SLOT_WEIGHT : REGULAR_WEIGHT);
          for (const char of run.text) {
            const codePoint = char.codePointAt(0)!;
            if (/[\s\p{C}]/u.test(char)) continue;
            slot.weights.set(weight, (slot.weights.get(weight) ?? 0) + 1);
            slot.codePoints.set(codePoint, (slot.codePoints.get(codePoint) ?? 0) + 1);
          }
        }
      }
    }
  }
  return [...usage.values()].filter((slot) => slot.codePoints.size > 0);
}

interface Variant {
  style: DeckFontFace["style"];
  min: number;
  max: number;
  faces: DeckFontFace[];
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

function variantsOf(faces: readonly DeckFontFace[]): Variant[] {
  const byKey = new Map<string, Variant>();
  for (const face of faces) {
    const key = `${face.style}|${face.weightMin}|${face.weightMax}`;
    const variant = byKey.get(key) ?? {
      style: face.style,
      min: face.weightMin,
      max: face.weightMax,
      faces: []
    };
    variant.faces.push(face);
    byKey.set(key, variant);
  }
  return [...byKey.values()];
}

/** The variant CSS font matching (weight step of the Fonts spec) takes for `weight` among one style's variants. */
function variantByWeight(pool: readonly Variant[], weight: number): Variant | null {
  const containing = pool
    .filter((variant) => variant.min <= weight && weight <= variant.max)
    .sort((a, b) => a.max - a.min - (b.max - b.min));
  if (containing[0]) return containing[0];
  const below = pool.filter((variant) => variant.max < weight).sort((a, b) => b.max - a.max);
  const above = pool.filter((variant) => variant.min > weight).sort((a, b) => a.min - b.min);
  let order: Variant[];
  if (weight < REGULAR_WEIGHT) order = [...below, ...above];
  else if (weight > 500) order = [...above, ...below];
  else {
    const nearAbove = weight === 500 ? [] : above.filter((variant) => variant.min <= 500);
    order = [...nearAbove, ...below, ...above.filter((variant) => !nearAbove.includes(variant))];
  }
  return order[0] ?? null;
}

function matchVariant(
  variants: readonly Variant[],
  weight: number,
  italic: boolean
): Variant | null {
  const styles = italic ? ["italic", "oblique", "normal"] : ["normal", "oblique", "italic"];
  for (const style of styles) {
    const pool = variants.filter((variant) => variant.style === style);
    const match = variantByWeight(pool, weight);
    if (match) return match;
  }
  return null;
}

function coverage(face: DeckFontFace, codePoints: ReadonlyMap<number, number>): number {
  let covered = 0;
  for (const [codePoint, count] of codePoints) {
    if (face.ranges.some(([low, high]) => codePoint >= low && codePoint <= high)) covered += count;
  }
  return covered;
}

/** The weight a slot shows most; a tie goes to the one nearest the slot's own weight. */
function dominantWeight(weights: ReadonlyMap<number, number>, bold: boolean): number {
  const home = bold ? BOLD_SLOT_WEIGHT : REGULAR_WEIGHT;
  return [...weights.entries()].sort(
    (a, b) => b[1] - a[1] || Math.abs(a[0] - home) - Math.abs(b[0] - home)
  )[0]![0];
}

export function planFonts(usage: readonly SlotUsage[], faces: readonly DeckFontFace[]): FontPlan {
  const slots: SlotPlan[] = [];
  const unloaded = new Set<string>();
  const merged = new Set<string>();
  for (const slot of usage) {
    const ownFaces = faces.filter(
      (face) => face.family.toLowerCase() === slot.family.toLowerCase()
    );
    if (ownFaces.length === 0) continue;
    const variants = variantsOf(ownFaces);
    const matched = new Set<string>();
    for (const weight of slot.weights.keys()) {
      const variant = matchVariant(variants, weight, slot.italic);
      if (variant)
        matched.add(
          `${variant.style}|${variant.min}|${variant.max}|${clamp(weight, variant.min, variant.max)}`
        );
    }
    if (matched.size > 1) merged.add(slot.family);
    const weight = dominantWeight(slot.weights, slot.bold);
    const variant = matchVariant(variants, weight, slot.italic);
    if (!variant) continue;
    const effective = clamp(weight, variant.min, variant.max);
    // A face the browser had to embolden or slant itself is synthesized by PowerPoint the same way.
    if (slot.bold && effective < BOLD_WEIGHT) continue;
    if (slot.italic && variant.style === "normal") continue;
    const loaded = variant.faces
      .filter((face) => face.loaded)
      .sort((a, b) => coverage(b, slot.codePoints) - coverage(a, slot.codePoints));
    if (loaded.length === 0) {
      unloaded.add(slot.family);
      continue;
    }
    let characters = 0;
    for (const count of slot.codePoints.values()) characters += count;
    slots.push({
      family: slot.family,
      bold: slot.bold,
      italic: slot.italic,
      weight: effective,
      faces: loaded,
      characters,
      codePoints: [...slot.codePoints.keys()].filter((codePoint) =>
        loaded.some((face) =>
          face.ranges.some(([low, high]) => codePoint >= low && codePoint <= high)
        )
      )
    });
  }
  slots.sort((a, b) => b.characters - a.characters);
  return { slots, unloaded: [...unloaded], mergedWeights: [...merged] };
}
