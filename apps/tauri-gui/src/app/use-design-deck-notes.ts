/**
 * The slides of the shown deck page for the presenter view and the slide
 * strip (`getDesignDeckNotes`: title, notes, id, edit selector): read while either is on, again when the
 * page's file changes. An answer for a page left (or a view closed) meanwhile
 * is dropped; a failure leaves the slides without notes — the view still
 * presents. A reloaded page comes back at the slide's old index: when the new
 * list moved the slide the view showed (same non-empty id), the deck goes to
 * it; a slide without an id is found by its hash, and one that is gone leaves the index.
 */

import { useEffect, useRef, useState } from "react";
import type { DesignPreviewDeckCommand } from "@mokun/runtime/design-preview-agent";
import type { ChatStore } from "../application/chat-store.js";
import {
  indexOfSlide,
  readDeckNotes,
  slideAt,
  type DesignDeckPosition,
  type DesignDeckSlide,
  type SlideAnchor
} from "../domain/design-presenter.js";

const NO_SLIDES: DesignDeckSlide[] = [];
const NO_ANCHOR: SlideAnchor = { id: "", hash: "" };

export function useDesignDeckNotes(input: {
  chatStore: ChatStore;
  page: { sessionId: string; ref: string; modifiedAt?: number } | null;
  /** The presenter view or the slide strip is showing (the page is a deck). */
  active: boolean;
  /** The slide the page agent reports; with `deckGo` it lets a refreshed list keep the shown slide. */
  deck?: DesignDeckPosition | null | undefined;
  deckGo?: ((command: DesignPreviewDeckCommand) => void) | undefined;
}): DesignDeckSlide[] {
  const { chatStore, page, active, deck, deckGo } = input;
  const [slides, setSlides] = useState<DesignDeckSlide[]>(NO_SLIDES);
  const sessionId = page?.sessionId ?? null;
  const ref = page?.ref ?? null;
  const modifiedAt = page?.modifiedAt;
  // The id and hash of the slide shown before a refresh, and whether a new list still waits for the deck's report.
  const anchor = useRef<SlideAnchor>(NO_ANCHOR);
  const pending = useRef(false);
  useEffect(() => {
    anchor.current = NO_ANCHOR;
    pending.current = false;
  }, [active, sessionId, ref]);
  useEffect(() => {
    setSlides(NO_SLIDES);
  }, [active, sessionId, ref]);
  useEffect(() => {
    if (!active || !sessionId || !ref) return;
    let cancelled = false;
    void chatStore.executeRaw("getDesignDeckNotes", { sessionId, path: ref }).then((outcome) => {
      if (cancelled || outcome.kind !== "ok") return;
      const next = readDeckNotes(outcome.result);
      pending.current = next.length > 0;
      setSlides(next);
    });
    return () => {
      cancelled = true;
    };
  }, [chatStore, active, sessionId, ref, modifiedAt]);
  const shown = deck?.index ?? null;
  useEffect(() => {
    if (shown === null || slides.length === 0) return;
    if (pending.current) {
      pending.current = false;
      const target = indexOfSlide(slides, anchor.current);
      if (target !== null && target !== shown) {
        deckGo?.({ command: "goto", index: target });
        return;
      }
    }
    anchor.current = slideAt(slides, shown) ?? NO_ANCHOR;
  }, [slides, shown, deckGo]);
  return slides;
}
