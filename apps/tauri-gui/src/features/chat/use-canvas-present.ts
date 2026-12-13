/**
 * Present for a Canvas page: the page over the whole window, full screen (the
 * Design tab's present). Starting expands the Canvas and asks for the window's
 * full screen; Esc ends it and restores the expand state it found. The page
 * stays where it is (the same frame), so a deck is presented from the slide it
 * was on; its keys turn the deck's slides while the window has the focus (a
 * deck clicked into turns its own).
 */

import { useCallback, useEffect, useRef, useState } from "react";
import type { DesignPreviewDeckCommand } from "@mokun/runtime/design-preview-agent";
import { deckKeyCommand } from "../../domain/design-presenter.js";

export interface CanvasPresent {
  /** Starts Present; null while no live page is shown or one is going. */
  start: (() => void) | null;
  presenting: boolean;
  /** Ends Present and restores the expand state it found. */
  stop: () => void;
}

export function useCanvasPresent(input: {
  /** A live page is shown (not a board). */
  available: boolean;
  expanded: boolean;
  fullscreen?: ((on: boolean) => void) | undefined;
  onToggleExpanded?: (() => void) | undefined;
  /** The shown page is a deck: moves its stage. */
  deckGo?: ((command: DesignPreviewDeckCommand) => void) | undefined;
}): CanvasPresent {
  const { available, expanded, fullscreen, onToggleExpanded, deckGo } = input;
  const [presenting, setPresenting] = useState(false);
  const wasExpanded = useRef(false);
  const stop = useCallback((): void => {
    setPresenting(false);
    fullscreen?.(false);
    if (!wasExpanded.current) onToggleExpanded?.();
  }, [fullscreen, onToggleExpanded]);
  useEffect(() => {
    if (!presenting) return;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        stop();
        return;
      }
      // Keys typed into a field belong to it; Space presses a focused button.
      const target = event.target instanceof Element ? event.target : null;
      if (!deckGo || target?.closest("input, textarea")) return;
      const onButton = target?.closest("button, [role='switch']") != null;
      const command = onButton && event.key === " " ? null : deckKeyCommand(event);
      if (!command) return;
      event.preventDefault();
      deckGo(command);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [presenting, stop, deckGo]);
  const start =
    available && !presenting
      ? () => {
          wasExpanded.current = expanded;
          if (!expanded) onToggleExpanded?.();
          setPresenting(true);
          fullscreen?.(true);
        }
      : null;
  return { start, presenting, stop };
}
