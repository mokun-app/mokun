/**
 * What an editable deck says once instead of on every slide: a logo, a header
 * label, a footer rule, a background picture that repeats become part of a
 * PowerPoint slide layout, so the user edits it in the master view. Layout
 * content paints above the slide background and below every slide shape, so a
 * part moves only when, on every slide it appears on, nothing that stays on the
 * slide is painted below it over the same area. Slides that share the same
 * moved parts and background share a layout. The plan is pure; the export
 * writes it (`artifact-export-pptx-editable.ts`).
 */

import { createHash } from "node:crypto";

import { framesOverlap } from "../deck/deck-stack-order.js";
import {
  partFrame,
  partPlaceholder,
  slidePartCard,
  type SlidePart
} from "./artifact-export-pptx-layers.js";
import { layerEmbedIdentity } from "./artifact-export-pptx-pictures.js";

/** A slide as the plan reads it: its background picture and its parts, bottom to top. */
export interface MasterSlide {
  image: Buffer;
  parts: readonly SlidePart[];
}

export interface MasterLayout {
  background?: Buffer;
  /** The parts every slide of this layout drops, in stack order. */
  parts: SlidePart[];
}

export interface MasterPlan {
  layouts: MasterLayout[];
  /** Per slide: its layout (none = a plain slide) and which of its parts moved there. */
  slides: Array<{ layout?: number; moved: boolean[] }>;
}

const digest = (data: string | Buffer): string => createHash("sha256").update(data).digest("hex");
const round2 = (value: number): number => Math.round(value * 100) / 100;

/** A number with the measurement noise of a scaled layout taken off. */
const rounded = (value: unknown): unknown => (typeof value === "number" ? round2(value) : value);

/** Identity of a part: a layer by what it embeds, says and opens and its rect, a text box or chart by everything but its paint position. */
function partIdentity(part: SlidePart): string {
  if ("layer" in part) {
    const { x, y, w, h, alt, decorative, link } = part.layer;
    const says = JSON.stringify([alt ?? "", decorative ?? false, link ?? null]);
    return `layer:${layerEmbedIdentity(part.layer)}:${says}:${[x, y, w, h].map(round2).join(",")}`;
  }
  const [kind, content] =
    "box" in part
      ? ["text", part.box]
      : "chart" in part
        ? ["chart", part.chart]
        : ["table", part.table];
  const text = JSON.stringify(content, (key, value: unknown) =>
    key === "paintKey" || key === "key" || key === "parent" ? undefined : rounded(value)
  );
  return `${kind}:${digest(text)}`;
}

const headId = (part: SlidePart): number | undefined => slidePartCard(part).id;
const parentOf = (part: SlidePart): number | undefined => slidePartCard(part).parent;

/** Per part, its identity with a count of the identical ones before it on the slide. */
function slideKeys(parts: readonly SlidePart[]): string[] {
  const seen = new Map<string, number>();
  return parts.map((part) => {
    const identity = partIdentity(part);
    const count = seen.get(identity) ?? 0;
    seen.set(identity, count + 1);
    return `${identity}#${count}`;
  });
}

/** A link's relationship belongs to the slide part that holds it, so a part that opens something stays on its slide. */
const hasLink = (part: SlidePart): boolean =>
  "layer" in part
    ? part.layer.link !== undefined
    : "box" in part &&
      part.box.paragraphs.some((paragraph) => paragraph.runs.some((run) => run.link));

/** A placeholder is the slide's own: it fills one of its layout's, so it never moves into a layout. */
const isPlaceholder = (part: SlidePart): boolean => partPlaceholder(part) !== undefined;

/**
 * Parts that stay on their slide: those of a card (a member, or a head with members: a group cannot lose a
 * member), those with a link, a placeholder, and a native chart or table (a layout holds pictures and text only).
 */
function cardParts(parts: readonly SlidePart[]): boolean[] {
  const heads = new Set(parts.flatMap((part) => parentOf(part) ?? []));
  return parts.map(
    (part) =>
      "chart" in part ||
      "table" in part ||
      parentOf(part) !== undefined ||
      heads.has(headId(part) ?? NaN) ||
      hasLink(part) ||
      isPlaceholder(part)
  );
}

/**
 * Which parts of the deck move into layouts: those on a majority of the slides
 * (two at least), where on each of them every part below that overlaps is a
 * moved part too (so the pair keeps its order inside the layout). One
 * occurrence that cannot move keeps the part on every slide.
 */
function movableKeys(stacks: ReadonlyArray<readonly SlidePart[]>, keys: string[][]): Set<string> {
  const slidesOf = new Map<string, number>();
  for (const slideKeys of keys) {
    for (const key of new Set(slideKeys)) slidesOf.set(key, (slidesOf.get(key) ?? 0) + 1);
  }
  const inCard = stacks.map(cardParts);
  // Deck chrome is what most slides carry; a part that merely repeats stays clickable on its slides.
  const movable = new Set(
    [...slidesOf].flatMap(([key, count]) => (count >= 2 && count * 2 > keys.length ? [key] : []))
  );
  for (let changed = true; changed;) {
    changed = false;
    stacks.forEach((parts, slide) => {
      parts.forEach((part, index) => {
        const key = keys[slide]![index]!;
        if (!movable.has(key)) return;
        const blocked =
          inCard[slide]![index]! ||
          parts.some(
            (below, at) =>
              at < index &&
              !movable.has(keys[slide]![at]!) &&
              framesOverlap(partFrame(below), partFrame(part))
          );
        if (blocked) {
          movable.delete(key);
          changed = true;
        }
      });
    });
  }
  return movable;
}

/** Layouts for the repeated parts and backgrounds of a deck, and what each slide drops into its layout. */
export function planMasters(slides: readonly MasterSlide[]): MasterPlan {
  const stacks = slides.map((slide) => slide.parts);
  const keys = stacks.map(slideKeys);
  const movable = movableKeys(stacks, keys);
  const backgrounds = slides.map((slide) => digest(slide.image));
  const sharedBackground = (hash: string) =>
    backgrounds.filter((other) => other === hash).length > 1;

  const layouts: MasterLayout[] = [];
  const layoutOf = new Map<string, number>();
  const plan: MasterPlan["slides"] = slides.map((slide, index) => {
    const moved = keys[index]!.map((key) => movable.has(key));
    const background = sharedBackground(backgrounds[index]!);
    if (!background && !moved.includes(true)) return { moved };
    const id = `${background ? backgrounds[index] : ""}|${keys[index]!.filter((_, at) => moved[at]).join("|")}`;
    let layout = layoutOf.get(id);
    if (layout === undefined) {
      layout = layouts.length;
      layoutOf.set(id, layout);
      layouts.push({
        ...(background ? { background: slide.image } : {}),
        parts: slide.parts.filter((_, at) => moved[at])
      });
    }
    return { layout, moved };
  });
  return { layouts, slides: plan };
}
