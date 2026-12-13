/**
 * Composer `#file` / `@file` autocomplete state — Swift `ChatInputViewModel`
 * autocomplete (open on `#` or `@`, ↑↓ navigate, ⏎/Tab accept, Esc dismiss). The
 * token math lives in `domain/file-mention.ts`; ranking is the runtime's
 * `searchWorkspaceFiles` (debounced, stale replies dropped). Without a
 * `search` port the popup never opens.
 */

import type { KeyboardEvent, RefObject } from "react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  activeFileMention,
  applyFileMention,
  type FileMentionOptions,
  type FileMentionToken
} from "../../domain/file-mention.js";

export interface FileMentionHit {
  path: string;
  /** Matched character indices into `path` (runtime fuzzy match). */
  positions: readonly number[];
}

export type FileMentionSearch = (query: string) => Promise<ReadonlyArray<FileMentionHit>>;

/** Swift `FileAutocompletePopup.maxVisible`. */
export const FILE_MENTION_LIMIT = 8;
const SEARCH_DEBOUNCE_MS = 80;

export interface FileMentionState {
  open: boolean;
  query: string;
  hits: ReadonlyArray<FileMentionHit>;
  activeIndex: number;
  /** Call from the draft `onChange` with the new value. */
  track: (value: string) => void;
  /** Handles popup keys; true when the event was consumed. */
  onKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => boolean;
  accept: (hit: FileMentionHit) => void;
}

export function useFileMention(
  search: FileMentionSearch | undefined,
  draft: string,
  setDraft: (value: string) => void,
  inputRef: RefObject<HTMLTextAreaElement | null>,
  options: FileMentionOptions = {}
): FileMentionState {
  const [token, setToken] = useState<FileMentionToken | null>(null);
  const [hits, setHits] = useState<ReadonlyArray<FileMentionHit>>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [dismissedStart, setDismissedStart] = useState<number | null>(null);
  const pendingCaret = useRef<number | null>(null);
  const requestId = useRef(0);

  // A leading `@` an agent handle completes is the agent palette's, whichever draft the token came from.
  const agentOwns =
    token?.trigger === "@" && token.start === 0 && options.leadingAtIsAgent === true;
  const query = token && !agentOwns ? token.query : null;
  useEffect(() => {
    const id = ++requestId.current;
    if (!search || query === null || query.trim() === "") {
      setHits([]);
      return;
    }
    const timer = setTimeout(() => {
      search(query)
        .then((result) => {
          if (id === requestId.current) setHits(result.slice(0, FILE_MENTION_LIMIT));
        })
        .catch(() => {
          if (id === requestId.current) setHits([]);
        });
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [search, query]);

  useLayoutEffect(() => {
    const caret = pendingCaret.current;
    const el = inputRef.current;
    if (caret === null || !el) return;
    pendingCaret.current = null;
    el.setSelectionRange(caret, caret);
  }, [draft, inputRef]);

  // A draft replaced from outside (send, seed) drops a stale token.
  const open =
    Boolean(search) &&
    token !== null &&
    dismissedStart !== token.start &&
    !agentOwns &&
    draft[token.start] === token.trigger;
  const active = hits.length === 0 ? -1 : Math.min(activeIndex, hits.length - 1);

  const close = (): void => {
    setToken(null);
    setHits([]);
    setActiveIndex(0);
  };

  const track = (value: string): void => {
    if (!search) return;
    const caret = inputRef.current?.selectionStart ?? value.length;
    const next = activeFileMention(value, caret);
    setToken(next);
    setActiveIndex(0);
    if (next === null || next.start !== dismissedStart) setDismissedStart(null);
  };

  const accept = (hit: FileMentionHit): void => {
    if (!token) return;
    const applied = applyFileMention(draft, token, hit.path);
    pendingCaret.current = applied.caret;
    setDraft(applied.text);
    close();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): boolean => {
    if (!open || !token) return false;
    if (event.key === "Escape") {
      event.preventDefault();
      setDismissedStart(token.start);
      return true;
    }
    if (hits.length === 0) return false;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActiveIndex(Math.max(0, Math.min(hits.length - 1, active + step)));
      return true;
    }
    if ((event.key === "Enter" && !event.shiftKey) || event.key === "Tab") {
      event.preventDefault();
      const hit = hits[active];
      if (hit) accept(hit);
      return true;
    }
    return false;
  };

  return { open, query: query ?? "", hits, activeIndex: active, track, onKeyDown, accept };
}
