/**
 * The edits the Providers pane saves into the settings record as they are
 * made: a field that passes its check, a model switch, a model's limits, a
 * model's name, the local reliability tier. Each one lands in the record
 * optimistically and goes back when the save fails.
 */

import { useState } from "react";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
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

  const persist = (next: SettingsRecord): void => {
    const previous = latestSettings();
    setSettings(next);
    setSaveError(null);
    void settingsActions
      .save(next)
      .then(() => onChanged())
      .catch((error: unknown) => {
        setSettings(previous);
        setSaveError(unknownErrorMessage(error));
      });
  };
  const checked = (): EnabledModel[] => enabledModelsFrom(latestSettings());
  const withChecked = (list: EnabledModel[]): void => {
    persist({ ...(latestSettings() ?? {}), enabledModels: list });
  };
  const problemKey = (providerId: string, key: string): string => `${providerId}\u0000${key}`;

  return {
    fieldError: (providerId, key) => problems[problemKey(providerId, key)] ?? null,
    fieldValue: (entry, key) =>
      key === "slotName"
        ? slotDisplayName(settings, entry.id, entry.name)
        : readSettingString(settings, key),
    commitField: (entry, key, value) => {
      const record = latestSettings();
      const problem = fieldProblem(key, value);
      setProblems((current) => {
        const next = { ...current };
        if (problem) next[problemKey(entry.id, key)] = fieldProblemText(problem);
        else delete next[problemKey(entry.id, key)];
        return next;
      });
      if (problem || !record) return;
      const { next } = applyProviderDrafts(
        record,
        entry.id,
        (name) => (name === key ? { ...EMPTY_FIELD, dirty: true, draft: value } : EMPTY_FIELD),
        entry
      );
      persist(next);
    },
    toggleModel: (providerId, model) =>
      withChecked(toggleEnabledModel(checked(), providerId, model)),
    setOverrides: (providerId, model, overrides) =>
      withChecked(setModelOverrides(checked(), providerId, model, overrides)),
    renameModel: (providerId, model, label) =>
      withChecked(renameEnabledModel(checked(), providerId, model, label)),
    removeModel: (providerId, model) =>
      withChecked(removeEnabledModel(checked(), providerId, model)),
    setReliabilityTier: (value) => {
      const record = latestSettings();
      if (!record || !(RELIABILITY_TIERS as readonly string[]).includes(value)) return;
      persist({ ...record, modelReliabilityTierOverride: value });
    },
    saveError,
    clearSaveError: () => setSaveError(null)
  };
}
