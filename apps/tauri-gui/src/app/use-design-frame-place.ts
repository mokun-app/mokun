/**
 * What a load of the page must not lose (Swift `DesignPreviewHost`): that the user types into it (from
 * the page's `textTyping` for as long as the host keeps that element editable), where they scrolled to
 * and which deck slide they were on.
 */

import { useCallback, useEffect, useState } from "react";
import type {
  DesignPreviewAgentMessage,
  DesignPreviewDeckCommand
} from "@mokun/runtime/design-preview-agent";
import type { DesignFramePoster } from "../features/design/DesignPreviewFrame.js";

export function useFrameTyping(editing: { selector: string } | null | undefined): {
  active: boolean;
  hear: (message: DesignPreviewAgentMessage) => void;
  reset: () => void;
} {
  const [typingIn, setTypingIn] = useState<string | null>(null);
  const active = typingIn !== null && editing?.selector === typingIn;
  useEffect(() => {
    if (typingIn !== null && !active) setTypingIn(null);
  }, [typingIn, active]);
  return {
    active,
    hear: useCallback((message: DesignPreviewAgentMessage): void => {
      if (message.type === "textTyping") setTypingIn(message.selector);
    }, []),
    reset: useCallback((): void => setTypingIn(null), [])
  };
}

/** After a load of the same page (`at`: where the reader was) it goes back there; else it starts over. */
export function restorePlace(
  restore: { current: { x: number; y: number } | null },
  frame: {
    post: DesignFramePoster | null;
    lastScroll: { current: { x: number; y: number } };
    deckAt: { current: number | null };
  }
): void {
  const at = restore.current;
  restore.current = null;
  if (at && (at.x !== 0 || at.y !== 0)) {
    frame.post?.({ type: "scrollTo", x: at.x, y: at.y });
    frame.lastScroll.current = at;
  }
  // Only a reload of the same page brings the reader back to the slide.
  if (at && frame.deckAt.current !== null && frame.deckAt.current > 0) {
    frame.post?.({ type: "deckGo", command: "goto", index: frame.deckAt.current });
  }
  if (!at) frame.deckAt.current = null;
}

/** Moves a deck's stage; a slide asked for while the page loads is the one the load comes back to. */
export function goDeck(
  command: DesignPreviewDeckCommand,
  post: DesignFramePoster | null,
  deckAt: { current: number | null }
): void {
  if (command.command === "goto") deckAt.current = command.index;
  post?.({ type: "deckGo", ...command });
}
