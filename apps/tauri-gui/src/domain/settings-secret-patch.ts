/**
 * The secrets of a settings record as `patchSettings` patches. The renderer
 * holds no key: a blank asks the shell to lay the stored one in
 * (`settings_secrets.rs`), and a blank the keyring knows nothing about keeps the
 * runtime's own. `null` removes.
 */

import { API_KEY_FIELDS } from "./provider-credentials.js";
import { DEFAULT_CUSTOM_SLOT_ID } from "./provider-settings-wire.js";
import { asRecord } from "./is-record.js";

type Settings = Record<string, unknown>;

const KEYED_PREFIX = "providerApiKey:";
const SLOT_KEY = /^customProvider:([^:]+):apiKey$/;
/** The default custom slot's credential key; in a patch its value sits in the slot. */
const DEFAULT_SLOT_KEY = "customProviderApiKey";

function slotIds(settings: Settings): string[] {
  const slots = Array.isArray(settings.customProviders) ? settings.customProviders : [];
  return slots.flatMap((slot) => {
    const id = asRecord(slot)?.id;
    return typeof id === "string" ? [id] : [];
  });
}

/** The credential keys this app just wrote or cleared. */
export interface SecretChange {
  changed?: readonly string[];
  removed?: readonly string[];
}

const blank = (value: unknown): boolean => typeof value !== "string" || value === "";

function lackingSlots(settings: Settings, changed: ReadonlySet<string>): Settings {
  const slots: Settings = {};
  for (const id of slotIds(settings)) {
    const stored = (settings.customProviders as unknown[]).find(
      (slot) => asRecord(slot)?.id === id
    );
    const key = id === DEFAULT_CUSTOM_SLOT_ID ? DEFAULT_SLOT_KEY : `customProvider:${id}:apiKey`;
    if (changed.has(key) || blank(asRecord(stored)?.apiKey)) slots[id] = { apiKey: "" };
  }
  // The key just set for a default slot the record does not list yet.
  if (changed.has(DEFAULT_SLOT_KEY)) slots[DEFAULT_CUSTOM_SLOT_ID] = { apiKey: "" };
  return slots;
}

function lackingKeyed(settings: Settings, changed: readonly string[]): Settings {
  const stored = asRecord(settings.providerApiKeys) ?? {};
  const ids = changed
    .filter((key) => key.startsWith(KEYED_PREFIX))
    .map((key) => key.slice(KEYED_PREFIX.length));
  const lacking = Object.keys(stored).filter((id) => blank(stored[id]));
  return Object.fromEntries([...lacking, ...ids].map((id) => [id, ""]));
}

/**
 * Blanks for what the runtime lacks and for what this app just `changed`. A key
 * the runtime holds otherwise is left alone: another client may have set it.
 */
export function secretPlaceholderPatch(
  settings: Settings,
  changed: readonly string[] = []
): Settings {
  const own = new Set(changed);
  const patch: Settings = {};
  for (const field of API_KEY_FIELDS) {
    if (field !== DEFAULT_SLOT_KEY && (own.has(field) || blank(settings[field]))) patch[field] = "";
  }
  const keyed = lackingKeyed(settings, changed);
  if (Object.keys(keyed).length > 0) patch.providerApiKeys = keyed;
  const slots = lackingSlots(settings, own);
  if (Object.keys(slots).length > 0) patch.customProviders = slots;
  return patch;
}

/** Credential keys the user removed, as `null`; a slot the record does not have is left alone. */
export function secretRemovalPatch(settings: Settings, removed: readonly string[]): Settings {
  const fields: Settings = {};
  const keyed: Settings = {};
  const slots: Settings = {};
  const known = new Set(slotIds(settings));
  for (const key of removed) {
    const slot = key === DEFAULT_SLOT_KEY ? DEFAULT_CUSTOM_SLOT_ID : SLOT_KEY.exec(key)?.[1];
    if (slot !== undefined) {
      if (known.has(slot)) slots[slot] = { apiKey: null };
    } else if (key.startsWith(KEYED_PREFIX)) {
      keyed[key.slice(KEYED_PREFIX.length)] = null;
    } else {
      fields[key] = null;
    }
  }
  return {
    ...fields,
    ...(Object.keys(keyed).length > 0 ? { providerApiKeys: keyed } : {}),
    ...(Object.keys(slots).length > 0 ? { customProviders: slots } : {})
  };
}
