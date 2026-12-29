/**
 * Reordering the slides of a deck page from the slide strip: slides are
 * siblings in the deck stage, so a move is the direct edit `reorder` on two
 * slide selectors (a selected block: one reorder that carries the others in `with`, so one undo
 * takes the whole move back). Delete and duplicate are the edit `slides` on the same selectors. Pure: no slide without a selector takes part, and a move
 * that leaves the order as it is asks for no write.
 */

import type { DirectEdit, SlideEdit } from "@mokun/runtime/design-preview-agent";
import type { DesignDeckSlide } from "./design-presenter.js";
import { isRecord } from "./is-record.js";

export type SlideDropPosition = "before" | "after";

type ReorderEdit = Extract<DirectEdit, { kind: "reorder" }>;

/** A slide the strip can move or drop on: it has a selector. */
export function isMovableSlide(slide: DesignDeckSlide | undefined): slide is DesignDeckSlide {
  return slide !== undefined && slide.selector !== "";
}

/**
 * Where a drop lands in its target row: before in the first half along the
 * list's axis, after in the second (the middle belongs to the second).
 */
export function dropPosition(offset: number, extent: number): SlideDropPosition {
  return extent > 0 && offset >= extent / 2 ? "after" : "before";
}

/**
 * The edit that puts `dragged` before / after `target` (slide indices); null
 * when either has no selector or the slide would stay where it is.
 */
export function reorderSlides(
  slides: readonly DesignDeckSlide[],
  dragged: number,
  target: number,
  position: SlideDropPosition
): ReorderEdit | null {
  const from = slides.find((slide) => slide.index === dragged);
  const to = slides.find((slide) => slide.index === target);
  if (!isMovableSlide(from) || !isMovableSlide(to) || from.index === to.index) return null;
  const landing = position === "before" ? to.index : to.index + 1;
  if (landing === from.index || landing === from.index + 1) return null;
  return { kind: "reorder", selector: from.selector, relativeTo: to.selector, position };
}

/** The key a slide's picture is cached under: its content hash, so moving a slide or editing another keeps it; without a hash, its place. */
export function slideThumbnailKey(slide: DesignDeckSlide): string {
  return slide.hash !== "" ? `h:${slide.hash}` : `i:${slide.index}`;
}

/** The `data:` URL of a `getDesignDeckThumbnail` answer; null when it carries no picture. */
export function readDeckThumbnail(result: unknown): string | null {
  if (!isRecord(result) || result.success !== true) return null;
  const jpeg = result.jpegBase64;
  return typeof jpeg === "string" && jpeg !== "" ? `data:image/jpeg;base64,${jpeg}` : null;
}

/** The edit that moves a slide one place up (-1) or down (+1); null at either end of the deck. */
export function moveSlide(
  slides: readonly DesignDeckSlide[],
  index: number,
  direction: -1 | 1
): ReorderEdit | null {
  return reorderSlides(slides, index, index + direction, direction < 0 ? "before" : "after");
}

/**
 * The edit that puts the `selected` slides (indices) as one block, in their own order, before /
 * after `target`; null when the target is in the block, a slide has no selector, or the deck would
 * keep its order.
 */
export function reorderBlock(
  slides: readonly DesignDeckSlide[],
  selected: ReadonlySet<number>,
  target: number,
  position: SlideDropPosition
): ReorderEdit | null {
  const moving = slides.filter((slide) => selected.has(slide.index));
  const to = slides.find((slide) => slide.index === target);
  const [first, ...rest] = moving;
  if (!first || !isMovableSlide(to) || selected.has(target) || !moving.every(isMovableSlide)) {
    return null;
  }
  const kept = slides.filter((slide) => !selected.has(slide.index));
  const at = kept.indexOf(to) + (position === "before" ? 0 : 1);
  const after = [...kept.slice(0, at), ...moving, ...kept.slice(at)];
  if (after.every((slide, place) => slide.index === place)) return null;
  return {
    kind: "reorder",
    selector: first.selector,
    relativeTo: to.selector,
    position,
    ...(rest.length > 0 ? { with: rest.map((slide) => slide.selector) } : {})
  };
}

/** A drag of `dragged`: the whole selection moves when the slide is one of several selected, else the slide alone. */
export function dragEdit(
  slides: readonly DesignDeckSlide[],
  selected: ReadonlySet<number>,
  dragged: number,
  target: number,
  position: SlideDropPosition
): ReorderEdit | null {
  return selected.size > 1 && selected.has(dragged)
    ? reorderBlock(slides, selected, target, position)
    : reorderSlides(slides, dragged, target, position);
}

/**
 * The selection after a click on slide `index`: with Cmd / Ctrl it toggles the slide, with Shift it
 * adds the range from the nearest selected one, otherwise the selection ends. Either modifier on an
 * empty selection starts from the `shown` slide.
 */
export function clickSelection(
  selected: ReadonlySet<number>,
  index: number,
  keys: { toggle: boolean; extend: boolean },
  shown: number | null
): Set<number> {
  if (!keys.toggle && !keys.extend) return new Set();
  const next = new Set(selected);
  if (next.size === 0 && shown !== null) next.add(shown);
  if (keys.extend && next.size > 0) {
    const anchor = [...next].reduce((best, at) =>
      Math.abs(at - index) < Math.abs(best - index) ? at : best
    );
    for (let at = Math.min(anchor, index); at <= Math.max(anchor, index); at += 1) next.add(at);
    return next;
  }
  if (!next.delete(index)) next.add(index);
  return next;
}

/** The slides a key or a row's menu on slide `index` takes: the selection when it is part of it. */
export function slideTargets(selected: ReadonlySet<number>, index: number): ReadonlySet<number> {
  return selected.has(index) ? selected : new Set([index]);
}

/** Delete or duplicate the `targets` (slide indices); null for a slide without a selector, or a delete that would leave none. */
export function slideChange(
  slides: readonly DesignDeckSlide[],
  targets: ReadonlySet<number>,
  action: SlideEdit["action"]
): SlideEdit | null {
  const taken = slides.filter((slide) => targets.has(slide.index));
  if (taken.length === 0 || !taken.every(isMovableSlide)) return null;
  if (action === "delete" && taken.length === slides.length) return null;
  return { kind: "slides", action, selectors: taken.map((slide) => slide.selector) };
}
