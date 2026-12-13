/**
 * Live content width of one element (ResizeObserver). `null` until measured
 * or where layout is unavailable (tests, SSR) — callers treat that as "fits"
 * so labeled controls stay the default. Shared by every control row that
 * falls back to icon-only instead of wrapping or scrolling hidden.
 */

import { useEffect, useRef, useState, type RefObject } from "react";

export function useElementWidth<T extends HTMLElement>(): [RefObject<T | null>, number | null] {
  const ref = useRef<T | null>(null);
  const [width, setWidth] = useState<number | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const measure = (): void => {
      const next = el.clientWidth;
      setWidth(next > 0 ? next : null);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

/** Live rendered height of one element (ResizeObserver); `null` until measured or without layout. */
export function useElementHeight<T extends HTMLElement>(): [RefObject<T | null>, number | null] {
  const ref = useRef<T | null>(null);
  const [height, setHeight] = useState<number | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const measure = (): void => {
      const next = el.offsetHeight;
      setHeight(next > 0 ? next : null);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, height];
}

/** Live rendered size of one element (ResizeObserver); `null` until measured or without layout. */
export function useElementSize<T extends HTMLElement>(): [
  RefObject<T | null>,
  { width: number; height: number } | null
] {
  const ref = useRef<T | null>(null);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const measure = (): void => {
      const width = el.offsetWidth;
      const height = el.offsetHeight;
      setSize((prev) =>
        width > 0 && height > 0
          ? prev?.width === width && prev.height === height
            ? prev
            : { width, height }
          : null
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, size];
}

/**
 * Whether a row of labeled buttons fits `available` px. Width per button is
 * estimated from its label (chrome 11–12 px semibold ≈ 6.6 px per glyph) plus
 * the fixed icon/padding chrome; unknown width (`null`) always fits.
 */
export function labeledRowFits(
  labels: readonly string[],
  available: number | null,
  options: { chrome?: number; gap?: number; charWidth?: number } = {}
): boolean {
  if (available === null) return true;
  const chrome = options.chrome ?? 33;
  const gap = options.gap ?? 8;
  const charWidth = options.charWidth ?? 6.6;
  const needed =
    labels.reduce((sum, label) => sum + chrome + label.length * charWidth, 0) +
    gap * Math.max(0, labels.length - 1);
  return needed <= available;
}
