/**
 * Remove or rename a design system of the runtime's library; the pack reloads
 * after either, so the catalog shows what the runtime kept.
 */

import { useCallback } from "react";
import type { ChatStore } from "../application/chat-store.js";
import { isRecord } from "../domain/is-record.js";
import { unknownErrorMessage } from "../domain/unknown-error.js";
import { uiText } from "../i18n/ui-text.js";
import { ipcFailure } from "./use-design-preview-actions.js";

export function useDesignSystemLibraryActions(input: {
  chatStore: ChatStore;
  reloadPack: () => Promise<void>;
  setError: (error: string | null) => void;
  /** A renamed system's catalog pictures are drawn from its title: they load again. */
  forgetSystemPictures?: ((id: string) => void) | undefined;
}): {
  removeDesignSystem: (id: string) => void;
  /** False when the runtime refused (the reason is the tab's error). */
  renameDesignSystem: (id: string, title: string) => Promise<boolean>;
} {
  const { chatStore, reloadPack, setError, forgetSystemPictures } = input;
  const removeDesignSystem = useCallback(
    (id: string): void => {
      setError(null);
      void chatStore
        .executeRaw("removeDesignSystem", { id })
        .then((outcome) => {
          const failure = ipcFailure(outcome);
          const result = outcome.kind === "ok" && isRecord(outcome.result) ? outcome.result : null;
          if (failure || result?.success !== true) {
            setError(failure ?? uiText("app.design.systemNotRemoved"));
          }
        })
        .catch((cause: unknown) => setError(unknownErrorMessage(cause)))
        .finally(() => void reloadPack());
    },
    [chatStore, reloadPack, setError]
  );

  const renameDesignSystem = useCallback(
    async (id: string, title: string): Promise<boolean> => {
      setError(null);
      let renamed = false;
      try {
        const outcome = await chatStore.command("renameDesignSystem", { id, title });
        if (outcome.kind === "refused")
          setError(outcome.reason || uiText("app.design.systemNotRenamed"));
        else renamed = true;
      } catch (cause) {
        setError(unknownErrorMessage(cause));
      }
      if (renamed) forgetSystemPictures?.(id);
      await reloadPack();
      return renamed;
    },
    [chatStore, reloadPack, setError, forgetSystemPictures]
  );

  return { removeDesignSystem, renameDesignSystem };
}
