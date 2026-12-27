import type { ModelChoice } from "../models/model-choices.js";
import type { ProviderModelRef } from "../models/model-availability.js";
import type { ConnectedProviderRow } from "../settings/connected-providers.js";
import type { LocalEngineStatus } from "../local-engine/local-library-types.js";
import type { ProviderCatalogStatusRow } from "../models/provider-catalog-status.js";
import {
  wordCatalogRow,
  type WireProviderCatalogStatusRow
} from "../provider/provider-catalog-failure.js";
import type { SnapshotIdentityCache } from "./state-snapshot-cache.js";

/**
 * The model catalog's share of the state snapshot. `providerCatalogStatus`,
 * `connectedProviders` and `localEngine` are patchable; the other two travel in
 * full-state frames.
 */
export interface CatalogSnapshotFields {
  /** Catalog health per provider, default first. */
  providerCatalogStatus: WireProviderCatalogStatusRow[];
  /**
   * The Providers list: set-up providers in the order they were added, each
   * with its credential state and the models it has in the chat menu.
   */
  connectedProviders: ConnectedProviderRow[];
  /** Checked models a live listing proves gone; pickers hide them, the setting is untouched. */
  unavailableModels: ProviderModelRef[];
  /**
   * The chat picker's models, grouped by provider in the Mac picker's order
   * (`buildModelChoices`); clients without settings access render this instead
   * of the flat `availableModels`.
   */
  modelChoices: ModelChoice[];
  /** Mokun's own engine, its downloads and suggestions; null in a build without it. */
  localEngine: LocalEngineStatus | null;
}

/** Host getters behind `CatalogSnapshotFields`; read per snapshot, never captured. */
export interface CatalogSnapshotSources {
  localLibrary?: { status(): LocalEngineStatus | undefined };
  getProviderCatalogStatus?: () => ProviderCatalogStatusRow[];
  getConnectedProviders?: () => ConnectedProviderRow[];
  /** Checked models a live listing proves gone (`models/model-availability.ts`). */
  getUnavailableModels?: () => ProviderModelRef[];
  getModelChoices?: () => ModelChoice[];
}

export function catalogSnapshotFields(
  deps: CatalogSnapshotSources,
  identity: SnapshotIdentityCache
): CatalogSnapshotFields {
  return {
    providerCatalogStatus: identity.stable(
      "providerCatalogStatus",
      (deps.getProviderCatalogStatus?.() ?? []).map(wordCatalogRow)
    ),
    connectedProviders: identity.stable("connectedProviders", deps.getConnectedProviders?.() ?? []),
    unavailableModels: identity.stable("unavailableModels", deps.getUnavailableModels?.() ?? []),
    modelChoices: identity.stable("modelChoices", deps.getModelChoices?.() ?? []),
    localEngine: identity.stable("localEngine", deps.localLibrary?.status() ?? null)
  };
}
