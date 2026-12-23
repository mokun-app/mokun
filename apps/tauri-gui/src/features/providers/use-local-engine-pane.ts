/** Mokun's own models inside the Providers pane: they share the settings record on screen. */

import { useEffect, useMemo } from "react";
import type { LocalEngineStatus } from "../../domain/local-engine.js";
import {
  LOCAL_ENGINE_PROVIDER,
  type LocalModelPorts
} from "../local-models/local-model-actions.js";
import { useLocalModels, type LocalModels } from "../local-models/use-local-models.js";
import type { ProviderActions, ProviderSettingsActions } from "./provider-actions.js";
import { enabledModelsFrom } from "./provider-settings-model.js";
import type { ProviderPaneData } from "./use-provider-pane-data.js";
import type { ProviderPaneModel } from "./use-provider-pane-model.js";

export function useLocalEnginePane(input: {
  status: LocalEngineStatus | null;
  actions: ProviderActions;
  settingsActions: ProviderSettingsActions;
  onChanged: () => void;
  data: ProviderPaneData;
  model: ProviderPaneModel;
  /** The engine's page or the setup is on screen. */
  shown: boolean;
}): LocalModels {
  const { actions, settingsActions, onChanged, data, model } = input;
  const ports = useMemo<LocalModelPorts>(
    () => ({
      settings: settingsActions,
      syncToRuntime: async () => onChanged(),
      chooseModel: actions.chooseModel ?? (async () => false)
    }),
    [settingsActions, actions, onChanged]
  );
  const local = useLocalModels({
    status: input.status,
    actions: actions.localModels,
    ports,
    inUse: model.live.provider === LOCAL_ENGINE_PROVIDER ? model.live.model : null,
    active: input.shown,
    onSettingsChanged: () => void data.reload()
  });

  // The runtime puts an arrived model into the chat menu itself. Fewer models than
  // on screen is the pane's own edit on its way, which a read would undo.
  const offered =
    data.rows.find((row) => row.provider === LOCAL_ENGINE_PROVIDER)?.enabledModelCount ?? 0;
  useEffect(() => {
    const onScreen = enabledModelsFrom(data.latestSettings()).filter(
      (entry) => entry.provider === LOCAL_ENGINE_PROVIDER
    ).length;
    if (offered > onScreen) void data.reload();
    // Only a change in what the runtime offers asks.
  }, [offered]);

  return local;
}
