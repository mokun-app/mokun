/** Which of Mokun's own models stand in the chat menu. */

import type { AppSettings } from "../settings/app-settings.js";
import { hasSelectedProvider } from "../models/role-provider-policy.js";
import { enabledModelsForPicker } from "../settings/provider-catalog-settings.js";
import { LOCAL_ENGINE_PROVIDER_ID } from "./local-engine-settings.js";

const isModel =
  (modelId: string) =>
  ({ provider, model }: { provider: string; model: string }): boolean =>
    provider === LOCAL_ENGINE_PROVIDER_ID && model === modelId;

/** Adds the model; where no model was chosen yet, new chats start with it. */
export function withOfferedModel(settings: AppSettings, modelId: string): AppSettings {
  const enabled = enabledModelsForPicker(settings);
  const chosen = hasSelectedProvider(settings)
    ? {}
    : { provider: LOCAL_ENGINE_PROVIDER_ID, defaultModel: modelId };
  if (enabled.some(isModel(modelId))) return { ...settings, ...chosen };
  const enabledModels = [...enabled, { provider: LOCAL_ENGINE_PROVIDER_ID, model: modelId }];
  return { ...settings, enabledModels, ...chosen };
}

/** Takes the model out; a default that pointed at it is chosen anew like after removing a provider. */
export function withoutOfferedModel(settings: AppSettings, modelId: string): AppSettings {
  const gone = isModel(modelId);
  const { provider = "", defaultModel = "" } = settings;
  return {
    ...settings,
    enabledModels: enabledModelsForPicker(settings).filter((entry) => !gone(entry)),
    ...(gone({ provider, model: defaultModel }) ? { provider: "", defaultModel: "" } : {})
  };
}
