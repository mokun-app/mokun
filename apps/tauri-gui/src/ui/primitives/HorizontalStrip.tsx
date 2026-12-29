/**
 * Horizontally scrolling row (provider cards, chip rows …) — twin of Swift
 * `MokunHorizontalStrip` (`App/MokunHorizontalStrip.swift`): a plain mouse
 * wheel scrolls it sideways, and an edge fades while more content lies beyond
 * it (`edge-fade.ts`), so the row reads as scrollable without a scroll bar. One
 * owner for the wheel mapping — no per-view wheel listener or gradient mask.
 */

import type { CSSProperties, JSX, ReactNode, Ref } from "react";
import { useEffect, useRef } from "react";
import { maxScrollOffset, scrollExtentOf, useEdgeFade, type ScrollExtent } from "./edge-fade.js";

/** Pixels one line-mode wheel notch moves the strip (Swift `lineStep`). */
export const STRIP_LINE_STEP = 36;

/**
 * The offset a mostly vertical wheel event scrolls to, or null when the event
 * belongs to the page: horizontal gestures scroll the strip natively, and at an
 * edge the wheel keeps scrolling the surrounding pane. `deltaMode` is the DOM
 * `WheelEvent.deltaMode` (0 pixels, 1 lines, 2 pages).
 */
export function stripWheelOffset(
  extent: ScrollExtent,
  deltaX: number,
  deltaY: number,
  deltaMode: number
): number | null {
  const max = maxScrollOffset(extent);
  if (max <= 0 || Math.abs(deltaY) <= Math.abs(deltaX)) return null;
  const step =
    deltaMode === 1 ? deltaY * STRIP_LINE_STEP : deltaMode === 2 ? deltaY * extent.visible : deltaY;
  const next = Math.min(Math.max(extent.offset + step, 0), max);
  return Math.abs(next - extent.offset) < 0.5 ? null : next;
}

export interface HorizontalStripProps {
  children: ReactNode;
  gap?: number;
  style?: CSSProperties;
  /** ARIA role of the scrolling element (`tablist` for a tab row). */
  role?: string;
  "aria-label"?: string;
  /** The scrolling element, for callers that scroll a child into view. */
  scrollerRef?: Ref<HTMLDivElement>;
}

export function HorizontalStrip({
  children,
  gap = 10,
  style,
  role,
  "aria-label": ariaLabel,
  scrollerRef
}: HorizontalStripProps): JSX.Element {
  const ref = useRef<HTMLDivElement | null>(null);
  const setRef = (element: HTMLDivElement | null): void => {
    ref.current = element;
    if (typeof scrollerRef === "function") scrollerRef(element);
    else if (scrollerRef) (scrollerRef as { current: HTMLDivElement | null }).current = element;
  };
  const fade = useEdgeFade(ref);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    // Non-passive: a consumed wheel must not also scroll the page. The scroll
    // event the new offset fires refreshes the fade.
    const onWheel = (event: WheelEvent): void => {
      const next = stripWheelOffset(
        scrollExtentOf(element, "x"),
        event.deltaX,
        event.deltaY,
        event.deltaMode
      );
      if (next === null) return;
      event.preventDefault();
      element.scrollLeft = next;
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, []);

  return (
    <div
      ref={setRef}
      role={role}
      aria-label={ariaLabel}
      style={{
        display: "flex",
        gap,
        overflowX: "auto",
        scrollbarWidth: "none",
        ...fade,
        ...style
      }}
    >
      {children}
    </div>
  );
}
