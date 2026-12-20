/**
 * Mounts the secret-store question over the workspace shell once the runtime is connected;
 * it waits while onboarding or the code start screen is up.
 */

import type { JSX } from "react";
import { useMemo } from "react";
import { useChatSelector } from "../application/chat-store-hooks.js";
import type { ChatStoreView } from "../application/chat-store-view.js";
import { SecretStorePrompt } from "../features/providers/SecretStorePrompt.js";
import type { ThemeMode } from "../ui/theme/tokens.js";
import { useChatStore } from "./AppProviders.js";
import { secretStoreActionsFor } from "./secret-store-ipc-actions.js";

const selectReady = (view: ChatStoreView): boolean => view.connection === "ready";

export function SecretStorePromptHost({
  mode,
  coveredByOtherScreen
}: {
  mode: ThemeMode;
  coveredByOtherScreen: boolean;
}): JSX.Element {
  const store = useChatStore();
  const actions = useMemo(() => secretStoreActionsFor(store), [store]);
  const ready = useChatSelector(store, selectReady);
  return (
    <SecretStorePrompt mode={mode} actions={actions} suppressed={!ready || coveredByOtherScreen} />
  );
}
