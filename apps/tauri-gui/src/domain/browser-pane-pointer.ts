/**
 * Pointer side of the browser pane: DOM buttons and modifiers as runtime
 * values, and the click count the page needs for double and triple clicks
 * (a pointer event's own `detail` is not reliable across webviews).
 */

import type { BrowserKeyModifier, BrowserPointerButton } from "./browser-pane.js";

export function pointerButton(button: number): BrowserPointerButton {
  return button === 1 ? "middle" : button === 2 ? "right" : "left";
}

export function pointerModifiers(event: {
  shiftKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
}): BrowserKeyModifier[] | undefined {
  const held: BrowserKeyModifier[] = [];
  if (event.metaKey) held.push("Meta");
  if (event.ctrlKey) held.push("Control");
  if (event.altKey) held.push("Alt");
  if (event.shiftKey) held.push("Shift");
  return held.length > 0 ? held : undefined;
}

export interface ClickMemory {
  at: number;
  x: number;
  y: number;
  button: BrowserPointerButton;
  count: number;
}

/** Same button, close in time and place: the next press of a multi-click. */
export const MULTI_CLICK = { windowMs: 500, distance: 5, maxCount: 3 };

export function nextClickCount(
  previous: ClickMemory | null,
  press: { at: number; x: number; y: number; button: BrowserPointerButton }
): ClickMemory {
  const repeats =
    previous !== null &&
    previous.button === press.button &&
    press.at - previous.at <= MULTI_CLICK.windowMs &&
    Math.hypot(press.x - previous.x, press.y - previous.y) <= MULTI_CLICK.distance;
  const count = repeats ? (previous.count % MULTI_CLICK.maxCount) + 1 : 1;
  return { ...press, count };
}

export interface PointRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The rectangle two drag corners span, or null while it is smaller than `minSize` on a side. */
export function dragRect(
  from: { x: number; y: number },
  to: { x: number; y: number },
  minSize = 0
): PointRect | null {
  const rect = {
    x: Math.min(from.x, to.x),
    y: Math.min(from.y, to.y),
    width: Math.abs(to.x - from.x),
    height: Math.abs(to.y - from.y)
  };
  return rect.width >= minSize && rect.height >= minSize ? rect : null;
}
