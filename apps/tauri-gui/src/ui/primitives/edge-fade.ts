/**
 * The one cue that a scroller holds more: the edge with content beyond it
 * fades, an edge with nothing hidden stays crisp. Swift twin: `ScrollEdgeExtent`
 * (MokunGUIKit). `HorizontalStrip` and `ScrollArea` are the scrollers built on
 * it; a table keeps the page's wheel and uses just the hook.
 */

import type { CSSProperties, RefObject } from "react";
import { useEffect, useRef, useState } from "react";

/** @provenance design */
export const EDGE_FADE_WIDTH = 32;

export type ScrollAxis = "x" | "y";

export interface ScrollExtent {
  offset: number;
  content: number;
  visible: number;
}

export interface HiddenEdges {
  leading: boolean;
  trailing: boolean;
}

export function maxScrollOffset(extent: ScrollExtent): number {
  return Math.max(0, extent.content - extent.visible);
}

export function hiddenEdges(extent: ScrollExtent): HiddenEdges {
  return {
    leading: extent.offset > 0.5,
    trailing: extent.offset < maxScrollOffset(extent) - 0.5
  };
}

export function scrollExtentOf(element: HTMLElement, axis: ScrollAxis): ScrollExtent {
  return axis === "x"
    ? {
        offset: element.scrollLeft,
        content: element.scrollWidth,
        visible: element.clientWidth
      }
    : {
        offset: element.scrollTop,
        content: element.scrollHeight,
        visible: element.clientHeight
      };
}

/** CSS mask fading the edges that hide content; undefined when nothing is hidden. */
export function edgeFadeMask(
  edges: HiddenEdges,
  axis: ScrollAxis,
  width = EDGE_FADE_WIDTH
): string | undefined {
  if (!edges.leading && !edges.trailing) return undefined;
  const lead = edges.leading ? width : 0;
  const trail = edges.trailing ? width : 0;
  return (
    `linear-gradient(to ${axis === "x" ? "right" : "bottom"}, ` +
    `${edges.leading ? "transparent" : "black"} 0px, black ${lead}px, ` +
    `black calc(100% - ${trail}px), ${edges.trailing ? "transparent" : "black"} 100%)`
  );
}

/** Tracks the scroller's extent (scroll, resize of it or its content, every render) and returns its mask. */
export function useEdgeFade(
  ref: RefObject<HTMLElement | null>,
  axis: ScrollAxis = "x"
): CSSProperties {
  const [edges, setEdges] = useState<HiddenEdges>({ leading: false, trailing: false });
  const refresh = (): void => {
    const element = ref.current;
    if (!element) return;
    const next = hiddenEdges(scrollExtentOf(element, axis));
    setEdges((prev) =>
      prev.leading === next.leading && prev.trailing === next.trailing ? prev : next
    );
  };
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;

  // The setter bails out when nothing changed.
  useEffect(() => refreshRef.current());

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const onChange = (): void => refreshRef.current();
    element.addEventListener("scroll", onChange, { passive: true });
    // Items resize, come and go by their own state, without a render of the scroller's owner.
    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(onChange);
    const observeItems = (): void => {
      resize?.disconnect();
      resize?.observe(element);
      for (const item of element.children) resize?.observe(item);
    };
    observeItems();
    const items = new MutationObserver(observeItems);
    items.observe(element, { childList: true });
    return () => {
      element.removeEventListener("scroll", onChange);
      resize?.disconnect();
      items.disconnect();
    };
  }, [ref]);

  const mask = edgeFadeMask(edges, axis);
  return mask ? { maskImage: mask, WebkitMaskImage: mask } : {};
}
