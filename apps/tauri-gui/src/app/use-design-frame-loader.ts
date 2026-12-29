/**
 * What the native Design preview frame loads (`use-design-frame.ts`): which
 * staged URL it shows and when it loads again. Rust stages the opened page
 * (`stageDesignPreview` → a `mokun-design:` URL whose token reaches the page's
 * folder); an earlier version is the same URL with `version=`, the draft of a
 * page still being written the same URL with `draft=1&rev=`.
 *
 * The frame navigates only when the wanted page, version or draft differs from
 * what it shows (a followed link is already there), when the shown file
 * changes (`modifiedAt`), and on `reload()`; the scroll the agent last
 * reported is restored once the reloaded page says `ready`. A draft is loaded
 * again per revision no more often than the draft minimum gap, and when it
 * ends the page itself loads once more. A page that never says `ready` ends
 * in `error` once the wait is over; a reload clears it.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import { DESIGN_FRAME_READY_TIMEOUT_MS, designFrameSrc } from "../domain/design-frame-url.js";
import { unknownErrorMessage } from "../domain/unknown-error.js";
import { uiText } from "../i18n/ui-text.js";
import { useFrameNavigation } from "./use-design-frame-navigation.js";
import type { DesignFrameWrites } from "../domain/design-frame-writes.js";

/** Rust's staging of a page (absent without the desktop bridge). */
export interface DesignFramePort {
  stage: (connectionId: string, sessionId: string, pageRef: string) => Promise<string>;
  release: (url: string) => Promise<void>;
}

export interface FrameLoaderInput {
  port?: DesignFramePort | undefined;
  connectionId: string | null;
  /** The page the host shows: the picked page, or the file a link inside it led to. */
  page: { sessionId: string; ref: string; modifiedAt?: number } | null;
  /** The earlier version shown instead of the current file; null: the current file. */
  version: string | null;
  /** The page Mokun is writing now: shown in place of `page` while it streams; null: none. */
  draft?: { sessionId: string; ref: string; revision: number } | null | undefined;
  /** The user is typing into the page: another writer's change of it waits. */
  typing?: boolean | undefined;
  /** This client's own writes, which the loaded page may already show; absent: every write loads. */
  writes?: DesignFrameWrites | undefined;
}

/** A load of this page starts. */
export type OnFrameOpen = (target: { sessionId: string; ref: string }) => void;

/** The staged page the frame's token belongs to (the page the host opened). */
export interface StagedFrame {
  port: DesignFramePort;
  connectionId: string;
  sessionId: string;
  ref: string;
  url: string;
}

/** What the frame shows, or is loading: connection, `<session>/<ref>`, version. */
export interface FrameShowing {
  connectionId: string;
  key: string;
  version: string | null;
  /** The draft revision on screen; null: the page itself. */
  revision: number | null;
}

const ignore = (): undefined => undefined;

/** The wait for a page's `ready`: armed per load, cleared by the answer. */
function useReadyTimer(): { arm: (onTimeout: () => void) => void; clear: () => void } {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clear = useCallback((): void => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  }, []);
  const arm = useCallback(
    (onTimeout: () => void): void => {
      clear();
      timer.current = setTimeout(() => {
        timer.current = null;
        onTimeout();
      }, DESIGN_FRAME_READY_TIMEOUT_MS);
    },
    [clear]
  );
  return useMemo(() => ({ arm, clear }), [arm, clear]);
}

/** The refs the agent-message handler of `useDesignFrame` reads and moves. */
export interface FrameLoadState {
  lastScroll: MutableRefObject<{ x: number; y: number }>;
  /** The scroll to restore once the reloaded page says `ready`. */
  restore: MutableRefObject<{ x: number; y: number } | null>;
  staged: MutableRefObject<StagedFrame | null>;
  showing: MutableRefObject<FrameShowing | null>;
  /** The load the frame should show (null while staging): a `ready` of any other is a document gone. */
  expected: MutableRefObject<number | null>;
  /** When the load in `expected` was handed to the frame (`performance.now()`): what a paint moment is measured against. */
  openedAt: MutableRefObject<number>;
}

export interface FrameLoader {
  src: string | null;
  error: string | null;
  setError: (error: string | null) => void;
  reload: () => void;
  clearReadyTimer: () => void;
  state: FrameLoadState;
}

export function useFrameLoader(input: FrameLoaderInput, onOpen: OnFrameOpen): FrameLoader {
  const [src, setSrc] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const lastScroll = useRef({ x: 0, y: 0 });
  const restore = useRef<{ x: number; y: number } | null>(null);
  const staged = useRef<StagedFrame | null>(null);
  const showing = useRef<FrameShowing | null>(null);
  // Every open bumps it (a staging that lost the race is released); `shows` numbers
  // the loads (`r=` in the src).
  const opens = useRef(0);
  const shows = useRef(0);
  const expected = useRef<number | null>(null);
  const openedAt = useRef(0);
  const readyTimer = useReadyTimer();
  const lastDraftLoad = useRef<number | null>(null);

  const desired = useRef(input);
  desired.current = input;
  const opened = useRef(onOpen);
  opened.current = onOpen;

  const clearReadyTimer = readyTimer.clear;

  const dropStaged = useCallback((): void => {
    opens.current += 1;
    clearReadyTimer();
    const previous = staged.current;
    staged.current = null;
    showing.current = null;
    expected.current = null;
    if (previous) void previous.port.release(previous.url).catch(ignore);
  }, [clearReadyTimer]);
  useEffect(() => dropStaged, [dropStaged]);

  // Load `target` at `version` in the frame; the same staged page reuses its
  // token unless `restage` asks for a new one (a reload: the old may be gone).
  const open = useCallback(
    (
      target: { sessionId: string; ref: string },
      at: string | null,
      keepScroll: boolean,
      restage = false,
      draftRevision: number | null = null
    ) => {
      const { port: to, connectionId: connection } = desired.current;
      if (!to || !connection) return;
      restore.current = keepScroll ? { ...lastScroll.current } : null;
      if (!keepScroll) lastScroll.current = { x: 0, y: 0 };
      opened.current(target);
      if (draftRevision !== null) lastDraftLoad.current = Date.now();
      showing.current = {
        connectionId: connection,
        key: `${target.sessionId}/${target.ref}`,
        version: at,
        revision: draftRevision
      };
      const generation = ++opens.current;
      expected.current = null;
      const show = (url: string): void => {
        const load = shows.current;
        expected.current = load;
        openedAt.current = performance.now();
        setError(null);
        setSrc(designFrameSrc(url, at, load, draftRevision));
        shows.current += 1;
        readyTimer.arm(() => {
          if (expected.current === load && generation === opens.current) {
            setError(uiText("design.frame.loadTimeout"));
          }
        });
      };
      const current = staged.current;
      if (
        !restage &&
        current &&
        current.port === to &&
        current.connectionId === connection &&
        current.sessionId === target.sessionId &&
        current.ref === target.ref
      ) {
        show(current.url);
        return;
      }
      // The page on screen stays while the next one is staged: the frame swaps once that one is up.
      clearReadyTimer();
      setError(null);
      void to
        .stage(connection, target.sessionId, target.ref)
        .then((url) => {
          if (generation !== opens.current) {
            void to.release(url).catch(ignore);
            return;
          }
          const previous = staged.current;
          staged.current = { port: to, connectionId: connection, ...target, url };
          if (previous) void previous.port.release(previous.url).catch(ignore);
          show(url);
        })
        .catch((cause: unknown) => {
          if (generation !== opens.current) return;
          setSrc(null);
          setError(unknownErrorMessage(cause));
        });
    },
    [clearReadyTimer, readyTimer]
  );

  const clear = useCallback((): void => {
    dropStaged();
    setSrc(null);
    setError(null);
  }, [dropStaged]);
  useFrameNavigation(input, { desired, showing, lastDraftLoad, open, clear });

  // An explicit reload: the shown page, its version and scroll.
  const reload = useCallback((): void => {
    const { page: wanted, version: at } = desired.current;
    if (wanted) open(wanted, at, true, true);
  }, [open]);

  return {
    src,
    error,
    setError,
    reload,
    clearReadyTimer,
    state: { lastScroll, restore, staged, showing, expected, openedAt }
  };
}
