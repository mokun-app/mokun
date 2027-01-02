/** Brings the row an outline entry or a search hit names into view, loading older pages for one before the loaded window. */

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { prefersReducedMotion } from "../../ui/accessibility/prefers-reduced-motion.js";
import { jumpScrollBehavior } from "./chat-scroll-anchor.js";
import { clearAim, useTranscriptAim } from "./transcript-aim.js";

/**
 * Older pages fetched at most per outline jump to an anchor outside the window.
 * @provenance cap
 */
const OUTLINE_JUMP_PAGE_LIMIT = 10;

export function useOutlineJump(input: {
  sessionId: string | null | undefined;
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
  const jump = (anchorId: string): void => {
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
  useAimedJump(input, jump);
  return jump;
}

/** Follows a search hit's aim one commit after the transcript left its end, which would pull it back. */
function useAimedJump(
  input: { sessionId: string | null | undefined; rowCount: number; leaveTail: () => void },
  jump: (anchorId: string) => void
): void {
  const aimedAt = useTranscriptAim(input.sessionId);
  const [target, setTarget] = useState<string | null>(null);
  const latest = useRef({ jump, leaveTail: input.leaveTail });
  latest.current = { jump, leaveTail: input.leaveTail };
  const hasRows = input.rowCount > 0;
  useEffect(() => {
    if (aimedAt === null || !hasRows) return;
    latest.current.leaveTail();
    setTarget(aimedAt);
    clearAim();
  }, [aimedAt, hasRows]);
  useEffect(() => {
    if (target === null) return;
    latest.current.jump(target);
    setTarget(null);
  }, [target]);
}
