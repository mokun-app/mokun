/**
 * Settings equivalence — skip no-op updateSettings apply paths.
 *
 * `restoreSettingsToNode` round-trips getSettings → updateSettings on every
 * runtime attach so Keychain secrets reach Node. When nothing changed, applying
 * it would rewrite disk, rebuild the gateway/WebSearch, and re-apply role
 * models on the connect critical path. Compare a normalized snapshot instead.
 */

import { defaultSettings, type AppSettings } from "../agent/theme.js";
import { API_KEY_FIELDS } from "./settings-redaction.js";

function sortedStrings(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim())
    .filter(Boolean)
    .sort();
}

/** Stable, comparable form — merges defaults and sorts list fields. */
export function normalizeSettingsForCompare(settings: AppSettings): AppSettings {
  const merged: AppSettings = { ...defaultSettings, ...settings };
  return {
    ...merged,
    allowedCommands: sortedStrings(merged.allowedCommands)
  };
}

export function settingsAreEquivalent(a: AppSettings, b: AppSettings): boolean {
  return (
    JSON.stringify(normalizeSettingsForCompare(a)) ===
    JSON.stringify(normalizeSettingsForCompare(b))
  );
}

/** True when provider identity / credentials / timeouts changed. */
export function providerConnectionChanged(a: AppSettings, b: AppSettings): boolean {
  if (a.provider !== b.provider) return true;
  if (a.providerUrl !== b.providerUrl) return true;
  if (a.requestTimeoutMs !== b.requestTimeoutMs) return true;
  if (a.maxRetries !== b.maxRetries) return true;
  if (a.subAgentProvider !== b.subAgentProvider) return true;
  for (const field of API_KEY_FIELDS) {
    if (a[field] !== b[field]) return true;
  }
  // Cloud / local base URLs that feed createGateway
  const urlFields: Array<keyof AppSettings> = [
    "anthropicBaseUrl",
    "openRouterBaseUrl",
    "openRouterProviderOrder",
    "ollamaBaseUrl",
    "lmStudioBaseUrl",
    "customProviderBaseUrl",
    "azureEndpoint",
    "azureDeployments"
  ];
  for (const field of urlFields) {
    if (a[field] !== b[field]) return true;
  }
  if (JSON.stringify(a.customProviders ?? []) !== JSON.stringify(b.customProviders ?? [])) {
    return true;
  }
  for (const map of ["providerApiKeys", "providerBaseUrls"] as const) {
    if (JSON.stringify(a[map] ?? {}) !== JSON.stringify(b[map] ?? {})) return true;
  }
  return false;
}
