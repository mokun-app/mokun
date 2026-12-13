/**
 * The documents of one Design preview frame (`DesignPreviewFrame`): the one on
 * screen (`front`), the one loading underneath it (`incoming`) and the one just
 * replaced (`leaving`). A new `src` waits under the shown document, which stays
 * until the new one has loaded, its agent said `ready` and it reports something
 * painted (`design-paint-gate.ts`, the Mac's rule); the new one then fades in
 * over the old, which is dropped once the fade is done, so a load never shows a
 * blank frame and a swap never jumps. The first load of a view has no document
 * to keep and appears when it has painted. Only the newest document speaks for
 * the page and takes the host's messages. A focus wish (the user opened the
 * viewer, not a page that arrived on its own) hands the keyboard to the newest
 * document once it is on screen, so deck arrows and zoom keys work at once;
 * until then it waits.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import {
  DESIGN_PAINT_POLL_MS,
  DESIGN_PREVIEW_AGENT_CHANNEL,
  DESIGN_PREVIEW_HOST_KEY,
  parseDesignPreviewAgentMessage,
  type DesignPaintReport,
  type DesignPreviewAgentMessage
} from "@mokun/runtime/design-preview-agent";
import { prefersReducedMotion } from "../../ui/accessibility/prefers-reduced-motion.js";
import { motionDuration } from "../../ui/theme/tokens.js";
import { paintDecision } from "./design-paint-gate.js";
import { isRecord } from "../../domain/is-record.js";
import type { DesignFramePoster } from "./DesignPreviewFrame.js";

interface FramePair {
  front: string | null;
  incoming: string | null;
  /** The document the front one replaced, still drawn while the front fades in. */
  leaving?: string | null;
}

/** What the pair becomes when the wanted `src` changes: the new document waits underneath the shown one. */
export function pairFor(pair: FramePair, src: string | null): FramePair {
  if (src === (pair.incoming ?? pair.front)) return pair;
  if (src === null) return { front: null, incoming: null, leaving: null };
  // The old document is still mounted under this address: wait until its fade is done.
  if (src === pair.leaving) return pair;
  if (src === pair.front) return { front: src, incoming: null, leaving: pair.leaving ?? null };
  return { front: pair.front, incoming: src, leaving: pair.leaving ?? null };
}

/** The pair after `shown` is up: it takes the front, the old front fades out underneath it (no fade under reduced motion). */
export function swapped(pair: FramePair, shown: string, fade: boolean): FramePair {
  if (pair.incoming !== shown) return pair;
  return { front: shown, incoming: null, leaving: fade && pair.front !== null ? pair.front : null };
}

/** The owner's wish for the keyboard, kept until a document that is up takes it. */
export interface FrameFocusWish {
  wish: boolean;
  onTaken: () => void;
}

export interface FrameStack {
  /** The loading document, the one on screen, the one fading out. */
  stack: string[];
  /** The document on screen; null until the first one is up. */
  front: string | null;
  /** The document the front one just replaced; null when no fade runs. */
  leaving: string | null;
  /** Hand over each iframe element by its `src` (null on unmount). */
  register: (at: string, element: HTMLIFrameElement | null) => void;
  /** A document finished loading (its iframe `load`). */
  loaded: (at: string) => void;
}

/** One loading document being asked whether it has painted. */
interface PageWatch {
  ready: boolean;
  report: DesignPaintReport | null;
  timer: number;
  /** Decide now: reveal the document, or leave it waiting. */
  check: () => void;
}

/** Starts asking `at` every `DESIGN_PAINT_POLL_MS` (once its agent is ready) until `paintDecision` reveals it. */
function startWatch(
  at: string,
  frames: Map<string, HTMLIFrameElement>,
  watches: Map<string, PageWatch>,
  reveal: (at: string) => void
): PageWatch {
  const startedAt = Date.now();
  const entry: PageWatch = {
    ready: false,
    report: null,
    timer: 0,
    check: () => {
      const decision = paintDecision({
        ready: entry.ready,
        report: entry.report,
        elapsedMs: Date.now() - startedAt
      });
      if (decision === "reveal") {
        window.clearInterval(entry.timer);
        watches.delete(at);
        reveal(at);
      }
    }
  };
  entry.timer = window.setInterval(() => {
    entry.check();
    if (entry.ready && watches.has(at)) {
      frames
        .get(at)
        ?.contentWindow?.postMessage({ [DESIGN_PREVIEW_HOST_KEY]: { type: "probePaint" } }, "*");
    }
  }, DESIGN_PAINT_POLL_MS);
  watches.set(at, entry);
  return entry;
}

export function useFrameStack(
  src: string | null,
  onAgentMessage: (message: DesignPreviewAgentMessage) => void,
  onPoster: (post: DesignFramePoster | null) => void,
  focus?: FrameFocusWish
): FrameStack {
  const frames = useRef(new Map<string, HTMLIFrameElement>());
  const [pair, setPair] = useState<FramePair>({ front: null, incoming: src });
  const wanted = pairFor(pair, src);
  if (wanted !== pair) setPair(wanted);
  const newest = useRef<string | null>(null);
  newest.current = wanted.incoming ?? wanted.front;
  const windowOfNewest = useCallback(
    (): Window | null =>
      (newest.current ? frames.current.get(newest.current)?.contentWindow : null) ?? null,
    []
  );

  // A document takes its place once the page agent reports it painted (`paintDecision`), so a swap
  // shows a finished first frame and never a white one.
  const watches = useRef(new Map<string, PageWatch>());
  const reveal = useCallback((shown: string): void => {
    setPair((now) => swapped(now, shown, !prefersReducedMotion()));
  }, []);
  const watch = useCallback(
    (at: string, fact: Partial<Pick<PageWatch, "ready" | "report">>): void => {
      const known =
        watches.current.get(at) ?? startWatch(at, frames.current, watches.current, reveal);
      Object.assign(known, fact);
      known.check();
    },
    [reveal]
  );
  const loaded = useCallback((shown: string): void => watch(shown, {}), [watch]);
  useEffect(() => {
    const open = watches.current;
    return () => {
      for (const entry of open.values()) window.clearInterval(entry.timer);
      open.clear();
    };
  }, []);

  const leaving = wanted.leaving ?? null;
  useEffect(() => {
    if (leaving === null) return;
    const id = window.setTimeout(
      () => setPair((now) => (now.leaving === leaving ? { ...now, leaving: null } : now)),
      motionDuration.fade
    );
    return () => window.clearTimeout(id);
  }, [leaving]);

  const latest = useRef(onAgentMessage);
  latest.current = onAgentMessage;
  useEffect(() => {
    const onMessage = (event: MessageEvent): void => {
      const source = windowOfNewest();
      if (!source || event.source !== source || !isRecord(event.data)) return;
      const message = parseDesignPreviewAgentMessage(event.data[DESIGN_PREVIEW_AGENT_CHANNEL]);
      if (!message) return;
      if (message.type === "paint") {
        if (newest.current) watch(newest.current, { report: message });
        return;
      }
      latest.current(message);
      if (message.type === "ready" && newest.current) watch(newest.current, { ready: true });
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [windowOfNewest, watch]);

  useEffect(() => {
    onPoster((message) => {
      windowOfNewest()?.postMessage({ [DESIGN_PREVIEW_HOST_KEY]: message }, "*");
    });
    return () => onPoster(null);
  }, [onPoster, windowOfNewest]);

  // A ref callback runs with null and then the element on every render: that only re-points the
  // frame. A document's watch ends when it leaves the stack (below), so a render between its load
  // and its reveal cannot drop the watch and leave it hidden for good.
  const register = useCallback((at: string, element: HTMLIFrameElement | null): void => {
    if (element) frames.current.set(at, element);
    else frames.current.delete(at);
  }, []);

  const wishing = focus?.wish === true;
  const taken = useRef(focus?.onTaken);
  taken.current = focus?.onTaken;
  useEffect(() => {
    // The newest document is the one on screen: nothing loads underneath it.
    if (!wishing || wanted.front === null || wanted.incoming !== null) return;
    const element = frames.current.get(wanted.front);
    if (!element) return;
    element.focus();
    element.contentWindow?.focus();
    taken.current?.();
  }, [wishing, wanted.front, wanted.incoming]);

  const stack = [wanted.incoming, wanted.front, leaving].filter((at): at is string => at !== null);
  const stackKey = stack.join("\n");
  useEffect(() => {
    const kept = new Set(stackKey.split("\n"));
    for (const [at, entry] of watches.current) {
      if (kept.has(at)) continue;
      window.clearInterval(entry.timer);
      watches.current.delete(at);
    }
  }, [stackKey]);
  return { stack, front: wanted.front, leaving, register, loaded };
}
