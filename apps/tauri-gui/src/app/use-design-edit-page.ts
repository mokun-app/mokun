/**
 * What the edit session reads of its page: whether the page declares tokens or tweaks, the tokens and
 * tweaks themselves, and the write that names the page state it was made against (`writeBaseline`).
 */

import { useCallback, useEffect, useRef, useState, type MutableRefObject } from "react";
import type { ChatStore } from "../application/chat-store.js";
import { readDesignTokens, type DesignTokenView } from "../domain/design-edit.js";
import { readDesignTweaks, type DesignTweakView } from "../domain/design-tweaks.js";
import { uiText } from "../i18n/ui-text.js";
import {
  pageControlsOf,
  requestDesignEdit,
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
  edit: (change: DesignWrite, preview: boolean) => Promise<DesignEditAnswer>;
  knownAt: MutableRefObject<number | undefined>;
} {
  const knownAt = useRef<number | undefined>(undefined);
  const edit = useCallback(
    async (change: DesignWrite, preview: boolean): Promise<DesignEditAnswer> => {
      if (!page) return { error: uiText("app.design.noPageShown") };
      const expected = writeBaseline(inSession, knownAt.current, page.modifiedAt);
      const answer = await requestDesignEdit(chatStore, page, change, preview, expected);
      if ("modifiedAtMs" in answer && answer.modifiedAtMs !== undefined) {
        knownAt.current = answer.modifiedAtMs;
      }
      return answer;
    },
    [chatStore, page, inSession]
  );
  return { edit, knownAt };
}
