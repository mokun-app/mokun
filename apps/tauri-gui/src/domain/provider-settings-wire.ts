/**
 * The shape a settings write sends for custom providers: the default custom
 * slot of `customProviders` carries the address and key. The runtime still
 * mirrors the default slot into the flat `customProviderBaseUrl` /
 * `customProviderApiKey` of every snapshot; a write never echoes those back.
 */

import { asRecord } from "./is-record.js";

/** The default custom slot's id (`parseCustomSlotId("custom")` in the runtime). */
export const DEFAULT_CUSTOM_SLOT_ID = "default";

/** `settings` without the runtime's flat mirror of the default custom slot. */
export function withoutFlatProviderFields(
  settings: Record<string, unknown>
): Record<string, unknown> {
  const rest = { ...settings };
  delete rest.customProviderBaseUrl;
  delete rest.customProviderApiKey;
  return rest;
}

/** `updateSettings` params with their `settings` free of the flat mirror; other params pass through. */
export function nestedUpdateSettingsParams(params: unknown): unknown {
  const record = asRecord(params);
  const settings = record ? asRecord(record.settings) : undefined;
  return record && settings ? { ...record, settings: withoutFlatProviderFields(settings) } : params;
}
