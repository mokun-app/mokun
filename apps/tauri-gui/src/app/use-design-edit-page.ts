/**
 * What the edit session reads of its page: whether the page declares tokens or tweaks, the tokens and
 * tweaks themselves, and the write that names the page state it was made against (`writeBaseline`).
 */

import { useCallback, useEffect, useRef, useState, type MutableRefObject } from "react";
import type { ChatStore } from "../application/chat-store.js";
import { readDesignTokens, type DesignTokenView } from "../domain/design-edit.js";
import { readDesignTweaks, type DesignTweakView } from "../domain/design-tweaks.js";
import { createFrameWrites, type DesignFrameWrites } from "../domain/design-frame-writes.js";
import { uiText } from "../i18n/ui-text.js";
import {
  pageControlsOf,
  requestDesignEdit,
  drawnByPage,
  holdsOnAnotherPage,
  writeBaseline,
  type DesignEditAnswer,
  type DesignWrite
} from "./design-edit-requests.js";
import { ipcFailure } from "./use-design-preview-actions.js";

/** Whether the page declares tokens or tweaks at all (null while unknown): Fine-tune waits on it. */
export function usePageControlFacts(
  chatStore: ChatStore,
  page: { sessionId: string; ref: string; modifiedAt?: number } | null
): { hasTokens: boolean | null } {
  const [facts, setFacts] = useState<{ hasTokens: boolean | null }>({ hasTokens: null });
  const pageKey = page ? `${page.sessionId}/${page.ref}` : null;
  useEffect(() => {
    setFacts({ hasTokens: null });
    if (!page) return;
    let cancelled = false;
    void chatStore
      .executeRaw("getDesignPageTokens", { sessionId: page.sessionId, path: page.ref })
      .then((outcome) => {
        if (cancelled) return;
        const tokens = outcome.kind === "ok" ? readDesignTokens(outcome.result).length : 0;
        const tweaks = outcome.kind === "ok" ? readDesignTweaks(outcome.result).length : 0;
        setFacts({ hasTokens: tokens > 0 || tweaks > 0 });
      });
    return () => {
      cancelled = true;
    };
    // A new version of the page may add or drop its tokens.
  }, [chatStore, pageKey, page?.modifiedAt]);
  return facts;
}

/** The page's tokens and tweaks for the Tweaks tab; `current` says the editing session that asked is still open. */
export async function loadPageControls(
  chatStore: ChatStore,
  page: { sessionId: string; ref: string },
  current: () => boolean,
  set: {
    setTokensLoading: (loading: boolean) => void;
    setError: (error: string) => void;
    setTweaks: (tweaks: DesignTweakView[]) => void;
    setTokens: (tokens: DesignTokenView[]) => void;
  }
): Promise<void> {
  const outcome = await chatStore.executeRaw("getDesignPageTokens", {
    sessionId: page.sessionId,
    path: page.ref
  });
  if (!current()) return;
  set.setTokensLoading(false);
  const failure = ipcFailure(outcome);
  if (failure) set.setError(failure);
  else if (outcome.kind === "ok") {
    const controls = pageControlsOf(outcome.result);
    set.setTweaks(controls.tweaks);
    set.setTokens(controls.tokens);
  }
}

/**
 * `editDesignPage` against the page state last seen (`writeBaseline`); each answer moves that state
 * (`knownAt`), which an editing session keeps as its own baseline.
 */
export function usePageWrite(
  chatStore: ChatStore,
  page: { sessionId: string; ref: string; modifiedAt?: number } | null,
  inSession: boolean
): {
  /** What the preview frame loads: told of every write, so it keeps a page that already shows it. */
  writes: DesignFrameWrites;
  /** `seen`: the page itself drew a gesture's change (false for one made beside it). */
  edit: (change: DesignWrite, preview: boolean, seen?: boolean) => Promise<DesignEditAnswer>;
  knownAt: MutableRefObject<number | undefined>;
} {
  const knownAt = useRef<number | undefined>(undefined);
  const [writes] = useState(createFrameWrites);
  const edit = useCallback(
    async (change: DesignWrite, preview: boolean, seen = true): Promise<DesignEditAnswer> => {
      if (!page) return { error: uiText("app.design.noPageShown") };
      const key = `${page.sessionId}/${page.ref}`;
      // In a session the page on screen is the one the change was made on, also after a load since the pick.
      const shown = inSession ? writes.shownAt(key) : undefined;
      let expected = writeBaseline(inSession, knownAt.current, page.modifiedAt);
      if (shown !== undefined && expected !== undefined) expected = Math.max(expected, shown);
      let answer = await requestDesignEdit(chatStore, page, change, preview, expected);
      let replayed = false;
      if (!preview && "error" in answer && answer.staleAt !== undefined) {
        knownAt.current = answer.staleAt;
        if (holdsOnAnotherPage(change)) {
          replayed = true;
          answer = await requestDesignEdit(chatStore, page, change, preview, answer.staleAt);
        }
      }
      if ("modifiedAtMs" in answer && answer.modifiedAtMs !== undefined) {
        knownAt.current = answer.modifiedAtMs;
      }
      if (!preview && !("error" in answer)) {
        writes.note(key, {
          based: expected,
          result: answer.modifiedAtMs,
          css: answer.css,
          drawn: !replayed && drawnByPage(change, answer.css, seen)
        });
      }
      return answer;
    },
    [chatStore, page, inSession, writes]
  );
  return { edit, knownAt, writes };
}
