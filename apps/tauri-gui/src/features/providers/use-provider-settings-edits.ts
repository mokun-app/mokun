/**
 * The edits the Providers pane saves into the settings record as they are
 * made: a field that passes its check, a model switch, a model's limits, a
 * model's name, the local reliability tier. Each one shows at once, is applied
 * to the stored record and goes back when the save fails.
 */

import { useState } from "react";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { changeSettingsRecord } from "../settings/save-settings-patch.js";
import type { ProviderSettingsActions } from "./provider-actions.js";
import type { ProviderEntry } from "./provider-catalog.js";
import { fieldProblem, fieldProblemText } from "./provider-field-validation.js";
import {
  EMPTY_FIELD,
  RELIABILITY_TIERS,
  applyProviderDrafts,
  enabledModelsFrom,
  readSettingString,
  removeEnabledModel,
  renameEnabledModel,
  setModelOverrides,
  slotDisplayName,
  toggleEnabledModel,
  type EnabledModel,
  type ModelOverrides,
  type SettingsRecord
} from "./provider-settings-model.js";

export interface SettingsEdits {
  /** The text under a field whose last value could not be saved. */
  fieldError: (providerId: string, key: string) => string | null;
  /** What a field shows: its stored value, the slot's name under `slotName`. */
  fieldValue: (entry: ProviderEntry, key: string) => string;
  commitField: (entry: ProviderEntry, key: string, value: string) => void;
  toggleModel: (providerId: string, model: string) => void;
  setOverrides: (providerId: string, model: string, overrides: ModelOverrides) => void;
  renameModel: (providerId: string, model: string, label: string) => void;
  removeModel: (providerId: string, model: string) => void;
  setReliabilityTier: (value: string) => void;
  saveError: string | null;
  clearSaveError: () => void;
}

export function useProviderSettingsEdits(input: {
  settings: SettingsRecord | null;
  latestSettings: () => SettingsRecord | null;
  setSettings: (next: SettingsRecord | null) => void;
  settingsActions: ProviderSettingsActions;
  onChanged: () => void;
}): SettingsEdits {
  const { settings, latestSettings, setSettings, settingsActions, onChanged } = input;
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [saveError, setSaveError] = useState<string | null>(null);

  const persist = (change: (record: SettingsRecord) => SettingsRecord): void => {
    const previous = latestSettings();
    if (!previous) return;
    setSettings(change(previous));
    setSaveError(null);
    void changeSettingsRecord(settingsActions, change)
      .then(() => onChanged())
      .catch((error: unknown) => {
        setSettings(previous);
        setSaveError(unknownErrorMessage(error));
      });
  };
  const changeChecked = (change: (list: EnabledModel[]) => EnabledModel[]): void =>
    persist((record) => ({ ...record, enabledModels: change(enabledModelsFrom(record)) }));
  const problemKey = (providerId: string, key: string): string => `${providerId}\u0000${key}`;

  return {
    fieldError: (providerId, key) => problems[problemKey(providerId, key)] ?? null,
    fieldValue: (entry, key) =>
      key === "slotName"
        ? slotDisplayName(settings, entry.id, entry.name)
        : readSettingString(settings, key),
    commitField: (entry, key, value) => {
      const problem = fieldProblem(key, value);
      setProblems((current) => {
        const next = { ...current };
        if (problem) next[problemKey(entry.id, key)] = fieldProblemText(problem);
        else delete next[problemKey(entry.id, key)];
        return next;
      });
      if (problem) return;
      persist(
        (record) =>
          applyProviderDrafts(
            record,
            entry.id,
            (name) => (name === key ? { ...EMPTY_FIELD, dirty: true, draft: value } : EMPTY_FIELD),
            entry
          ).next
      );
    },
    toggleModel: (providerId, model) => {
      const isOn = (list: EnabledModel[]): boolean =>
        list.some((entry) => entry.provider === providerId && entry.model === model);
      // What the switch showed decides: a model another window switched meanwhile is not flipped back.
      const wasOn = isOn(enabledModelsFrom(latestSettings()));
      changeChecked((list) =>
        isOn(list) === wasOn ? toggleEnabledModel(list, providerId, model) : list
      );
    },
    setOverrides: (providerId, model, overrides) =>
      changeChecked((list) => setModelOverrides(list, providerId, model, overrides)),
    renameModel: (providerId, model, label) =>
      changeChecked((list) => renameEnabledModel(list, providerId, model, label)),
    removeModel: (providerId, model) =>
      changeChecked((list) => removeEnabledModel(list, providerId, model)),
    setReliabilityTier: (value) => {
      if (!(RELIABILITY_TIERS as readonly string[]).includes(value)) return;
      persist((record) => ({ ...record, modelReliabilityTierOverride: value }));
    },
    saveError,
    clearSaveError: () => setSaveError(null)
  };
}
