/**
 * What the Providers pane derives from its data: the checked models, names,
 * the picker list, which provider and model chats run on, and the list rows.
 */

import { useMemo } from "react";
import type { ModelChoiceRef } from "../../domain/unavailable-models.js";
import {
  providerCatalogRow,
  type ProviderCatalogStatusRow
} from "../../domain/provider-catalog-status.js";
import type { ProviderListItem } from "./ProviderList.js";
import { needsAddress, providerListStatus } from "./provider-pane-rows.js";
import {
  enabledModelsFrom,
  liveProviderIdFrom,
  slotDisplayName,
  type EnabledModel
} from "./provider-settings-model.js";
import { modelChoicesOrChecked } from "./provider-switch-plan.js";
import type { ProviderPaneData } from "./use-provider-pane-data.js";
import type { KeyStore } from "./key-store-text.js";

export interface ProviderPaneModel {
  checked: EnabledModel[];
  nameOf: (providerId: string) => string;
  choices: ModelChoiceRef[];
  liveProvider: string;
  live: { provider: string; model: string | null };
  items: ProviderListItem[];
  keyStore: KeyStore;
}

export function useProviderPaneModel(input: {
  data: ProviderPaneData;
  modelChoices: ReadonlyArray<ModelChoiceRef> | null;
  activeModel: string | null;
  /** `useKeyStoreName`. */
  keyStore: KeyStore;
  catalogStatus: ReadonlyArray<ProviderCatalogStatusRow>;
}): ProviderPaneModel {
  const { data, catalogStatus } = input;
  const checked = useMemo(() => enabledModelsFrom(data.settings), [data.settings]);
  const nameOf = (providerId: string): string => {
    const row = data.rows.find((candidate) => candidate.provider === providerId);
    return slotDisplayName(
      data.settings,
      providerId,
      row?.label ?? data.providers.find((p) => p.id === providerId)?.name ?? providerId
    );
  };
  const choices = useMemo(
    () => modelChoicesOrChecked(input.modelChoices, checked, nameOf),
    // `nameOf` reads rows, providers and settings, which are listed here.
    [input.modelChoices, checked, data.rows, data.providers, data.settings]
  );
  const liveProvider =
    data.rows.find((row) => row.isLive)?.provider ?? liveProviderIdFrom(data.settings);
  return {
    checked,
    nameOf,
    choices,
    liveProvider,
    live: { provider: liveProvider, model: input.activeModel },
    keyStore: input.keyStore,
    items: data.rows.map((row) => {
      const { line, offline } = providerListStatus(
        row,
        providerCatalogRow(catalogStatus, row.provider),
        needsAddress(row.provider, data.settings)
      );
      return {
        id: row.provider,
        name: nameOf(row.provider),
        line,
        offline,
        selfHosted: row.selfHosted,
        count: row.enabledModelCount
      };
    })
  };
}
