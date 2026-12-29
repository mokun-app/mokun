/**
 * A write of a few settings (`patchSettings`): what the patch names replaces
 * the runtime's current value, everything else stays. The keyed settings are
 * patched entry by entry, so a client never sends a list or map it read earlier.
 * `null` removes an entry or returns a setting to its default.
 */
import type { AppSettings } from "./app-settings.js";
import { defaultSettings } from "./default-settings.js";
import { GLOBAL_PROVIDER_SETTING_KEYS } from "./global-setting-keys.js";
import { PROJECT_SAFE_SETTING_KEYS, USER_CONSENT_SETTING_KEYS } from "./project-setting-keys.js";
import { listCustomProviderSlots, resolveCustomSlot } from "./provider-catalog-settings.js";
import type { CustomProviderSlot, EnabledProviderModel } from "./provider-entry-types.js";
import { isSecretSettingKey, patchedSecret } from "./settings-redaction.js";
import { LEGACY_CUSTOM_SLOT_ID, customProviderWireId } from "../models/custom-provider-id.js";
import { isRecord } from "../utils/unknown-record.js";

export type SettingsPatch = Record<string, unknown>;

const KNOWN_KEYS: ReadonlySet<string> = new Set<string>([
  ...GLOBAL_PROVIDER_SETTING_KEYS,
  ...PROJECT_SAFE_SETTING_KEYS,
  ...USER_CONSENT_SETTING_KEYS
]);

/** Settings maps patched by id. */
const ENTRY_MAPS: ReadonlySet<string> = new Set([
  "providerApiKeys",
  "providerBaseUrls",
  "chatThinkingModeByModel",
  "designThinkingModeByModel"
]);

/** The provider fields that name the default custom slot's values by a flat key. */
const DEFAULT_SLOT_FIELDS: Readonly<Record<string, "baseUrl" | "apiKey">> = {
  customProviderBaseUrl: "baseUrl",
  customProviderApiKey: "apiKey"
};

const SLOT_FIELDS: ReadonlySet<string> = new Set(["name", "baseUrl", "apiKey"]);
const MODEL_NUMBER_FIELDS: ReadonlySet<string> = new Set(["contextTokens", "outputTokens"]);
const MODEL_TEXT_FIELDS: ReadonlySet<string> = new Set(["ref", "label"]);

const textOrNull = (value: unknown): boolean => value === null || typeof value === "string";

function fieldsProblem(
  path: string,
  fields: unknown,
  accepts: (name: string, value: unknown) => boolean
): string | undefined {
  if (fields === null) return undefined;
  if (!isRecord(fields)) return `${path} must be an object or null`;
  const bad = Object.entries(fields).find(([name, value]) => !accepts(name, value));
  return bad ? `${path}.${bad[0]} is not a field of it, or has the wrong type` : undefined;
}

const slotAccepts = (name: string, value: unknown): boolean =>
  SLOT_FIELDS.has(name) && textOrNull(value);

const modelAccepts = (name: string, value: unknown): boolean =>
  value === null
    ? MODEL_NUMBER_FIELDS.has(name) || MODEL_TEXT_FIELDS.has(name)
    : (MODEL_NUMBER_FIELDS.has(name) && typeof value === "number") ||
      (MODEL_TEXT_FIELDS.has(name) && typeof value === "string");

function customSlotsProblem(value: unknown): string | undefined {
  if (!isRecord(value)) return "customProviders is patched by slot id, not replaced";
  return Object.entries(value)
    .map(([id, fields]) => fieldsProblem(`customProviders.${id}`, fields, slotAccepts))
    .find(Boolean);
}

function enabledModelsProblem(value: unknown): string | undefined {
  if (!isRecord(value)) return "enabledModels is patched by provider and model, not replaced";
  return Object.entries(value)
    .flatMap(([provider, models]) =>
      isRecord(models)
        ? Object.entries(models).map(([model, fields]) =>
            fieldsProblem(`enabledModels.${provider}.${model}`, fields, modelAccepts)
          )
        : [`enabledModels.${provider} must be an object of models`]
    )
    .find(Boolean);
}

/** A plain setting keeps the kind its default has. */
function plainProblem(key: string, value: unknown): string | undefined {
  if (value === null) return undefined;
  const fallback: unknown = (defaultSettings as unknown as Record<string, unknown>)[key];
  const expected = isSecretSettingKey(key) ? "" : fallback;
  if (expected === undefined) return undefined;
  const same = Array.isArray(expected)
    ? Array.isArray(value)
    : typeof value === typeof expected && !Array.isArray(value);
  return same ? undefined : `${key} has the wrong type`;
}

function keyProblem(key: string, value: unknown): string | undefined {
  if (!KNOWN_KEYS.has(key)) return `Unknown setting: ${key}`;
  if (key === "customProviders") return customSlotsProblem(value);
  if (key === "enabledModels") return enabledModelsProblem(value);
  if (key in DEFAULT_SLOT_FIELDS) {
    return textOrNull(value) ? undefined : `${key} has the wrong type`;
  }
  if (!ENTRY_MAPS.has(key)) return plainProblem(key, value);
  return isRecord(value) && Object.values(value).every(textOrNull)
    ? undefined
    : `${key} is patched by id, with a string or null per entry`;
}

/** Why a patch is refused; undefined when every key and entry is one this runtime knows. */
export function settingsPatchProblem(patch: unknown): string | undefined {
  if (!isRecord(patch)) return "patch must be an object";
  return Object.entries(patch)
    .map(([key, value]) => keyProblem(key, value))
    .find(Boolean);
}

function patchedMap(
  key: string,
  current: Record<string, string> | undefined,
  entries: Record<string, unknown>
): Record<string, string> {
  const next: Record<string, string> = { ...current };
  for (const [id, value] of Object.entries(entries)) {
    if (value === null) delete next[id];
    else if (key === "providerApiKeys") next[id] = patchedSecret(next[id], value as string);
    else next[id] = value as string;
  }
  return next;
}

function patchedSlot(
  slot: CustomProviderSlot,
  fields: Record<string, unknown>
): CustomProviderSlot {
  const text = (value: unknown, kept: string): string =>
    value === undefined ? kept : ((value as string | null) ?? "");
  const apiKey =
    fields.apiKey === undefined
      ? slot.apiKey
      : patchedSecret(slot.apiKey, fields.apiKey as string | null);
  return {
    id: slot.id,
    name: text(fields.name, slot.name),
    baseUrl: text(fields.baseUrl, slot.baseUrl),
    ...(apiKey ? { apiKey } : {})
  };
}

/** The slots after the patch; the default slot's flat mirror moves with it. */
function patchedSlots(current: AppSettings, entries: Record<string, unknown>): AppSettings {
  let slots = listCustomProviderSlots(current);
  for (const [id, fields] of Object.entries(entries)) {
    const at = slots.findIndex((slot) => slot.id === id);
    if (fields === null) {
      slots = slots.filter((slot) => slot.id !== id);
      continue;
    }
    const stored = slots[at] ??
      resolveCustomSlot(current, customProviderWireId(id)) ?? { id, name: "", baseUrl: "" };
    const slot = patchedSlot({ ...stored, id }, fields as Record<string, unknown>);
    slots = at >= 0 ? slots.with(at, slot) : [...slots, slot];
  }
  const next: AppSettings = { ...current, customProviders: slots };
  if (!Object.hasOwn(entries, LEGACY_CUSTOM_SLOT_ID)) return next;
  const fallback = slots.find((slot) => slot.id === LEGACY_CUSTOM_SLOT_ID);
  next.customProviderBaseUrl = fallback?.baseUrl ?? "";
  next.customProviderApiKey = fallback?.apiKey ?? "";
  return next;
}

/** A checked model with the patch's fields: `null` drops an override. */
function patchedModel(
  entry: EnabledProviderModel,
  fields: Record<string, unknown>
): EnabledProviderModel {
  const merged: Record<string, unknown> = { ...entry, ...fields };
  for (const [name, value] of Object.entries(merged)) if (value === null) delete merged[name];
  return merged as unknown as EnabledProviderModel;
}

/** `{}` checks a model, `null` unchecks it; a newly checked one goes to the end. */
function patchedModels(
  current: readonly EnabledProviderModel[],
  providers: Record<string, unknown>
): EnabledProviderModel[] {
  let list = [...current];
  for (const [provider, models] of Object.entries(providers)) {
    for (const [model, fields] of Object.entries(models as Record<string, unknown>)) {
      const same = (entry: EnabledProviderModel): boolean =>
        entry.provider === provider && entry.model === model;
      const at = list.findIndex(same);
      if (fields === null) {
        list = list.filter((entry) => !same(entry));
        continue;
      }
      const entry = patchedModel(
        list[at] ?? { provider, model },
        fields as Record<string, unknown>
      );
      list = at >= 0 ? list.with(at, entry) : [...list, entry];
    }
  }
  return list;
}

/** The flat names of the default custom slot's fields, nested where the slot holds them. */
function withSlotFieldsNested(patch: SettingsPatch): SettingsPatch {
  const flat = Object.keys(patch).filter((key) => key in DEFAULT_SLOT_FIELDS);
  if (flat.length === 0) return patch;
  const rest = { ...patch };
  const slots = { ...(patch.customProviders as Record<string, unknown> | undefined) };
  for (const key of flat) {
    const fields = slots[LEGACY_CUSTOM_SLOT_ID] as Record<string, unknown> | undefined;
    slots[LEGACY_CUSTOM_SLOT_ID] = { ...fields, [DEFAULT_SLOT_FIELDS[key]!]: patch[key] };
    delete rest[key];
  }
  return { ...rest, customProviders: slots };
}

function patchedKey(settings: AppSettings, key: string, value: unknown): AppSettings {
  const record = settings as unknown as Record<string, unknown>;
  if (key === "customProviders") {
    return patchedSlots(settings, value as Record<string, unknown>);
  }
  if (key === "enabledModels") {
    const list = patchedModels(settings.enabledModels ?? [], value as Record<string, unknown>);
    return { ...settings, enabledModels: list };
  }
  const next: Record<string, unknown> = { ...record };
  if (ENTRY_MAPS.has(key)) {
    const map = record[key] as Record<string, string> | undefined;
    next[key] = patchedMap(key, map, value as Record<string, unknown>);
  } else if (isSecretSettingKey(key)) {
    next[key] = patchedSecret(record[key] as string | undefined, value as string | null);
  } else if (value !== null) {
    next[key] = value;
  } else {
    const fallback = (defaultSettings as unknown as Record<string, unknown>)[key];
    if (fallback === undefined) delete next[key];
    else next[key] = fallback;
  }
  return next as unknown as AppSettings;
}

/** `current` with a patch `settingsPatchProblem` accepted. */
export function applySettingsPatch(current: AppSettings, patch: SettingsPatch): AppSettings {
  return Object.entries(withSlotFieldsNested(patch)).reduce<AppSettings>(
    (settings, [key, value]) => patchedKey(settings, key, value),
    current
  );
}
