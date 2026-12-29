/**
 * Keeps the two pages of the compare view in step: one scrolls, the other
 * follows by the share of its height; one deck moves, the other goes to the
 * same slide. The page agent never reports a scroll it made to follow; a
 * slide it was sent to it does report, so those answers are recognised here.
 */

import type { DesignPreviewHostMessage } from "@mokun/runtime/design-preview-agent";

export type CompareSide = "a" | "b";

type Post = (message: DesignPreviewHostMessage) => void;

interface SideState {
  post: Post | null;
  /** The slides of this document's deck; null until it reports one. */
  total: number | null;
  at: number;
  /** Slides this side was sent to and has not reported yet, oldest first. */
  sent: number[];
}

export interface CompareSync {
  /** The frame's message channel; null once it is gone. */
  attach: (side: CompareSide, post: Post | null) => void;
  /** A new document is up on this side: it is put where the other one is. */
  ready: (side: CompareSide) => void;
  scrolled: (side: CompareSide, share: number | undefined) => void;
  deck: (side: CompareSide, index: number, total: number) => void;
}

const emptySide = (): SideState => ({ post: null, total: null, at: 0, sent: [] });
const otherOf = (side: CompareSide): CompareSide => (side === "a" ? "b" : "a");

/** Send a deck to `slide`, or to its last one when it is shorter. */
function goTo(to: SideState, slide: number): void {
  if (to.total === null) return;
  const index = Math.min(slide, to.total - 1);
  if (index === (to.sent.at(-1) ?? to.at)) return;
  to.sent.push(index);
  to.post?.({ type: "deckGo", command: "goto", index });
}

export function createCompareSync(): CompareSync {
  const sides: Record<CompareSide, SideState> = { a: emptySide(), b: emptySide() };
  let share = 0;
  let slide = 0;
  return {
    attach: (side, post) => {
      sides[side].post = post;
    },
    ready: (side) => {
      const me = sides[side];
      Object.assign(me, { total: null, at: 0, sent: [] });
      // Sent at the top too: it tells the page that another one follows it.
      me.post?.({ type: "scrollTo", share });
    },
    scrolled: (side, next) => {
      if (next === undefined) return;
      share = next;
      sides[otherOf(side)].post?.({ type: "scrollTo", share });
    },
    deck: (side, index, total) => {
      const me = sides[side];
      // The first report is where the document opened, not a move of the reader's.
      const opened = me.total === null;
      me.total = total;
      me.at = index;
      if (opened) {
        goTo(me, slide);
        return;
      }
      const answered = me.sent.indexOf(index);
      if (answered >= 0) {
        me.sent.splice(0, answered + 1);
        return;
      }
      me.sent = [];
      slide = index;
      goTo(sides[otherOf(side)], slide);
    }
  };
}
