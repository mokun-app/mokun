/**
 * Pure settings transitions behind `ProvidersView` (Swift
 * `ProvidersViewModel`): reading URL/slot fields from the runtime settings
 * record, folding dirty drafts back on Save, custom-slot creation, the
 * `enabledModels` toggle list and the reliability-tier override. No IO — the
 * view owns loading/saving through its injected actions.
 */

import { nextExtraDisplayName, urlFieldsFor, type ProviderEntry } from "./provider-catalog.js";
import { uiText } from "../../i18n/ui-text.js";
import { asRecord } from "../../domain/is-record.js";
import { DEFAULT_CUSTOM_SLOT_ID } from "../../domain/provider-settings-wire.js";
import { composerModelDisplayName } from "../../domain/composer-affordances.js";

export interface ProviderTestResult {
  success: boolean;
  models?: string[];
  error?: string;
}

export interface ProviderModelsResult {
  models: string[];
  error?: string;
}

export type SettingsRecord = Record<string, unknown>;

/** Per-field editing state keyed by settings key, `slotName` or provider id (API key). */
export interface FieldState {
  draft: string;
  dirty: boolean;
  keyDraft: string;
  keyBusy: boolean;
  error: string | null;
}

export const EMPTY_FIELD: FieldState = {
  draft: "",
  dirty: false,
  keyDraft: "",
  keyBusy: false,
  error: null
};

export interface EnabledModel {
  provider: string;
  model: string;
  /** Optional per-model overrides; the runtime owns their meaning (`models/model-identity.ts`). */
  contextTokens?: number;
  outputTokens?: number;
  ref?: string;
  /** The user's own name for the model; identity stays `provider` + `model`. */
  label?: string;
}

export type ModelOverrides = Pick<EnabledModel, "contextTokens" | "outputTokens" | "ref">;

const CUSTOM_PREFIX = "custom:";

/** `custom:<id>` → `<id>`; null for built-in providers. */
export function slotIdOf(providerId: string): string | null {
  return providerId.startsWith(CUSTOM_PREFIX) ? providerId.slice(CUSTOM_PREFIX.length) : null;
}

/** `settings.customProviders` as a fresh array (never the stored reference). */
export function customSlots(settings: SettingsRecord | null): Array<Record<string, unknown>> {
  const raw = settings?.customProviders;
  return Array.isArray(raw) ? ([...raw] as Array<Record<string, unknown>>) : [];
}

/**
 * Top-level string setting, or `slot:<providerId>:<field>` from
 * `settings.customProviders`; "" when absent.
 */
/** `map:<settings map>:<provider id>` — a per-provider entry of a settings map. */
function parseMapFieldKey(key: string): { map: string; id: string } | null {
  if (!key.startsWith("map:")) return null;
  const rest = key.slice("map:".length);
  const sep = rest.indexOf(":");
  return sep > 0 ? { map: rest.slice(0, sep), id: rest.slice(sep + 1) } : null;
}

/** `record` with one settings key set: a top-level field or a `map:<map>:<id>` entry. */
export function withSettingValue(
  record: SettingsRecord,
  key: string,
  value: string
): SettingsRecord {
  const mapped = parseMapFieldKey(key);
  if (!mapped) return { ...record, [key]: value };
  return { ...record, [mapped.map]: { ...asRecord(record[mapped.map]), [mapped.id]: value } };
}

/** What a settings field shows: its dirty draft, else the stored value. */
export function shownFieldValue(
  field: FieldState,
  settings: SettingsRecord | null,
  key: string
): string {
  return field.dirty ? field.draft : readSettingString(settings, key);
}

export function readSettingString(settings: SettingsRecord | null, key: string): string {
  const direct = settings?.[key];
  if (typeof direct === "string") return direct;
  const mapped = parseMapFieldKey(key);
  if (mapped) {
    const value = (asRecord(settings?.[mapped.map]) ?? {})[mapped.id];
    return typeof value === "string" ? value : "";
  }
  const marker = "slot:";
  if (!key.startsWith(marker)) return "";
  const rest = key.slice(marker.length);
  const sep = rest.indexOf(":");
  const providerId = rest.slice(0, sep);
  const field = rest.slice(sep + 1);
  const slotId = providerId === "custom" ? DEFAULT_CUSTOM_SLOT_ID : slotIdOf(providerId);
  const slot = customSlots(settings).find((entry) => String(entry.id) === slotId);
  const value = slot?.[field];
  if (typeof value === "string" && value !== "") return value;
  // A runtime that predates the slot still answers the default slot's address flat.
  const flat =
    providerId === "custom" && field === "baseUrl" ? settings?.customProviderBaseUrl : "";
  return typeof flat === "string" ? flat : typeof value === "string" ? value : "";
}

/** Stored display name of a custom slot, falling back to the catalog name. */
export function slotDisplayName(
  settings: SettingsRecord | null,
  providerId: string,
  fallback: string
): string {
  const slotId = slotIdOf(providerId);
  const slot = customSlots(settings).find((entry) => String(entry.id) === slotId);
  return typeof slot?.name === "string" ? slot.name : fallback;
}

/**
 * Swift `ProvidersViewModel.save` (non-secret half): dirty URL drafts land in
 * the settings record, or in the slot record (`baseUrl`, `name`) for
 * `custom:<id>`. Returns the next record plus the saved slot name so the view
 * can relabel the provider card without a reload.
 */
export function applyProviderDrafts(
  settings: SettingsRecord,
  providerId: string,
  fieldFor: (key: string) => FieldState,
  entry?: Pick<ProviderEntry, "keyedCredentials" | "defaultBaseUrl"> &
    Partial<Pick<ProviderEntry, "isLocal">>
): { next: SettingsRecord; savedSlotName: string | null } {
  const next: SettingsRecord = { ...settings };
  const slotId = slotIdOf(providerId);
  const slots = customSlots(next);
  if (entry?.keyedCredentials || entry?.isLocal) {
    // The native layer injects exactly the keys listed in this map, so the
    // provider's id must be in it before its key reaches the OS keyring.
    const keys = asRecord(next.providerApiKeys) ?? {};
    if (!(providerId in keys)) next.providerApiKeys = { ...keys, [providerId]: "" };
  }
  for (const field of urlFieldsFor(providerId, entry)) {
    const state = fieldFor(field.key);
    if (!state.dirty) continue;
    if (providerId === "custom") {
      // The default slot owns the address; a stale flat copy would refill a cleared one.
      delete next.customProviderBaseUrl;
      const idx = slots.findIndex((slot) => String(slot.id) === DEFAULT_CUSTOM_SLOT_ID);
      const stored = idx >= 0 ? slots[idx] : { id: DEFAULT_CUSTOM_SLOT_ID, name: "Custom" };
      const slot = { ...stored, baseUrl: state.draft.trim() };
      if (idx >= 0) slots[idx] = slot;
      else slots.unshift(slot);
      next.customProviders = slots;
    } else if (parseMapFieldKey(field.key)) {
      Object.assign(next, withSettingValue(next, field.key, state.draft.trim()));
    } else if (slotId !== null) {
      const idx = slots.findIndex((entry) => String(entry.id) === slotId);
      if (idx >= 0) slots[idx] = { ...slots[idx]!, baseUrl: state.draft.trim() };
    } else {
      next[field.key] = state.draft.trim();
    }
  }
  if (slotId === null) return { next, savedSlotName: null };
  const nameState = fieldFor("slotName");
  const idx = slots.findIndex((entry) => String(entry.id) === slotId);
  if (idx >= 0 && nameState.dirty && nameState.draft.trim().length > 0) {
    slots[idx] = { ...slots[idx]!, name: nameState.draft.trim() };
  }
  next.customProviders = slots;
  const savedSlot = slots.find((entry) => String(entry.id) === slotId);
  return { next, savedSlotName: typeof savedSlot?.name === "string" ? savedSlot.name : null };
}

/** Lowercase UUID slot id (Swift `UUID().uuidString.lowercased()`). */
export function newSlotId(): string {
  return typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID().toLowerCase()
    : `slot-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

/** Swift `ProvidersViewModel.addCustomSlot`: append `{ id, "Extra N" }`. */
export function appendCustomSlot(record: SettingsRecord, id: string): SettingsRecord {
  const slots = customSlots(record);
  slots.push({ id, name: nextExtraDisplayName(slots) });
  return { ...record, customProviders: slots };
}

export function enabledModelsFrom(settings: SettingsRecord | null): EnabledModel[] {
  const stored = settings?.enabledModels;
  const raw: unknown[] = Array.isArray(stored) ? stored : [];
  return raw
    .map((entry) => entry as Record<string, unknown>)
    .filter((entry) => typeof entry.model === "string")
    .map((entry) => ({
      provider: typeof entry.provider === "string" ? entry.provider : "",
      model: entry.model as string,
      // Keep overrides set on another client: a toggle here must not erase them.
      ...overridesOf(entry),
      ...labelOf(entry)
    }));
}

/** A label counts only when it differs from the id after trimming. */
function cleanLabel(label: unknown, model: unknown): string | undefined {
  const text = typeof label === "string" ? label.trim() : "";
  return text && text !== model ? text : undefined;
}

function labelOf(entry: Record<string, unknown>): { label?: string } {
  const label = cleanLabel(entry.label, entry.model);
  return label ? { label } : {};
}

/** The name a checked model shows: its label, else the readable form of its id. */
export function shownModelName(
  list: ReadonlyArray<EnabledModel>,
  providerId: string,
  model: string
): string {
  const label = list.find((e) => e.provider === providerId && e.model === model)?.label;
  return label ?? composerModelDisplayName(model);
}

/** Set (or, empty / id-equal, clear) the label of a checked model; no-op when unchecked. */
export function renameEnabledModel(
  list: EnabledModel[],
  providerId: string,
  model: string,
  label: string
): EnabledModel[] {
  return list.map((entry) => {
    if (entry.provider !== providerId || entry.model !== model) return entry;
    const { label: _previous, ...rest } = entry;
    const next = cleanLabel(label, model);
    return next ? { ...rest, label: next } : rest;
  });
}

/** Drop a model from the enabled list. */
export function removeEnabledModel(
  list: EnabledModel[],
  providerId: string,
  model: string
): EnabledModel[] {
  return list.filter((entry) => !(entry.provider === providerId && entry.model === model));
}

function overridesOf(entry: Record<string, unknown>): ModelOverrides {
  const contextTokens = tokenCount(entry.contextTokens);
  const outputTokens = tokenCount(entry.outputTokens);
  const ref = typeof entry.ref === "string" ? entry.ref.trim() : "";
  return {
    ...(contextTokens ? { contextTokens } : {}),
    ...(outputTokens ? { outputTokens } : {}),
    ...(ref && ref !== entry.model ? { ref } : {})
  };
}

function tokenCount(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 1024
    ? Math.floor(value)
    : undefined;
}

/** Replace the overrides of a checked model (no-op when it is not checked). */
export function setModelOverrides(
  list: EnabledModel[],
  providerId: string,
  model: string,
  overrides: ModelOverrides
): EnabledModel[] {
  return list.map((entry) =>
    entry.provider === providerId && entry.model === model
      ? {
          provider: entry.provider,
          model: entry.model,
          ...overridesOf({ model, ...overrides }),
          ...(entry.label ? { label: entry.label } : {})
        }
      : entry
  );
}

/** Token counts as people type them: `200k`, `1m`, `131072` (Swift `ModelLimitsFormat`). */
export function parseTokenCount(text: string): number | undefined {
  const raw = text.trim().toLowerCase().replaceAll("_", "");
  if (!raw) return undefined;
  const multiplier = raw.endsWith("m") ? 1_000_000 : raw.endsWith("k") ? 1_000 : 1;
  const value = Number(multiplier === 1 ? raw : raw.slice(0, -1));
  if (!Number.isFinite(value) || value <= 0) return undefined;
  return tokenCount(Math.floor(value * multiplier));
}

export function formatTokenCount(tokens: number | undefined): string {
  if (!tokens) return "";
  if (tokens % 1_000_000 === 0) return `${tokens / 1_000_000}m`;
  if (tokens % 1_000 === 0) return `${tokens / 1_000}k`;
  return String(tokens);
}

/** The row's state line: what is declared, null when automatic. */
export function modelLimitsSummary(entry: EnabledModel | undefined): string | null {
  if (!entry) return null;
  const parts = [
    entry.ref ? `= ${entry.ref}` : null,
    entry.contextTokens
      ? uiText("providers.limitsSummary.context", { value: formatTokenCount(entry.contextTokens) })
      : null,
    entry.outputTokens
      ? uiText("providers.limitsSummary.output", { value: formatTokenCount(entry.outputTokens) })
      : null
  ].filter((part): part is string => part !== null);
  return parts.length > 0 ? parts.join(" · ") : null;
}

/** Toggle `{ provider, model }` in the enabled list (append when absent). */
export function toggleEnabledModel(
  list: EnabledModel[],
  providerId: string,
  model: string
): EnabledModel[] {
  const matches = (entry: EnabledModel): boolean =>
    entry.model === model && entry.provider === providerId;
  return list.some(matches)
    ? list.filter((entry) => !matches(entry))
    : [...list, { provider: providerId, model }];
}

export const RELIABILITY_TIERS = ["auto", "fragile", "capable"] as const;

export function reliabilityTierFrom(settings: SettingsRecord | null): string {
  const value = settings?.modelReliabilityTierOverride;
  return typeof value === "string" && value.length > 0 ? value : "auto";
}

/** The provider the runtime serves chats from; empty while none is chosen. */
export function liveProviderIdFrom(settings: SettingsRecord | null): string {
  const value = settings?.provider;
  return typeof value === "string" ? value.trim() : "";
}
