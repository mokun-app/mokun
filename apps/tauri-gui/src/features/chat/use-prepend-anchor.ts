/**
 * Keeps the reading row still when older pages are prepended to the
 * transcript. The scroll container's size is read in the render that brings
 * the new rows (the committed DOM still shows the old ones) and the offset is
 * corrected in the layout effect, before paint. WebKit engines do not anchor
 * scroll natively, and no engine anchors at offset 0 — where paging usually
 * starts.
 */

import { useLayoutEffect, useRef, type MutableRefObject, type RefObject } from "react";
import { prependScrollAdjustment, rowsWerePrepended } from "./chat-scroll-anchor.js";

export function usePrependAnchor(
  containerRef: RefObject<HTMLElement | null>,
  rows: ReadonlyArray<{ id: string }>,
  pinnedRef: MutableRefObject<boolean>
): void {
  const committedFirstId = useRef<string | null>(null);
  const before = useRef<{ height: number; top: number } | null>(null);

  const firstId = rows[0]?.id ?? null;
  const el = containerRef.current;
  if (el && firstId !== committedFirstId.current) {
    before.current = { height: el.scrollHeight, top: el.scrollTop };
  }

  useLayoutEffect(() => {
    const prevFirstId = committedFirstId.current;
    committedFirstId.current = firstId;
    const container = containerRef.current;
    const snapshot = before.current;
    before.current = null;
    if (!container || !snapshot || !rowsWerePrepended(prevFirstId, rows)) return;
    const next = prependScrollAdjustment(
      snapshot.height,
      container.scrollHeight,
      snapshot.top,
      pinnedRef.current
    );
    if (next !== null) container.scrollTop = next;
  }, [rows, firstId, containerRef, pinnedRef]);
}
