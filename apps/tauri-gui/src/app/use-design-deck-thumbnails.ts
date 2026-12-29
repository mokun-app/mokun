/**
 * The pictures of a deck page's slides for the slide strip
 * (`getDesignDeckThumbnail`, cached by the runtime per slide hash). A row asks
 * for its picture when it comes into view (`request`); a few render at once,
 * and the list never waits for them. Pictures are kept by slide hash, so a
 * reorder or an edit of another slide asks for nothing, and a slide whose hash
 * changed asks again, its row keeping the picture it had until the new one lands. A slide that moved while it waited is asked for at the
 * place it has now; an answer for a page left meanwhile is dropped. A missing
 * picture (null: no browser, an older runtime) keeps the row's placeholder.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import type { ChatStore } from "../application/chat-store.js";
import { readDeckThumbnail, slideThumbnailKey } from "../domain/design-deck-slides.js";
import type { DesignDeckSlide } from "../domain/design-presenter.js";
import { THUMBNAIL_PARALLEL } from "../features/design/thumbnail-limit.js";

export interface DeckSlidePictures {
  /** The picture as a `data:` URL; null: none to be had; undefined: not known yet. */
  get: (slide: DesignDeckSlide) => string | null | undefined;
  /** Ask for the slide's picture (idempotent); rows call this when they show. */
  request: (slide: DesignDeckSlide) => void;
}

const slideIdentity = (slide: DesignDeckSlide): string =>
  slide.id !== "" ? `id:${slide.id}` : `i:${slide.index}`;

export function useDesignDeckThumbnails(input: {
  chatStore: ChatStore;
  page: { sessionId: string; ref: string } | null;
  slides: readonly DesignDeckSlide[];
}): DeckSlidePictures {
  const { chatStore, slides } = input;
  const sessionId = input.page?.sessionId ?? null;
  const ref = input.page?.ref ?? null;
  const [pictures, setPictures] = useState<Record<string, string | null>>({});
  /** The last picture each slide had, by `slideIdentity`. */
  const earlier = useRef(new Map<string, string>());
  const queue = useRef<string[]>([]);
  const asked = useRef(new Set<string>());
  const running = useRef(0);
  const slidesRef = useRef(slides);
  slidesRef.current = slides;
  const pageRef = useRef({ sessionId, ref });
  pageRef.current = { sessionId, ref };

  // Another page: nothing of the old one is kept or still wanted.
  useEffect(() => {
    earlier.current = new Map();
    queue.current = [];
    asked.current = new Set();
    setPictures({});
  }, [sessionId, ref]);

  const pump = useCallback((): void => {
    const page = pageRef.current;
    if (!page.sessionId || !page.ref) return;
    while (running.current < THUMBNAIL_PARALLEL && queue.current.length > 0) {
      const key = queue.current.shift()!;
      const slide = slidesRef.current.find((entry) => slideThumbnailKey(entry) === key);
      if (!slide) {
        asked.current.delete(key);
        continue;
      }
      running.current += 1;
      void chatStore
        .executeRaw("getDesignDeckThumbnail", {
          sessionId: page.sessionId,
          path: page.ref,
          index: slide.index,
          ...(slide.hash !== "" ? { hash: slide.hash } : {})
        })
        .then((outcome) => (outcome.kind === "ok" ? readDeckThumbnail(outcome.result) : null))
        .catch(() => null)
        .then((url) => {
          const now = pageRef.current;
          if (now.sessionId === page.sessionId && now.ref === page.ref) {
            setPictures((prev) => ({ ...prev, [key]: url }));
          }
        })
        .finally(() => {
          running.current -= 1;
          pump();
        });
    }
  }, [chatStore]);

  const request = useCallback(
    (slide: DesignDeckSlide): void => {
      const key = slideThumbnailKey(slide);
      if (asked.current.has(key)) return;
      asked.current.add(key);
      queue.current.push(key);
      pump();
    },
    [pump]
  );
  const get = useCallback(
    (slide: DesignDeckSlide) => {
      const picture = pictures[slideThumbnailKey(slide)];
      if (picture) earlier.current.set(slideIdentity(slide), picture);
      return picture === undefined ? earlier.current.get(slideIdentity(slide)) : picture;
    },
    [pictures]
  );
  return { get, request };
}
