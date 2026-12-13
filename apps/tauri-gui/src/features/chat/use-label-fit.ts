import { useLayoutEffect, useRef, useState, type RefObject } from "react";

/**
 * Whether a labelled strip still fits `available` px: false once its natural width (measured
 * while it is labelled) exceeds the room, so the caller folds the labels to icons and brings
 * them back when the room returns. Attach `ref` to the nowrap strip. Swift `ViewThatFits`.
 */
export function useLabelFit<T extends HTMLElement>(
  available: number
): { ref: RefObject<T | null>; compact: boolean } {
  const ref = useRef<T | null>(null);
  const natural = useRef(0);
  const [compact, setCompact] = useState(false);
  useLayoutEffect(() => {
    const strip = ref.current;
    if (!strip) return;
    if (!compact) natural.current = strip.scrollWidth;
    if (available > 0) setCompact(natural.current > available);
  });
  return { ref, compact };
}
