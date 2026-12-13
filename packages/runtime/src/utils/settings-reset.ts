/**
 * Build settings for "Reset to defaults" while preserving configured API keys
 * and local provider URLs so users are not locked out of cloud providers.
 */

import { defaultSettings, type AppSettings } from "../agent/theme.js";
import { API_KEY_FIELDS } from "./settings-redaction.js";

const PRESERVE_CONNECTION_FIELDS = [
  ...API_KEY_FIELDS,
  "providerUrl",
  "anthropicBaseUrl",
  "openRouterBaseUrl",
  "ollamaBaseUrl",
  "lmStudioBaseUrl",
  "customProviderBaseUrl",
  "provider"
] as const satisfies ReadonlyArray<keyof AppSettings>;

export function buildResetSettings(current: AppSettings): AppSettings {
  const next: AppSettings = {
    ...defaultSettings,
    // Keep the active default model empty so Providers re-pick; role overrides clear.
    defaultModel: "",
    subAgentModel: "",
    subAgentProvider: "",
    themeId: "system"
  };
  if (current.activeSessionId) {
    next.activeSessionId = current.activeSessionId;
  }

  for (const field of PRESERVE_CONNECTION_FIELDS) {
    const value = current[field];
    if (typeof value === "string" && value.length > 0) Object.assign(next, { [field]: value });
  }
  if (Array.isArray(current.customProviders) && current.customProviders.length > 0) {
    next.customProviders = current.customProviders;
  }
  if (Array.isArray(current.enabledModels) && current.enabledModels.length > 0) {
    next.enabledModels = current.enabledModels;
  }
  if (Array.isArray(current.providerOrder) && current.providerOrder.length > 0) {
    next.providerOrder = current.providerOrder;
  }

  return next;
}
