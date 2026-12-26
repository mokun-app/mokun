/**
 * The provider catalog inside the settings: custom endpoint slots, checked
 * models with their overrides, the Providers list order and their migration
 * from the single URL/key fields.
 */

import type { AppSettings } from "./app-settings.js";
import type { CustomProviderSlot, EnabledProviderModel } from "./provider-entry-types.js";
import { defaultProviderId } from "../models/role-provider-policy.js";
import {
  declaredOverrideKey,
  setDeclaredModelOverrides,
  type DeclaredModelOverride
} from "../models/model-identity.js";
import {
  LEGACY_CUSTOM_SLOT_ID,
  customProviderWireId,
  parseCustomSlotId
} from "../models/custom-provider-id.js";

function normalizeSlot(raw: CustomProviderSlot): CustomProviderSlot | undefined {
  const id = String(raw.id ?? "").trim() || LEGACY_CUSTOM_SLOT_ID;
  const name =
    String(raw.name ?? "").trim() || (id === LEGACY_CUSTOM_SLOT_ID ? "Custom" : "Custom");
  const baseUrl = String(raw.baseUrl ?? "").trim();
  const apiKey = String(raw.apiKey ?? "").trim();
  return {
    id,
    name,
    baseUrl,
    ...(apiKey ? { apiKey } : {})
  };
}

export function listCustomProviderSlots(settings: Partial<AppSettings>): CustomProviderSlot[] {
  const raw = Array.isArray(settings.customProviders) ? settings.customProviders : [];
  const seen = new Set<string>();
  const slots: CustomProviderSlot[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const slot = normalizeSlot(entry);
    if (!slot || seen.has(slot.id)) continue;
    seen.add(slot.id);
    slots.push(slot);
  }
  return slots;
}

/** Resolve the custom slot for `custom` or `custom:<id>`. */
export function resolveCustomSlot(
  settings: Partial<AppSettings>,
  provider: string
): CustomProviderSlot | undefined {
  const slotId = parseCustomSlotId(provider);
  if (!slotId) return undefined;
  const slots = listCustomProviderSlots(settings);
  const match = slots.find((slot) => slot.id === slotId);
  if (match) return match;
  if (slotId === LEGACY_CUSTOM_SLOT_ID) {
    const baseUrl = String(settings.customProviderBaseUrl ?? settings.providerUrl ?? "").trim();
    const apiKey = String(settings.customProviderApiKey ?? settings.providerApiKey ?? "").trim();
    return {
      id: LEGACY_CUSTOM_SLOT_ID,
      name: "Custom",
      baseUrl,
      ...(apiKey ? { apiKey } : {})
    };
  }
  return undefined;
}

export function enabledModelsForPicker(settings: Partial<AppSettings>): EnabledProviderModel[] {
  const raw = Array.isArray(settings.enabledModels) ? settings.enabledModels : [];
  const seen = new Set<string>();
  const catalog: EnabledProviderModel[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const provider = String(entry.provider ?? "").trim();
    const model = String(entry.model ?? "").trim();
    if (!provider || !model) continue;
    const key = `${provider}\0${model}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const contextTokens = overrideTokens(entry.contextTokens);
    const outputTokens = overrideTokens(entry.outputTokens);
    const ref = typeof entry.ref === "string" ? entry.ref.trim() : "";
    const label = typeof entry.label === "string" ? entry.label.trim() : "";
    catalog.push({
      provider,
      model,
      ...(contextTokens ? { contextTokens } : {}),
      ...(outputTokens ? { outputTokens } : {}),
      ...(ref && ref !== model ? { ref } : {}),
      ...(label && label !== model ? { label } : {})
    });
  }
  return catalog;
}

function overrideTokens(value: unknown): number | undefined {
  const parsed = typeof value === "string" ? Number(value) : value;
  return typeof parsed === "number" && Number.isFinite(parsed) && parsed >= 1_024
    ? Math.floor(parsed)
    : undefined;
}

/**
 * Hand the per-model overrides of the checked models to the model identity
 * owner — bound to their provider, and by bare id for lookups that do not
 * know the provider (the first checked entry of an id wins there).
 */
export function declareEnabledModelOverrides(settings: Partial<AppSettings>): void {
  const table: Record<string, DeclaredModelOverride> = {};
  for (const entry of enabledModelsForPicker(settings)) {
    const override: DeclaredModelOverride = {
      ...(entry.contextTokens ? { contextTokens: entry.contextTokens } : {}),
      ...(entry.outputTokens ? { outputTokens: entry.outputTokens } : {}),
      ...(entry.ref ? { ref: entry.ref } : {})
    };
    if (Object.keys(override).length === 0) continue;
    table[declaredOverrideKey(entry.provider, entry.model)] = override;
    table[entry.model] ??= override;
  }
  setDeclaredModelOverrides("settings", table);
}

/**
 * The Providers list's order of a settings file that predates it: providers by
 * first appearance among the checked models, then the custom slots. A list
 * that exists is kept as it is.
 */
function migratedProviderOrder(settings: AppSettings): string[] {
  const existing = Array.isArray(settings.providerOrder)
    ? settings.providerOrder.filter(
        (id): id is string => typeof id === "string" && id.trim() !== ""
      )
    : [];
  if (existing.length > 0) return existing;
  const order = new Set<string>(enabledModelsForPicker(settings).map((entry) => entry.provider));
  for (const slot of listCustomProviderSlots(settings)) {
    if (slot.id !== LEGACY_CUSTOM_SLOT_ID || slot.baseUrl || slot.apiKey) {
      order.add(customProviderWireId(slot.id));
    }
  }
  return [...order];
}

/**
 * Seed custom slots from legacy URL/key fields and the chat catalog from
 * `defaultModel` so existing setups appear in the picker.
 */
export function migrateProviderCatalog(settings: AppSettings): AppSettings {
  const slots = listCustomProviderSlots(settings);
  const legacyUrl = String(settings.customProviderBaseUrl ?? "").trim();
  const legacyKey = String(settings.customProviderApiKey ?? "").trim();
  const liveProvider = defaultProviderId(settings);
  const hasDefault = slots.some((slot) => slot.id === LEGACY_CUSTOM_SLOT_ID);
  // Only the legacy `custom` card maps to the default slot — extra `custom:<id>`
  // slots must not invent an empty default entry.
  const needsLegacySlot = Boolean(legacyUrl || legacyKey) || liveProvider === "custom";
  if (!hasDefault && needsLegacySlot) {
    slots.unshift({
      id: LEGACY_CUSTOM_SLOT_ID,
      name: "Custom",
      baseUrl: legacyUrl,
      ...(legacyKey ? { apiKey: legacyKey } : {})
    });
  } else if (hasDefault) {
    const index = slots.findIndex((slot) => slot.id === LEGACY_CUSTOM_SLOT_ID);
    const current = slots[index];
    if (current) {
      slots[index] = {
        ...current,
        baseUrl: current.baseUrl || legacyUrl,
        ...(current.apiKey || legacyKey ? { apiKey: current.apiKey || legacyKey } : {})
      };
    }
  }

  const defaultSlot = slots.find((slot) => slot.id === LEGACY_CUSTOM_SLOT_ID);
  const next: AppSettings = {
    ...settings,
    customProviders: slots,
    customProviderBaseUrl: defaultSlot?.baseUrl || legacyUrl,
    customProviderApiKey: defaultSlot?.apiKey || legacyKey
  };

  next.providerOrder = migratedProviderOrder(next);
  const catalog = enabledModelsForPicker(next);
  const liveModel = String(next.defaultModel ?? "").trim();
  if (catalog.length === 0 && liveModel && liveProvider) {
    next.enabledModels = [{ provider: liveProvider, model: liveModel }];
  } else {
    next.enabledModels = catalog;
  }
  return next;
}
