/**
 * Present: the native design frame fills the
 * window (the companion's expanded state) and the window goes full screen,
 * with a slim strip instead of the bar; ←/→ step through every variant of the
 * design — a deck with no other variant takes the arrows for its slides
 * instead. Keys typed into the page itself stay the page's — a deck clicked
 * into turns its own slides (the frame's document gets them, never this
 * window). Escape ends it — also typed into the page (the page agent reports
 * it, the host calls `stop`); the chat and the window come back as they were.
 * It starts for the shown page alone or for every variant, and ends any
 * select mode first (`onStart`).
 *
 * A deck page (the agent reports its shown slide) can be presented with the
 * presenter view: the frame beside the next slide, the speaker notes and a
 * clock. There the arrows, space and Page Up / Down move the deck's slides
 * instead of the design's variants, and Escape first leaves the presenter
 * view, then ends the presentation.
 */

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction
} from "react";
import type { AppShellState } from "../application/app-shell-store.js";
import { shellBrowserExpandedSet } from "../application/app-shell-store.js";
import type { DesignPreviewDeckCommand } from "@mokun/runtime/design-preview-agent";
import { deckKeyCommand, type DesignDeckPosition } from "../domain/design-presenter.js";

/** What a presentation steps through: the shown page alone, or every variant. */
export type DesignPresentScope = "page" | "all";

export interface DesignPresent {
  presenting: boolean;
  scope: DesignPresentScope;
  start: (scope?: DesignPresentScope) => void;
  stop: () => void;
  /** Step to the previous (-1) or next (+1) page; wraps around. */
  step: (direction: -1 | 1) => void;
  /** The shown page is a deck, so the presenter view is on offer. */
  presenterAvailable: boolean;
  /** The presenter view is showing (a presentation of a deck page). */
  presenter: boolean;
  setPresenter: (on: boolean) => void;
}

/** The page `direction` steps away from `current` in `order`, wrapping; null when alone. */
export function steppedPage(
  order: readonly string[],
  current: string | null,
  direction: -1 | 1
): string | null {
  if (order.length < 2) return null;
  const index = current ? order.indexOf(current) : -1;
  return order[(index + direction + order.length) % order.length] ?? null;
}

export function useDesignPresent(input: {
  setShell: Dispatch<SetStateAction<AppShellState>>;
  /** Every page id of the design, in the order the menu lists them. */
  order: readonly string[];
  /** The order a presentation of every variant takes from the page it starts at (the board's flow); absent: `order`. */
  sequenceFrom?: ((start: string | null) => readonly string[]) | undefined;
  current: string | null;
  select: (pageId: string) => void;
  /** No open project: presenting ends. */
  active: boolean;
  /** The window's full screen (desktop bridge); absent: the preview only fills the window. */
  fullscreen?: ((on: boolean) => void) | undefined;
  /** Runs when a presentation starts (the select mode ends). */
  onStart?: (() => void) | undefined;
  /** The shown deck page's slide as the page agent reports it; null for any other page. */
  deck?: DesignDeckPosition | null | undefined;
  /** Moves the deck page's stage. */
  deckGo?: ((command: DesignPreviewDeckCommand) => void) | undefined;
  /** The page on screen (a followed link changes it): what "a deck was seen" belongs to. */
  pageKey?: string | null | undefined;
}): DesignPresent {
  const { setShell, order, current, select, active, fullscreen, onStart, deckGo } = input;
  const [presenting, setPresenting] = useState(false);
  // The page agent reports no slide while the deck reloads; the view stays up through it.
  const [deckSeen, setDeckSeen] = useState(false);
  // Declared first: on a page change the reset runs before a new deck is noted.
  useEffect(() => setDeckSeen(false), [input.pageKey]);
  useEffect(() => {
    if (presenting && input.deck != null) setDeckSeen(true);
  }, [presenting, input.deck]);
  const presenterAvailable =
    deckGo !== undefined && (input.deck != null || (presenting && deckSeen));
  const [presenterWanted, setPresenter] = useState(false);
  const presenter = presenting && presenterWanted && presenterAvailable;
  const [scope, setScope] = useState<DesignPresentScope>("all");
  // Fixed when the presentation starts: stepping must not re-route as the shown page changes.
  const [sequence, setSequence] = useState<readonly string[] | null>(null);
  const wasExpanded = useRef(false);

  const stop = useCallback((): void => {
    setPresenting(false);
    setSequence(null);
    setPresenter(false);
    setDeckSeen(false);
    const restore = wasExpanded.current;
    setShell((prev) => shellBrowserExpandedSet(prev, restore));
    fullscreen?.(false);
  }, [setShell, fullscreen]);

  const step = useCallback(
    (direction: -1 | 1): void => {
      const next = scope === "page" ? null : steppedPage(sequence ?? order, current, direction);
      if (next) select(next);
    },
    [order, sequence, current, select, scope]
  );

  useEffect(() => {
    if (!active && presenting) stop();
  }, [active, presenting, stop]);

  // The arrows turn the slides in the presenter view, and in a deck with no other variant to step to.
  const turnsDeck =
    deckGo !== undefined &&
    (presenter || (input.deck != null && (scope === "page" || order.length < 2)));

  useEffect(() => {
    if (!presenting) return;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        if (presenter) setPresenter(false);
        else stop();
        return;
      }
      // Keys typed into a field belong to it (the page's own keys never reach this window).
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest("input, textarea")) return;
      // Space presses a focused button; it only turns the deck when nothing has focus.
      const onButton = target?.closest("button, [role='switch']") != null;
      const command = turnsDeck && !(onButton && event.key === " ") ? deckKeyCommand(event) : null;
      if (command) {
        event.preventDefault();
        deckGo?.(command);
        return;
      }
      if (presenter || (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) return;
      event.preventDefault();
      step(event.key === "ArrowLeft" ? -1 : 1);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [presenting, presenter, turnsDeck, stop, step, deckGo]);

  return {
    presenting,
    scope,
    start: (next = "all") => {
      onStart?.();
      setScope(next);
      setSequence(next === "all" && input.sequenceFrom ? input.sequenceFrom(current) : null);
      setShell((prev) => {
        wasExpanded.current = prev.browserExpanded;
        return shellBrowserExpandedSet(prev, true);
      });
      setPresenting(true);
      fullscreen?.(true);
    },
    stop,
    step,
    presenterAvailable,
    presenter,
    setPresenter
  };
}
