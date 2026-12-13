/**
 * The shape a settings write sends for custom providers: the default custom
 * slot of `customProviders` carries the address and key. The flat
 * `customProviderBaseUrl` / `customProviderApiKey` only fill that slot's empty
 * parts and are not sent.
 */

import { asRecord } from "./is-record.js";

/** The default custom slot's id (`parseCustomSlotId("custom")` in the runtime). */
export const DEFAULT_CUSTOM_SLOT_ID = "default";

function blank(value: unknown): boolean {
  return typeof value !== "string" || value.trim() === "";
}

/** `settings` with the flat custom fields folded into the default slot and removed. */
export function withNestedProviderFields(
  settings: Record<string, unknown>
): Record<string, unknown> {
  const { customProviderBaseUrl, customProviderApiKey, ...rest } = settings;
  const flatUrl = typeof customProviderBaseUrl === "string" ? customProviderBaseUrl : "";
  const flatKey = typeof customProviderApiKey === "string" ? customProviderApiKey : "";
  if (flatUrl === "" && flatKey === "") return rest;
  const slots: Array<Record<string, unknown>> = Array.isArray(rest.customProviders)
    ? rest.customProviders.map((slot) => ({ ...asRecord(slot) }))
    : [];
  const index = slots.findIndex((slot) => slot.id === DEFAULT_CUSTOM_SLOT_ID);
  const slot = index >= 0 ? slots[index]! : { id: DEFAULT_CUSTOM_SLOT_ID, name: "Custom" };
  const next = {
    ...slot,
    ...(blank(slot.baseUrl) && flatUrl !== "" ? { baseUrl: flatUrl } : {}),
    ...(blank(slot.apiKey) && flatKey !== "" ? { apiKey: flatKey } : {})
  };
  if (index >= 0) slots[index] = next;
  else slots.unshift({ baseUrl: "", ...next });
  return { ...rest, customProviders: slots };
}

/** `updateSettings` params with their `settings` in the nested shape; other params pass through. */
export function nestedUpdateSettingsParams(params: unknown): unknown {
  const record = asRecord(params);
  const settings = record ? asRecord(record.settings) : undefined;
  return record && settings ? { ...record, settings: withNestedProviderFields(settings) } : params;
}
