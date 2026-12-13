/**
 * Horizontally scrolling row (provider cards, chip rows …) — twin of Swift
 * `MokunHorizontalStrip` (`App/MokunHorizontalStrip.swift`): a plain mouse
 * wheel scrolls it sideways, and an edge fades while more content lies beyond
 * it, so the row reads as scrollable without a scroll bar. One owner for the
 * wheel mapping and the fade — no per-view wheel listener or gradient mask.
 */

import type { CSSProperties, JSX, ReactNode, Ref, RefObject } from "react";
import { useEffect, useRef, useState } from "react";

/** Pixels one line-mode wheel notch moves the strip (Swift `lineStep`). */
export const STRIP_LINE_STEP = 36;
export const STRIP_FADE_WIDTH = 32;

export interface StripExtent {
  offset: number;
  contentWidth: number;
  visibleWidth: number;
}

export interface StripFades {
  leading: boolean;
  trailing: boolean;
}

function maxOffset(extent: StripExtent): number {
  return Math.max(0, extent.contentWidth - extent.visibleWidth);
}

export function stripFades(extent: StripExtent): StripFades {
  return {
    leading: extent.offset > 0.5,
    trailing: extent.offset < maxOffset(extent) - 0.5
  };
}

/**
 * The offset a mostly vertical wheel event scrolls to, or null when the event
 * belongs to the page: horizontal gestures scroll the strip natively, and at an
 * edge the wheel keeps scrolling the surrounding pane. `deltaMode` is the DOM
 * `WheelEvent.deltaMode` (0 pixels, 1 lines, 2 pages).
 */
export function stripWheelOffset(
  extent: StripExtent,
  deltaX: number,
  deltaY: number,
  deltaMode: number
): number | null {
  const max = maxOffset(extent);
  if (max <= 0 || Math.abs(deltaY) <= Math.abs(deltaX)) return null;
  const step =
    deltaMode === 1
      ? deltaY * STRIP_LINE_STEP
      : deltaMode === 2
        ? deltaY * extent.visibleWidth
        : deltaY;
  const next = Math.min(Math.max(extent.offset + step, 0), max);
  return Math.abs(next - extent.offset) < 0.5 ? null : next;
}

/** CSS mask fading the edges that hide content; undefined when nothing is hidden. */
export function stripFadeMask(fades: StripFades, width = STRIP_FADE_WIDTH): string | undefined {
  if (!fades.leading && !fades.trailing) return undefined;
  const lead = fades.leading ? width : 0;
  const trail = fades.trailing ? width : 0;
  return (
    `linear-gradient(to right, ${fades.leading ? "transparent" : "black"} 0px, black ${lead}px, ` +
    `black calc(100% - ${trail}px), ${fades.trailing ? "transparent" : "black"} 100%)`
  );
}

function extentOf(element: HTMLElement): StripExtent {
  return {
    offset: element.scrollLeft,
    contentWidth: element.scrollWidth,
    visibleWidth: element.clientWidth
  };
}

/**
 * Edge fades for any horizontal scroller: tracks the element's extent (scroll,
 * resize, every render) and returns the mask that fades only the edges hiding
 * content. `HorizontalStrip` adds the wheel mapping; a table keeps the page's
 * wheel and uses just this.
 */
export function useStripFade(ref: RefObject<HTMLElement | null>): CSSProperties {
  const [fades, setFades] = useState<StripFades>({ leading: false, trailing: false });
  const refresh = (): void => {
    const element = ref.current;
    if (!element) return;
    const next = stripFades(extentOf(element));
    setFades((prev) =>
      prev.leading === next.leading && prev.trailing === next.trailing ? prev : next
    );
  };
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;

  // Children may add or drop cards (a new custom slot): re-measure after every
  // render; the setter bails out when nothing changed.
  useEffect(() => refreshRef.current());

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const onScroll = (): void => refreshRef.current();
    element.addEventListener("scroll", onScroll, { passive: true });
    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(onScroll);
    resize?.observe(element);
    return () => {
      element.removeEventListener("scroll", onScroll);
      resize?.disconnect();
    };
  }, [ref]);

  const mask = stripFadeMask(fades);
  return mask ? { maskImage: mask, WebkitMaskImage: mask } : {};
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
  const fade = useStripFade(ref);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    // Non-passive: a consumed wheel must not also scroll the page. The scroll
    // event the new offset fires refreshes the fade.
    const onWheel = (event: WheelEvent): void => {
      const next = stripWheelOffset(extentOf(element), event.deltaX, event.deltaY, event.deltaMode);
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
