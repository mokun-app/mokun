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

/** A settings write's params free of the flat mirror: `updateSettings`' record, `patchSettings`' patch. */
export function nestedSettingsParams(method: string, params: unknown): unknown {
  const key =
    method === "updateSettings" ? "settings" : method === "patchSettings" ? "patch" : null;
  if (key === null) return params;
  const record = asRecord(params);
  const written = record ? asRecord(record[key]) : undefined;
  return record && written ? { ...record, [key]: withoutFlatProviderFields(written) } : params;
}
