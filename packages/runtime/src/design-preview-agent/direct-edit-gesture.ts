/**
 * One gesture of direct manipulation in flight: what the press measured, what
 * each pointer movement makes of it, and what is drawn meanwhile. Pure over a
 * measured element; `direct-edit.ts` owns the events and the messages.
 */

import type { SpacingSide } from "../design/design-direct-edit.js";
import {
  MOVE_THRESHOLD,
  dropLine,
  dropTarget,
  resizeSize,
  sameRow,
  spacingValue,
  type Box,
  type Drop,
  type Part,
  type Sibling,
  type SpacingKind
} from "./direct-edit-geometry.js";
import type { Preview } from "./direct-edit-preview.js";

/** `x`, `y` where the pointer went down, `dx`, `dy` how far it has moved; `preview` the preview before the gesture. */
export type Drag = { x: number; y: number; dx: number; dy: number; preview: Preview } & (
  | {
      kind: "move";
      el: HTMLElement;
      siblings: Sibling[];
      index: number;
      box: Box;
      started: boolean;
      drop: Drop | null;
    }
  | {
      kind: "spacing";
      selector: string;
      spacing: SpacingKind;
      side: SpacingSide;
      start: number;
      value: number;
    }
  | {
      kind: "resize";
      selector: string;
      handle: "e" | "s" | "se";
      start: Box;
      /** Padding and border a content-box element adds to its CSS width / height. */
      extra: { x: number; y: number };
      width: number | null;
      height: number | null;
    }
  | { kind: "button"; id: string }
);

export const rectOf = (el: Element): Box => {
  const box = el.getBoundingClientRect();
  return { left: box.left, top: box.top, width: box.width, height: box.height };
};

/** Measure the element a press on part `id` works on; `selector` is the element's selector. */
export function beginDrag(
  win: Window,
  id: string,
  at: { x: number; y: number },
  target: { el: HTMLElement; selector: string },
  preview: Preview
): Drag {
  const base = { ...at, dx: 0, dy: 0, preview };
  const { el, selector } = target;
  const [group, what = ""] = id.split(":");
  const style = win.getComputedStyle(el);
  const px = (name: string): number => Number.parseFloat(style.getPropertyValue(name)) || 0;
  if (group === "align") return { ...base, kind: "button", id };
  if (group === "margin" || group === "padding") {
    const side = what as SpacingSide;
    const start = px(`${group}-${side}`);
    return { ...base, kind: "spacing", selector, spacing: group, side, start, value: start };
  }
  if (group === "resize") {
    const content = style.boxSizing === "content-box";
    const extra = {
      x: content
        ? px("padding-left") +
          px("padding-right") +
          px("border-left-width") +
          px("border-right-width")
        : 0,
      y: content
        ? px("padding-top") +
          px("padding-bottom") +
          px("border-top-width") +
          px("border-bottom-width")
        : 0
    };
    const handle = what as "e" | "s" | "se";
    return {
      ...base,
      kind: "resize",
      selector,
      handle,
      start: rectOf(el),
      extra,
      width: null,
      height: null
    };
  }
  const children = Array.from(el.parentElement?.children ?? []);
  const index = children.indexOf(el);
  return {
    ...base,
    kind: "move",
    el,
    index,
    siblings: children
      .map((child, at) => ({ index: at, box: rectOf(child) }))
      .filter(
        (sibling) => (sibling.box.width > 0 && sibling.box.height > 0) || sibling.index === index
      ),
    box: rectOf(el),
    started: false,
    drop: null
  };
}

/**
 * Take the pointer's movement into the gesture; the declarations to show now
 * (spacing, resize) come back, a reorder only moves its drop target.
 */
export function updateDrag(
  drag: Drag,
  pointer: { x: number; y: number }
): Record<string, string> | null {
  drag.dx = pointer.x - drag.x;
  drag.dy = pointer.y - drag.y;
  if (drag.kind === "move") {
    drag.started ||= Math.hypot(drag.dx, drag.dy) >= MOVE_THRESHOLD;
    drag.drop = drag.started ? dropTarget(drag.siblings, drag.index, pointer.x, pointer.y) : null;
  } else if (drag.kind === "spacing") {
    drag.value = spacingValue(drag.spacing, drag.side, drag.start, drag.dx, drag.dy);
    return { [`${drag.spacing}-${drag.side}`]: `${drag.value}px` };
  } else if (drag.kind === "resize") {
    const size = resizeSize(drag.handle, drag.start, drag.dx, drag.dy);
    drag.width = size.width;
    drag.height = size.height;
    return {
      ...(size.width !== null ? { width: `${Math.max(0, size.width - drag.extra.x)}px` } : {}),
      ...(size.height !== null ? { height: `${Math.max(0, size.height - drag.extra.y)}px` } : {})
    };
  }
  return null;
}

/** The sides a finished resize changed, as the CSS px of the element's own width / height. */
export function resizedSides(drag: Extract<Drag, { kind: "resize" }>): {
  width?: string;
  height?: string;
} {
  const css = (outer: number, extra: number): string => `${Math.max(0, outer - extra)}px`;
  return {
    ...(drag.width !== null && drag.width !== Math.round(drag.start.width)
      ? { width: css(drag.width, drag.extra.x) }
      : {}),
    ...(drag.height !== null && drag.height !== Math.round(drag.start.height)
      ? { height: css(drag.height, drag.extra.y) }
      : {})
  };
}

/** What is drawn for the gesture beside the handles: a value badge, or the ghost and the drop line of a reorder. */
export function gestureParts(drag: Drag, target: Box | null): Part[] {
  if ((drag.kind === "spacing" || drag.kind === "resize") && target) {
    const badge = (x: number, y: number, text: string): Part[] => [
      { id: "badge", x, y, w: 0, h: 0, shape: "badge", text }
    ];
    return drag.kind === "spacing"
      ? badge(target.left + target.width / 2 + 10, target.top - 26, `${drag.value}`)
      : badge(
          target.left + target.width + 10,
          target.top + target.height + 10,
          `${Math.round(target.width)} × ${Math.round(target.height)}`
        );
  }
  if (drag.kind !== "move" || !drag.started) return [];
  const { box } = drag;
  const parts: Part[] = [
    {
      id: "ghost",
      x: box.left + drag.dx,
      y: box.top + drag.dy,
      w: box.width,
      h: box.height,
      shape: "ghost"
    }
  ];
  const near = drag.drop && drag.siblings.find((sibling) => sibling.index === drag.drop!.index);
  if (near && drag.drop) parts.push(dropLine(near.box, drag.drop, sameRow(near.box, box)));
  return parts;
}
