/**
 * Composer-facing app state: the live working-folder path (display only; the
 * native grant sets it) and the Swift Think-pill state (provider-declared
 * variants + persisted mode). Extracted from `App.tsx`.
 */

import { useEffect, useState } from "react";
import type { ShellChatView } from "../application/chat-store.js";
import { clampThinkingMode } from "../domain/composer-affordances.js";
import { hydrateChatAppearancePrefs } from "../features/chat/chat-appearance-prefs.js";

export interface ComposerAppState {
  /** Current working-folder path of the focused chat (display only). */
  workingFolderPath: string | null;
  setWorkingFolderPath: (path: string | null) => void;
  thinkingVariants: Array<{ id: string; label: string }>;
  thinkingMode: string | null;
  setThinkingModeState: (mode: string | null) => void;
  /** Swift Appearance `showTokenCounts` (Appearance). Defaults true until settings load. */
  showTokenCounts: boolean;
}

export interface ComposerAppStateInput {
  view: ShellChatView;
  /** Load provider-declared thinking variants (ready-gated). */
  loadThinkingVariants: (target: { modelId?: string; provider?: string }) => Promise<{
    controllable?: boolean;
    levels?: Array<{ id: string; label: string }>;
    defaultLevelId?: string;
  } | null>;
  /** Load persisted settings for the current thinking mode. */
  loadSettings: () => Promise<Record<string, unknown> | null>;
  /** Gate on the transport handshake. */
  ready: boolean;
}

export function useComposerAppState(input: ComposerAppStateInput): ComposerAppState {
  const [workingFolderPath, setWorkingFolderPath] = useState<string | null>(null);
  const [thinkingVariants, setThinkingVariants] = useState<Array<{ id: string; label: string }>>(
    []
  );
  const [thinkingDefault, setThinkingDefault] = useState("");
  const [thinkingMode, setThinkingModeState] = useState<string | null>(null);
  const [showTokenCounts, setShowTokenCounts] = useState(true);

  const { activeModel, activeProvider } = input.view.models;

  // Thinking levels are per model: they refresh with the connection and with
  // every model switch (a stale list from the previous model would hide or
  // misstate the picker). The mode comes from settings.
  useEffect(() => {
    if (!input.ready) return;
    let current = true;
    void input
      .loadThinkingVariants({
        ...(activeModel ? { modelId: activeModel } : {}),
        ...(activeProvider ? { provider: activeProvider } : {})
      })
      .then((variants) => {
        if (current) {
          setThinkingVariants(variants?.controllable ? (variants.levels ?? []) : []);
          setThinkingDefault(variants?.defaultLevelId ?? "");
        }
      });
    return () => {
      current = false;
    };
  }, [input.ready, input.loadThinkingVariants, activeModel, activeProvider]);

  useEffect(() => {
    if (!input.ready) return;
    void input.loadSettings().then((settings) => {
      if (!settings) return;
      hydrateChatAppearancePrefs(settings);
      if (typeof settings.chatThinkingMode === "string" && settings.chatThinkingMode.length > 0) {
        setThinkingModeState(settings.chatThinkingMode);
      }
      if (typeof settings.showTokenCounts === "boolean") {
        setShowTokenCounts(settings.showTokenCounts);
      }
    });
  }, [input.ready, input.loadSettings]);

  // Live working-folder path mirrors the runtime snapshot (display only).
  useEffect(() => {
    setWorkingFolderPath(input.view.stream.workingFolder);
  }, [input.view.stream.workingFolder]);

  return {
    workingFolderPath,
    setWorkingFolderPath,
    thinkingVariants,
    // The runtime resolves the level the active model really runs at (the stored
    // choice, or the model's default when it lacks it); the local copy only
    // bridges the time before the first snapshot.
    thinkingMode: clampThinkingMode(
      input.view.models.chatThinkingEffective ?? thinkingMode,
      thinkingVariants,
      thinkingDefault
    ),
    setThinkingModeState,
    showTokenCounts
  };
}
