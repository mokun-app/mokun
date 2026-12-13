/**
 * Frame loop of the browser pane: while the pane is visible it sends the
 * page-area size (`browserPaneResize`, debounced 150 ms) and long-polls the
 * binary frame route (`port.readFrame`) with one request in flight — the next
 * starts as soon as one answers, so frames show at the rate this client reads
 * them. Polling is what keeps the runtime's screencast running: hiding or
 * unmounting just stops it, there is no hide message — so a hidden or
 * minimized window stops asking too (the runtime then closes an idle page) and
 * asks again the moment it shows. Without window focus it pauses 500 ms
 * between reads (within the runtime's watch grace); failures back off from
 * 250 ms to 4 s. Every answer carries the pane state, which is fresher than the
 * throttled scalar (`BrowserFrames.state`). After a resize request the shown
 * frame has the old size: `settling` holds back page input until a newer frame
 * arrives. Each frame becomes a `blob:` URL, revoked when
 * the next one replaces it. A frame older than the last one means the pane's
 * browser restarted (a new runtime): the size goes out again.
 */

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import {
  readBrowserFrame,
  type BrowserFrameView,
  type BrowserPaneUserInput
} from "../../domain/browser-pane.js";
import type { BrowserPanePort } from "./browser-pane-port.js";
import { writeClipboardWhenReady } from "./browser-clipboard.js";
import { createBrowserInputPump, type BrowserInputPump } from "./browser-input-pump.js";

export const BROWSER_FRAME_POLL = {
  waitMs: 1000,
  unfocusedPauseMs: 500,
  failurePauseMs: 250,
  maxFailurePauseMs: 4000,
  resizeDebounceMs: 150
};

/**
 * The long poll paces itself; pause only without focus or after failures —
 * doubling per failure in a row, so a runtime that is gone is not asked four
 * times a second.
 */
export function framePauseMs(answered: boolean, windowFocused: boolean, failures = 1): number {
  if (!answered) {
    const doubled = BROWSER_FRAME_POLL.failurePauseMs * 2 ** Math.max(0, failures - 1);
    return Math.min(BROWSER_FRAME_POLL.maxFailurePauseMs, doubled);
  }
  return windowFocused ? 0 : BROWSER_FRAME_POLL.unfocusedPauseMs;
}

function windowFocused(): boolean {
  return typeof document === "undefined" || typeof document.hasFocus !== "function"
    ? true
    : document.hasFocus();
}

export interface BrowserFrames {
  frame: BrowserFrameView | null;
  /** The pane state of the latest answer (null until one carries a page). */
  state: unknown;
  /** A resize was sent and no newer frame has arrived: the shown frame maps clicks to the old size. */
  settling: boolean;
}

/**
 * Longest a resize may hold input back when the page never repaints.
 * @provenance cap
 */
export const RESIZE_SETTLE_MAX_MS = 1500;

function documentHidden(): boolean {
  return typeof document !== "undefined" && document.visibilityState === "hidden";
}

export function useBrowserFrames(
  port: BrowserPanePort,
  visible: boolean,
  sessionKey: string | null,
  pageRef: RefObject<HTMLElement | null>
): BrowserFrames {
  const [frame, setFrame] = useState<BrowserFrameView | null>(null);
  const [state, setState] = useState<unknown>(null);
  const [settling, setSettling] = useState(false);
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stateJson = useRef("null");
  const endSettling = useCallback((): void => {
    if (settleTimer.current) clearTimeout(settleTimer.current);
    settleTimer.current = null;
    setSettling(false);
  }, []);
  const beginSettling = useCallback((): void => {
    setSettling(true);
    if (settleTimer.current) clearTimeout(settleTimer.current);
    settleTimer.current = setTimeout(endSettling, RESIZE_SETTLE_MAX_MS);
  }, [endSettling]);
  useEffect(() => () => endSettling(), [endSettling]);
  const lastSeq = useRef(0);
  /** The one live `blob:` URL; replaced (and revoked) outside React's batching. */
  const shownSrc = useRef<string | null>(null);
  /** The size last sent; cleared to send it again. */
  const sentSize = useRef("");
  const sendSize = useRef<(() => void) | null>(null);

  const show = useCallback((next: BrowserFrameView | null): void => {
    if (shownSrc.current) URL.revokeObjectURL(shownSrc.current);
    shownSrc.current = next?.src ?? null;
    setFrame(next);
  }, []);

  // A new conversation starts from its own page.
  useEffect(() => {
    lastSeq.current = 0;
    show(null);
    stateJson.current = "null";
    setState(null);
    endSettling();
  }, [sessionKey, show, endSettling]);

  useEffect(() => () => show(null), [show]);

  useEffect(() => {
    if (!visible) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let inFlight = false;
    let failures = 0;
    const adopt = (reply: ArrayBuffer | null): void => {
      const read = readBrowserFrame(reply);
      if (!live || !read) return;
      const json = JSON.stringify(read.state);
      if (json !== stateJson.current) {
        stateJson.current = json;
        setState(read.state);
      }
      const next = read.frame;
      if (!next || next.seq === lastSeq.current) return;
      if (next.seq < lastSeq.current) {
        // The runtime answered from a new sequence: its browser restarted.
        sentSize.current = "";
        sendSize.current?.();
      }
      lastSeq.current = next.seq;
      endSettling();
      show({
        seq: next.seq,
        src: URL.createObjectURL(new Blob([next.image], { type: next.mime })),
        width: next.width,
        height: next.height
      });
    };
    const poll = async (): Promise<void> => {
      if (inFlight || documentHidden()) return;
      inFlight = true;
      // A failed read (null) is retried after a pause; the last frame stays.
      const reply = await port
        .readFrame(lastSeq.current, BROWSER_FRAME_POLL.waitMs)
        .catch(() => null);
      inFlight = false;
      adopt(reply);
      failures = reply !== null ? 0 : failures + 1;
      if (live) {
        timer = setTimeout(
          () => void poll(),
          framePauseMs(reply !== null, windowFocused(), failures)
        );
      }
    };
    const onVisibility = (): void => {
      if (documentHidden()) {
        if (timer) clearTimeout(timer);
        timer = null;
      } else if (!inFlight) {
        if (timer) clearTimeout(timer);
        void poll();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    void poll();
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", onVisibility);
      if (timer) clearTimeout(timer);
    };
  }, [port, visible, sessionKey, show, endSettling]);

  // Page-area size → the remote viewport (CSS px + backing scale ≤ 2).
  useEffect(() => {
    const el = pageRef.current;
    if (!visible || !el || typeof ResizeObserver === "undefined") return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    sentSize.current = "";
    const send = (): void => {
      const width = Math.round(el.clientWidth);
      const height = Math.round(el.clientHeight);
      if (width <= 0 || height <= 0) return;
      const scale = Math.min(2, typeof window === "undefined" ? 1 : window.devicePixelRatio || 1);
      const key = `${width}x${height}@${scale}`;
      if (key === sentSize.current) return;
      sentSize.current = key;
      beginSettling();
      port.resize(width, height, scale).catch(() => {
        // Lost: the next resize or poll sends it again.
        if (sentSize.current === key) sentSize.current = "";
        endSettling();
      });
    };
    sendSize.current = send;
    send();
    const observer = new ResizeObserver(() => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(send, BROWSER_FRAME_POLL.resizeDebounceMs);
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
      if (timer) clearTimeout(timer);
      if (sendSize.current === send) sendSize.current = null;
    };
  }, [port, visible, sessionKey, pageRef, beginSettling, endSettling]);

  return { frame, state, settling };
}

/** The page's input sender: one pump per visible pane + conversation; a copy / cut lands on the system clipboard. */
export function useBrowserInput(
  port: BrowserPanePort,
  visible: boolean,
  sessionKey: string | null
): (input: BrowserPaneUserInput) => void {
  const pump = useRef<BrowserInputPump | null>(null);
  useEffect(() => {
    if (!visible) return;
    const current = createBrowserInputPump((input) => port.input(input));
    pump.current = current;
    return () => {
      current.stop();
      if (pump.current === current) pump.current = null;
    };
  }, [port, visible, sessionKey]);
  return useCallback((input: BrowserPaneUserInput) => {
    const current = pump.current;
    if (!current) return;
    if (input.kind === "copy" || input.kind === "cut") writeClipboardWhenReady(current.ask(input));
    else current.send(input);
  }, []);
}
