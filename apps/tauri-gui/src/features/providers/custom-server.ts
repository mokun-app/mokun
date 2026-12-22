/**
 * Pure settings transitions for servers the user points Mokun at: the
 * OpenAI-compatible server dialog (a `customProviders[]` slot) and "Use" on a
 * server the runtime found. The slot record, ids and names stay with
 * `provider-settings-model.ts`; this module only decides which slot and which
 * settings keys a server maps to.
 */

import { nextExtraDisplayName } from "./provider-catalog.js";
import {
  customSlots,
  readSettingString,
  slotIdOf,
  withSettingValue,
  type SettingsRecord
} from "./provider-settings-model.js";
import type { LocalServer } from "./local-servers.js";
import { trimTrailing } from "../../domain/char-trim.js";

/**
 * The address typed for an OpenAI-compatible server: http(s) with a host,
 * no credentials in the URL. Loopback, LAN and hosted gateways all pass.
 * Returns the trimmed address, or null.
 */
export function parseServerUrl(input: string): string | null {
  const text = input.trim();
  if (!text) return null;
  try {
    const url = new URL(text);
    const web = url.protocol === "http:" || url.protocol === "https:";
    return web && url.hostname !== "" && url.username === "" && url.password === "" ? text : null;
  } catch {
    return null;
  }
}

/** Same server whatever the spelling: `localhost` = `127.0.0.1`, no trailing slash. */
function serverKey(url: string): string {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname === "localhost" ? "127.0.0.1" : parsed.hostname;
    return `${parsed.protocol}//${host}:${parsed.port}${trimTrailing(parsed.pathname, "/")}`;
  } catch {
    return trimTrailing(url.trim(), "/").toLowerCase();
  }
}

export function sameServerUrl(a: string, b: string): boolean {
  return serverKey(a) === serverKey(b);
}

export interface ServerSlot {
  id: string;
  /** Blank keeps the stored name, or takes the next "Custom N". */
  name: string;
  baseUrl: string;
}

/** The slot added (or, for a known id, updated) in `customProviders[]`. */
export function withServerSlot(record: SettingsRecord, slot: ServerSlot): SettingsRecord {
  const slots = customSlots(record);
  const index = slots.findIndex((entry) => String(entry.id) === slot.id);
  const stored = index >= 0 ? slots[index] : undefined;
  const storedName = typeof stored?.name === "string" ? stored.name.trim() : "";
  const name = slot.name.trim() || storedName || nextExtraDisplayName(slots);
  const next = { ...stored, id: slot.id, name, baseUrl: slot.baseUrl.trim() };
  if (index >= 0) slots[index] = next;
  else slots.push(next);
  return { ...record, customProviders: slots };
}

/**
 * `custom:<id>` removed with the models enabled for it; the live provider
 * falls back to the legacy `custom` card, or to none, when it was this one.
 */
export function withoutCustomSlot(record: SettingsRecord, providerId: string): SettingsRecord {
  const slotId = slotIdOf(providerId);
  if (slotId === null) return record;
  const enabled = record.enabledModels;
  const next: SettingsRecord = {
    ...record,
    customProviders: customSlots(record).filter((entry) => String(entry.id) !== slotId),
    enabledModels: Array.isArray(enabled)
      ? enabled.filter(
          (entry) => String((entry as Record<string, unknown>).provider ?? "") !== providerId
        )
      : enabled
  };
  if (String(record.provider ?? "") === providerId) {
    next.provider =
      readSettingString(record, "slot:custom:baseUrl").trim().length > 0 ? "custom" : "";
  }
  return next;
}

/** Catalog servers whose base URL is a settings key of their own. */
const CATALOG_SERVER_URL_SETTING: Readonly<Record<string, string>> = {
  lmstudio: "lmStudioBaseUrl",
  ollama: "ollamaBaseUrl",
  llamacpp: "map:providerBaseUrls:llamacpp"
};

/** The provider a found server is served by, once it is configured; null before. */
export function configuredProviderOf(server: LocalServer): string | null {
  if (server.configuredProviderId) return server.configuredProviderId;
  return server.kind in CATALOG_SERVER_URL_SETTING ? server.kind : null;
}

/**
 * What "Use" does for a found server: the provider that already points at it,
 * else the catalog provider with its URL moved here, else a custom slot (the
 * one already holding this URL, or a new one under `newId`).
 */
export function planLocalServerUse(
  server: LocalServer,
  record: SettingsRecord,
  newId: string
): { providerId: string; record: SettingsRecord } {
  if (server.configuredProviderId) {
    return { providerId: server.configuredProviderId, record };
  }
  const setting = CATALOG_SERVER_URL_SETTING[server.kind];
  if (setting) {
    return { providerId: server.kind, record: withSettingValue(record, setting, server.baseUrl) };
  }
  const held = customSlots(record).find(
    (slot) => typeof slot.baseUrl === "string" && sameServerUrl(slot.baseUrl, server.baseUrl)
  );
  if (held) return { providerId: `custom:${String(held.id)}`, record };
  return {
    providerId: `custom:${newId}`,
    record: withServerSlot(record, { id: newId, name: server.name, baseUrl: server.baseUrl })
  };
}
