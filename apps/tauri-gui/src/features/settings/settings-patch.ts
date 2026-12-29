/**
 * What a settings change amounts to as a `patchSettings` patch: only the keys that differ, and
 * in the keyed settings only the entries that differ, so a write never carries a list or map
 * that another client of the runtime may have changed since. `null` removes.
 */

import { asRecord } from "../../domain/is-record.js";
import { withoutFlatProviderFields } from "../../domain/provider-settings-wire.js";
import { enabledModelsFrom, type EnabledModel } from "../providers/provider-settings-model.js";

export type SettingsPatch = Record<string, unknown>;

type Entries = Record<string, unknown>;

/** The settings maps the runtime patches by id (`settings-patch.ts`). */
const ENTRY_MAPS: ReadonlySet<string> = new Set([
  "providerApiKeys",
  "providerBaseUrls",
  "chatThinkingModeByModel",
  "designThinkingModeByModel"
]);

const SLOT_FIELDS = ["name", "baseUrl", "apiKey"] as const;
const MODEL_FIELDS = ["contextTokens", "outputTokens", "ref", "label"] as const;

function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const left = a as Entries;
  const right = b as Entries;
  const keys = Object.keys(left);
  return (
    keys.length === Object.keys(right).length &&
    keys.every((key) => Object.hasOwn(right, key) && sameValue(left[key], right[key]))
  );
}

/** The entries of `after` that differ from `before`, as `changed` writes them; `null` for a gone one. */
function entriesBetween(
  before: Entries,
  after: Entries,
  changed: (was: unknown, is: unknown) => unknown
): Entries {
  const out: Entries = {};
  for (const id of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (sameValue(before[id], after[id])) continue;
    out[id] = after[id] === undefined ? null : changed(before[id], after[id]);
  }
  return out;
}

/** The fields of one slot or model that differ; a dropped one is `null`. */
function fieldsBetween(was: unknown, is: unknown, names: readonly string[]): Entries {
  const before = asRecord(was) ?? {};
  const after = asRecord(is) ?? {};
  const out: Entries = {};
  for (const name of names) {
    if (!sameValue(before[name], after[name])) out[name] = after[name] ?? null;
  }
  return out;
}

function slotsById(value: unknown): Entries {
  const slots = Array.isArray(value) ? (value as unknown[]) : [];
  return Object.fromEntries(slots.map((slot) => [String(asRecord(slot)?.id), slot]));
}

function modelsByProvider(record: Entries): Record<string, Record<string, EnabledModel>> {
  const out: Record<string, Record<string, EnabledModel>> = {};
  for (const entry of enabledModelsFrom(record)) {
    (out[entry.provider] ??= {})[entry.model] = entry;
  }
  return out;
}

function modelsBetween(before: Entries, after: Entries): Entries {
  const was = modelsByProvider(before);
  const is = modelsByProvider(after);
  const out: Entries = {};
  for (const provider of new Set([...Object.keys(was), ...Object.keys(is)])) {
    // A provider with no model left still names each model it loses.
    const models = entriesBetween(was[provider] ?? {}, is[provider] ?? {}, (old, next) =>
      fieldsBetween(old, next, MODEL_FIELDS)
    );
    if (Object.keys(models).length > 0) out[provider] = models;
  }
  return out;
}

/** The patch of a keyed setting; null for a setting that is written whole. */
function keyedPatch(key: string, before: Entries, after: Entries): Entries | null {
  if (key === "enabledModels") return modelsBetween(before, after);
  if (key === "customProviders") {
    return entriesBetween(slotsById(before[key]), slotsById(after[key]), (was, is) =>
      fieldsBetween(was, is, SLOT_FIELDS)
    );
  }
  if (!ENTRY_MAPS.has(key)) return null;
  return entriesBetween(asRecord(before[key]) ?? {}, asRecord(after[key]) ?? {}, (_was, is) => is);
}

export function settingsPatchBetween(before: Entries, after: Entries): SettingsPatch {
  const was = withoutFlatProviderFields(before);
  const is = withoutFlatProviderFields(after);
  const patch: SettingsPatch = {};
  for (const key of new Set([...Object.keys(was), ...Object.keys(is)])) {
    if (sameValue(was[key], is[key])) continue;
    const keyed = keyedPatch(key, was, is);
    if (keyed === null) patch[key] = is[key] ?? null;
    else if (Object.keys(keyed).length > 0) patch[key] = keyed;
  }
  return patch;
}
