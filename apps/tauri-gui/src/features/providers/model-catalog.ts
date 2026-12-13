/**
 * The model catalog every model picker reads — Swift `AppSettings.catalogGroups`
 * + `RoleCatalogModelChoice`: the models checked in Providers (`enabledModels`),
 * seeded with the chat model while nothing is checked, grouped by provider.
 * The composer model pill and the sub-agent model picker both read it; there
 * is no second list. No IO.
 */

import type { ModelPauseReason, UnavailableModelRef } from "../../domain/unavailable-models.js";
import { enabledModelsFrom, liveProviderIdFrom } from "./provider-settings-model.js";

type SettingsRecord = Record<string, unknown>;

export interface ProviderModelOption {
  provider: string;
  model: string;
  /** The provider's display name when the runtime sent one (`modelChoices`). */
  providerLabel?: string;
  /** The runtime's optional facts for this model (`modelChoices`); nothing is shown for an absent one. */
  displayName?: string;
  contextTokens?: number;
  hosting?: "local" | "hosted";
  loaded?: boolean;
  /** The provider has no working credential: shown greyed, not selectable. */
  paused?: ModelPauseReason;
}

/** The settings keys `catalogModelOptions` reads, and the live provider id. */
const CATALOG_SETTINGS_KEYS = ["provider", "defaultModel", "enabledModels"] as const;

/** Whether a saved settings record moves the catalog away from the one last read. */
export function catalogInputsChanged(read: SettingsRecord | null, saved: SettingsRecord): boolean {
  if (read === null) return true;
  return CATALOG_SETTINGS_KEYS.some(
    (key) => key in saved && JSON.stringify(saved[key]) !== JSON.stringify(read[key])
  );
}

/**
 * Swift `catalogGroups()` seeding: checked models, else the chat model, minus
 * the checked models a live provider listing proves gone (`unavailable`).
 */
export function catalogModelOptions(
  settings: SettingsRecord | null,
  unavailable: ReadonlyArray<UnavailableModelRef> = []
): ProviderModelOption[] {
  const live = liveProviderIdFrom(settings);
  const gone = new Set(unavailable.map((entry) => `${entry.provider}\0${entry.model}`));
  const enabled = enabledModelsFrom(settings)
    .map((entry) => ({
      provider: entry.provider || live,
      model: entry.model,
      ...(entry.label ? { displayName: entry.label } : {})
    }))
    .filter((entry) => entry.provider.length > 0 && !gone.has(`${entry.provider}\0${entry.model}`));
  if (enabled.length > 0) return enabled;
  const defaultModel = typeof settings?.defaultModel === "string" ? settings.defaultModel : "";
  return defaultModel && live && !gone.has(`${live}\0${defaultModel}`)
    ? [{ provider: live, model: defaultModel }]
    : [];
}

/** Provider groups in first-seen order (Swift `ProviderModelGroup`). */
/** The picker's list plus the chat's own model, so a pick outside the list can still be undone. */
export function withOwnModel(
  listed: ReadonlyArray<ProviderModelOption>,
  active: { provider: string; model: string }
): ProviderModelOption[] {
  const options = [...listed];
  if (!active.model) return options;
  const present = options.some(
    (option) =>
      option.model === active.model &&
      (!option.provider || !active.provider || option.provider === active.provider)
  );
  if (present) return options;
  const label = options.find((option) => option.provider === active.provider)?.providerLabel;
  const own = { ...active, ...(label ? { providerLabel: label } : {}) };
  const at = options.findLastIndex((option) => option.provider === active.provider);
  if (at >= 0) options.splice(at + 1, 0, own);
  else options.push(own);
  return options;
}

/**
 * The chat's own provider first, the others in the runtime's order; within a group the models reported
 * as not loaded go last (stable, so a runtime without the fact keeps its order). Swift `orderedForPicker`.
 */
export function orderedForPicker(
  options: ReadonlyArray<ProviderModelOption>,
  activeProvider: string
): ProviderModelOption[] {
  const groups = groupModelOptions(options).map(
    ([provider, list]) =>
      [
        provider,
        [...list.filter((o) => o.loaded !== false), ...list.filter((o) => o.loaded === false)]
      ] as const
  );
  const own = groups.filter(([provider]) => provider === activeProvider);
  const rest = groups.filter(([provider]) => provider !== activeProvider);
  return [...own, ...rest].flatMap(([, list]) => list);
}

export function groupModelOptions(
  options: ReadonlyArray<ProviderModelOption>
): Array<[string, ProviderModelOption[]]> {
  const byProvider = new Map<string, ProviderModelOption[]>();
  for (const option of options) {
    const list = byProvider.get(option.provider) ?? [];
    list.push(option);
    byProvider.set(option.provider, list);
  }
  return [...byProvider.entries()];
}

/**
 * A role's model pick (sub-agents) read against the catalog: inherit the chat
 * model, one checked catalog model, or a saved id the catalog no longer lists
 * (kept visible so nothing changes silently).
 */
export type RoleCatalogModelChoice =
  | { kind: "sameAsChat" }
  | { kind: "catalog"; entry: ProviderModelOption }
  | { kind: "unlisted"; provider: string; model: string };

export function resolveRoleCatalogModelChoice(
  provider: string,
  model: string,
  settings: SettingsRecord | null
): RoleCatalogModelChoice {
  const trimmedModel = model.trim();
  if (trimmedModel.length === 0) return { kind: "sameAsChat" };
  const effectiveProvider = provider.trim() || liveProviderIdFrom(settings);
  const listed = catalogModelOptions(settings).some(
    (entry) => entry.provider === effectiveProvider && entry.model === trimmedModel
  );
  return listed
    ? { kind: "catalog", entry: { provider: effectiveProvider, model: trimmedModel } }
    : { kind: "unlisted", provider: effectiveProvider, model: trimmedModel };
}
