/**
 * Model and settings commands: the settings form's model identity, the
 * provider-grouped model options, model selection, and the settings /
 * thinking-mode reads and writes.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ChatStore, ShellChatView } from "../application/chat-store.js";
import {
  INITIAL_SETTINGS,
  modelSubmitFailed,
  modelSubmitStarted,
  settingsModelsSynced,
  type SettingsState
} from "../application/settings-store.js";
import { requireDone } from "../application/command-outcome.js";
import { writeSettingsPatch } from "../application/settings-write.js";
import type { SettingsRecordPort } from "../features/settings/save-settings-patch.js";
import { isRecord } from "../domain/is-record.js";
import { hydrateChatAppearancePrefs } from "../features/chat/chat-appearance-prefs.js";
import {
  catalogInputsChanged,
  catalogModelOptions,
  type ProviderModelOption
} from "../features/providers/model-catalog.js";
import { uiText } from "../i18n/ui-text.js";

export function useModelSettingsCommands(
  chatStore: ChatStore,
  view: ShellChatView,
  ready: boolean
) {
  const [settings, setSettings] = useState<SettingsState>(INITIAL_SETTINGS);
  const [catalogSettings, setCatalogSettings] = useState<Record<string, unknown> | null>(null);
  const [activeProvider, setActiveProvider] = useState<string | null>(null);
  const catalogRead = useRef(catalogSettings);
  catalogRead.current = catalogSettings;

  // Snapshot model identity flows into the settings form; confirms clear the
  // pending switch, fresh truth clears sticky errors.
  useEffect(() => {
    setSettings((prev) =>
      settingsModelsSynced(prev, {
        activeModel: view.models.activeModel,
        availableModels: view.models.availableModels
      })
    );
  }, [view.models]);

  // The composer groups enabled catalog entries by provider. The runtime
  // snapshot still exposes its legacy string list for compatibility; this
  // read-through projects the canonical settings entries through the one
  // catalog owner (`model-catalog.ts`).
  const refreshCatalog = useCallback(async (): Promise<boolean> => {
    const outcome = await chatStore.executeRaw("getSettings", undefined);
    if (outcome.kind !== "ok" || !isRecord(outcome.result)) return false;
    const provider = typeof outcome.result.provider === "string" ? outcome.result.provider : "";
    setActiveProvider(provider || null);
    const record = outcome.result;
    setCatalogSettings((prev) =>
      prev !== null && JSON.stringify(prev) === JSON.stringify(record) ? prev : record
    );
    return true;
  }, [chatStore]);

  useEffect(() => {
    if (!ready) return;
    void refreshCatalog();
  }, [refreshCatalog, ready]);

  const unavailableModels = view.stream.unavailableModels;
  const modelChoices = view.stream.modelChoices;
  const modelOptions: ProviderModelOption[] = useMemo(
    () =>
      modelChoices && modelChoices.length > 0
        ? modelChoices
        : catalogSettings
          ? catalogModelOptions(catalogSettings, unavailableModels)
          : [],
    [catalogSettings, unavailableModels, modelChoices]
  );

  const selectModel = useCallback(
    async (model: string, provider?: string, sessionId?: string): Promise<string | null> => {
      setSettings((prev) => modelSubmitStarted(prev, model));
      let selectedProvider = provider;
      if (!selectedProvider) {
        const settingsOutcome = await chatStore.executeRaw("getSettings", undefined);
        const record = settingsOutcome.kind === "ok" ? settingsOutcome.result : null;
        if (isRecord(record) && typeof record.provider === "string" && record.provider.trim()) {
          selectedProvider = record.provider.trim();
        }
      }
      if (selectedProvider) setActiveProvider(selectedProvider);
      const outcome = await chatStore.executeRaw(
        "setModel",
        { model, ...(selectedProvider ? { provider: selectedProvider } : {}) },
        sessionId ? { sessionId } : undefined
      );
      const result = outcome.kind === "ok" ? outcome.result : null;
      if (!isRecord(result) || result.success !== true) {
        const reason =
          outcome.kind !== "ok"
            ? outcome.message
            : isRecord(result) && typeof result.reason === "string"
              ? result.reason
              : uiText("app.errors.modelChange");
        setSettings((prev) => modelSubmitFailed(prev, reason));
        return reason;
      }
      return null;
    },
    [chatStore]
  );

  const loadSettings = useCallback(async (): Promise<Record<string, unknown> | null> => {
    const outcome = await chatStore.executeRaw("getSettings", undefined);
    return outcome.kind === "ok" && isRecord(outcome.result) ? outcome.result : null;
  }, [chatStore]);

  const saveSettings = useCallback<SettingsRecordPort["save"]>(
    async (next, patch) => {
      await writeSettingsPatch(chatStore, patch, () => next);
      // Live consumers (transcript reveal, desk pet, notification level) read the mirror.
      hydrateChatAppearancePrefs(next);
      // A saved provider or model must reach the composer picker.
      if (catalogInputsChanged(catalogRead.current, next)) await refreshCatalog();
    },
    [chatStore, refreshCatalog]
  );

  const loadThinkingVariants = useCallback(
    async (target: { modelId?: string; provider?: string }) => {
      const outcome = await chatStore.executeRaw("getThinkingVariants", target);
      if (outcome.kind !== "ok" || !isRecord(outcome.result)) return null;
      const result = outcome.result;
      const levels = Array.isArray(result.levels)
        ? result.levels.flatMap((level) =>
            isRecord(level) && typeof level.id === "string" && typeof level.label === "string"
              ? [{ id: level.id, label: level.label }]
              : []
          )
        : [];
      return {
        controllable: result.controllable === true,
        levels,
        helpText: typeof result.helpText === "string" ? result.helpText : "",
        designLevelId: typeof result.designLevelId === "string" ? result.designLevelId : null
      };
    },
    [chatStore]
  );

  const setThinkingMode = useCallback(
    async (mode: string): Promise<void> => {
      requireDone(await chatStore.command("setChatThinkingMode", { mode }));
    },
    [chatStore]
  );

  const setDesignThinkingMode = useCallback(
    async (mode: string, target: { modelId: string; provider?: string }): Promise<void> => {
      requireDone(
        await chatStore.command("setChatThinkingMode", {
          mode,
          designModel: target.modelId,
          ...(target.provider ? { provider: target.provider } : {})
        })
      );
    },
    [chatStore]
  );

  return {
    settings,
    modelOptions,
    activeProvider,
    selectModel,
    loadSettings,
    saveSettings,
    loadThinkingVariants,
    setThinkingMode,
    setDesignThinkingMode
  };
}
