/** Brings the row an outline entry names into view, loading older pages for one before the loaded window. */

import { useCallback, useEffect, useRef, type RefObject } from "react";
import { prefersReducedMotion } from "../../ui/accessibility/prefers-reduced-motion.js";
import { jumpScrollBehavior } from "./chat-scroll-anchor.js";

/**
 * Older pages fetched at most per outline jump to an anchor outside the window.
 * @provenance cap
 */
const OUTLINE_JUMP_PAGE_LIMIT = 10;

export function useOutlineJump(input: {
  containerRef: RefObject<HTMLDivElement | null>;
  /** The id of the row that shows `id` (a row may be folded into another). */
  resolveAnchor: (id: string) => string;
  rowCount: number;
  /** Loads one older page; undefined when there is none. */
  onLoadOlder: (() => Promise<void>) | undefined;
  /** The reader leaves the transcript's end. */
  leaveTail: () => void;
}): (anchorId: string) => void {
  const { containerRef, resolveAnchor, rowCount, onLoadOlder } = input;
  const pendingJump = useRef<{ id: string; pages: number } | null>(null);
  const scrollToAnchor = useCallback(
    (anchorId: string): boolean => {
      const container = containerRef.current;
      const el = container?.querySelector(`[id="message-${resolveAnchor(anchorId)}"]`);
      if (!el || typeof el.scrollIntoView !== "function") return Boolean(el);
      const distance = container
        ? el.getBoundingClientRect().top - container.getBoundingClientRect().top
        : 0;
      el.scrollIntoView({
        block: "start",
        behavior: jumpScrollBehavior(distance, container?.clientHeight ?? 0, prefersReducedMotion())
      });
      return true;
    },
    [containerRef, resolveAnchor]
  );
  useEffect(() => {
    const pending = pendingJump.current;
    if (!pending) return;
    if (scrollToAnchor(pending.id)) {
      pendingJump.current = null;
    } else if (onLoadOlder && pending.pages < OUTLINE_JUMP_PAGE_LIMIT) {
      pending.pages += 1;
      void onLoadOlder();
    } else {
      pendingJump.current = null;
    }
  }, [rowCount, onLoadOlder, scrollToAnchor]);
  return (anchorId) => {
    input.leaveTail();
    pendingJump.current = null;
    if (scrollToAnchor(anchorId)) return;
    // Older than the loaded window: show the oldest row and page backwards.
    if (containerRef.current) containerRef.current.scrollTop = 0;
    if (onLoadOlder) {
      pendingJump.current = { id: anchorId, pages: 1 };
      void onLoadOlder();
    }
  };
}
