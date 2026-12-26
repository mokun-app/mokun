/**
 * Removing a provider from the Providers list: its checked models, its custom
 * slot, its place in the list and every field it was set up with go with it.
 * The live-model invariant then picks the successor on the save that follows.
 */

import type { AppSettings } from "./app-settings.js";
import { type ProviderType } from "../models/provider-types.js";
import { PROVIDER_REGISTRY } from "../models/provider-registry.js";
import { providerFieldLayout } from "../models/provider-credential-fields.js";
import { enabledModelsForPicker, listCustomProviderSlots } from "./provider-catalog-settings.js";
import {
  LEGACY_CUSTOM_SLOT_ID,
  customProviderWireId,
  parseCustomSlotId
} from "../models/custom-provider-id.js";
import { defaultProviderId } from "../models/role-provider-policy.js";

const MAP_FIELD = /^map:([A-Za-z]+):(.+)$/;

/**
 * Every field the registry provider declares (key, address, endpoint,
 * deployments, …) back to its default in the settings the runtime holds; the
 * client deletes the stored key. A field left set would make the provider
 * count as set up again on the next save and bring it back to the list.
 */
function withoutRegistryFields(settings: AppSettings, provider: ProviderType): AppSettings {
  const next: AppSettings = { ...settings };
  const record = next as unknown as Record<string, unknown>;
  for (const field of providerFieldLayout(PROVIDER_REGISTRY[provider]).fields) {
    const mapped = MAP_FIELD.exec(field.setting);
    if (!mapped) {
      record[field.setting] = "";
      continue;
    }
    const [, mapName, entry] = mapped as unknown as [string, string, string];
    const map = record[mapName];
    if (map && typeof map === "object") {
      const { [entry]: _gone, ...rest } = map as Record<string, unknown>;
      record[mapName] = rest;
    }
  }
  return next;
}

/** The slot's endpoint and key leave the settings, the legacy `custom` card's mirror fields included. */
function withoutCustomSlot(settings: AppSettings, provider: string): AppSettings {
  const slotId = parseCustomSlotId(provider);
  const next: AppSettings = {
    ...settings,
    customProviders: listCustomProviderSlots(settings).filter(
      (slot) => customProviderWireId(slot.id) !== provider
    )
  };
  if (slotId === LEGACY_CUSTOM_SLOT_ID) {
    next.customProviderBaseUrl = "";
    next.customProviderApiKey = "";
    next.providerUrl = "";
    next.providerApiKey = "";
  }
  return next;
}

/**
 * The settings without `provider`. A live provider that is removed leaves the
 * live pick empty, so the invariant moves it to a remaining model or, with
 * none left, to "no provider chosen".
 */
export function removeProviderFromSettings(settings: AppSettings, provider: string): AppSettings {
  const id = provider.trim();
  const removed = (entry: string): boolean => entry === id;
  const base: AppSettings = {
    ...settings,
    enabledModels: enabledModelsForPicker(settings).filter((entry) => !removed(entry.provider)),
    providerOrder: (settings.providerOrder ?? []).filter((entry) => !removed(entry))
  };
  const cleaned =
    parseCustomSlotId(id) !== undefined
      ? withoutCustomSlot(base, id)
      : Object.hasOwn(PROVIDER_REGISTRY, id)
        ? withoutRegistryFields(base, id as ProviderType)
        : base;
  return defaultProviderId(settings) === id
    ? { ...cleaned, provider: "", defaultModel: "" }
    : cleaned;
}
