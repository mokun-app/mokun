/**
 * In-thread find state for `ChatView` (Swift `TranscriptFind` + the sessionId
 * dismissal in `ChatViewTimeline`): open flag, query, active hit and the
 * older-page expansion. The `find-in-thread` command raises
 * `FIND_IN_THREAD_EVENT`; dismissing or switching the focused session clears
 * everything, and the transcript only follows a hit while the bar is open.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  findMatchMessageIds,
  shouldExpandFindIntoOlderPages,
  stepMatchIndex
} from "../../domain/transcript-find.js";
import { useDismissable } from "../../ui/accessibility/use-dismissable.js";
import { FIND_IN_THREAD_EVENT } from "../shell/document-commands.js";

export interface TranscriptFindInput {
  messages: readonly unknown[];
  sessionId: string | null;
  /** The transcript is on screen: the command opens the bar only then. */
  enabled: boolean;
  olderAvailable: boolean;
  onLoadOlder?: (() => Promise<void>) | undefined;
}

export interface TranscriptFind {
  open: boolean;
  query: string;
  index: number;
  matchCount: number;
  /** The active hit while the bar is open; null otherwise. */
  focusMessageId: string | null;
  setQuery: (query: string) => void;
  step: (direction: 1 | -1) => void;
  dismiss: () => void;
}

export function useTranscriptFind(input: TranscriptFindInput): TranscriptFind {
  const { messages, sessionId, enabled, olderAvailable, onLoadOlder } = input;
  const [open, setOpen] = useState(false);
  const [query, setQueryState] = useState("");
  const [index, setIndex] = useState(0);
  const pagesRef = useRef(0);
  const dismiss = useCallback(() => {
    setOpen(false);
    setQueryState("");
    setIndex(0);
    pagesRef.current = 0;
  }, []);

  const [seenSession, setSeenSession] = useState(sessionId);
  if (seenSession !== sessionId) {
    setSeenSession(sessionId);
    dismiss();
  }

  useEffect(() => {
    const onFind = (): void => {
      if (enabled) setOpen(true);
    };
    document.addEventListener(FIND_IN_THREAD_EVENT, onFind);
    return () => document.removeEventListener(FIND_IN_THREAD_EVENT, onFind);
  }, [enabled]);
  useDismissable(null, { active: open, onEscape: dismiss });

  const matchIds = useMemo(
    () => (open ? findMatchMessageIds(messages, query) : []),
    [open, messages, query]
  );
  const matchCount = matchIds.length;
  const focusMessageId =
    matchCount > 0 ? (matchIds[Math.min(index, matchCount - 1)] ?? null) : null;

  // Swift `expandFindIntoOlderPages`: no hit in the loaded window pages older
  // history until one appears or the cap.
  useEffect(() => {
    if (!open || query.trim().length === 0 || matchCount > 0) {
      pagesRef.current = 0;
      return;
    }
    if (
      !onLoadOlder ||
      !shouldExpandFindIntoOlderPages({
        findPresented: open,
        query,
        matchCount,
        olderAvailable,
        pagesLoaded: pagesRef.current
      })
    ) {
      return;
    }
    pagesRef.current += 1;
    void onLoadOlder();
  }, [open, query, matchCount, olderAvailable, onLoadOlder, messages]);

  return {
    open,
    query,
    index,
    matchCount,
    focusMessageId,
    setQuery: (next) => {
      setQueryState(next);
      setIndex(0);
    },
    step: (direction) => setIndex((current) => stepMatchIndex(current, matchCount, direction)),
    dismiss
  };
}
