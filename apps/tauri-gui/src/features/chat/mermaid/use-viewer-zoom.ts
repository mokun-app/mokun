/**
 * Zoom state of the diagram viewer. The scale is the fitted one until the user
 * zooms; every zoom keeps the content point under the cursor fixed by applying
 * a computed scroll after React commits the new size.
 */

import type { RefObject } from "react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  VIEWER_ZOOM_STEP,
  clampZoom,
  viewerFitScale,
  wheelZoomFactor,
  zoomAnchoredScroll,
  type Point,
  type Size
} from "./diagram-layout.js";

/** Breathing room between the viewport edge and the diagram. @provenance design */
export const VIEWER_INSET = 24;

function useSize(ref: RefObject<HTMLElement | null>): Size | null {
  const [size, setSize] = useState<Size | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const measure = (): void => {
      setSize(
        el.clientWidth > 0 && el.clientHeight > 0
          ? { width: el.clientWidth, height: el.clientHeight }
          : null
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return size;
}

export interface ViewerZoom {
  scale: number;
  /** True while the scale is the fitted one. */
  fitted: boolean;
  zoomTo: (target: number, cursor?: Point) => void;
  zoomBy: (factor: number) => void;
  fit: () => void;
  /** Keyboard zoom: + / = in, - out, 0 fit. True when the key was a zoom key. */
  handleKey: (key: string) => boolean;
}

export function useViewerZoom(
  viewportRef: RefObject<HTMLElement | null>,
  natural: Size
): ViewerZoom {
  const viewport = useSize(viewportRef);
  const [manual, setManual] = useState<number | null>(null);
  const fitScale = viewport
    ? viewerFitScale(natural, {
        width: viewport.width - 2 * VIEWER_INSET,
        height: viewport.height - 2 * VIEWER_INSET
      })
    : 1;
  const scale = manual ?? fitScale;
  // The scale the DOM shows and the scroll a zoom still has to apply: several
  // wheel events can land before React commits one render.
  const shown = useRef(scale);
  const pendingScroll = useRef<Point | null>(null);

  useLayoutEffect(() => {
    shown.current = scale;
    const el = viewportRef.current;
    const target = pendingScroll.current;
    if (el && target) {
      el.scrollLeft = target.x;
      el.scrollTop = target.y;
    }
    pendingScroll.current = null;
  }, [scale, viewportRef]);

  const zoomTo = useCallback(
    (target: number, cursor?: Point) => {
      const el = viewportRef.current;
      const next = clampZoom(target);
      if (!el || next === shown.current) return;
      pendingScroll.current = zoomAnchoredScroll({
        scroll: pendingScroll.current ?? { x: el.scrollLeft, y: el.scrollTop },
        cursor: cursor ?? { x: el.clientWidth / 2, y: el.clientHeight / 2 },
        viewport: { width: el.clientWidth, height: el.clientHeight },
        natural,
        inset: VIEWER_INSET,
        from: shown.current,
        to: next
      });
      shown.current = next;
      setManual(next);
    },
    [natural, viewportRef]
  );
  const zoomBy = useCallback((factor: number) => zoomTo(shown.current * factor), [zoomTo]);
  const fit = useCallback(() => setManual(null), []);

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const onWheel = (event: WheelEvent): void => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const rect = el.getBoundingClientRect();
      zoomTo(shown.current * wheelZoomFactor(event.deltaY, event.deltaMode), {
        x: event.clientX - rect.left,
        y: event.clientY - rect.top
      });
    };
    // Non-passive: a pinch must not also zoom the page.
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [viewportRef, zoomTo]);

  const handleKey = useCallback(
    (key: string): boolean => {
      if (key === "+" || key === "=") zoomBy(VIEWER_ZOOM_STEP);
      else if (key === "-") zoomBy(1 / VIEWER_ZOOM_STEP);
      else if (key === "0") fit();
      else return false;
      return true;
    },
    [fit, zoomBy]
  );

  return { scale, fitted: manual === null, zoomTo, zoomBy, fit, handleKey };
}
