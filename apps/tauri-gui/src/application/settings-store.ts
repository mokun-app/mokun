/**
 * Non-secret settings forms. Provider keys and other credentials are
 * explicitly out of scope — they live in the native credential store
 * and must never enter renderer state, persisted snapshots, or logs.
 * This store owns model selection (snapshot-synced) with pending/error
 * treatment for the `setModel` round-trip.
 */

import { uiText } from "../i18n/ui-text.js";

export interface SettingsState {
  activeModel: string | null;
  availableModels: string[];
  pendingModel: string | null;
  modelError: string | null;
}

export const INITIAL_SETTINGS: SettingsState = {
  activeModel: null,
  availableModels: [],
  pendingModel: null,
  modelError: null
};

export interface SnapshotModelData {
  activeModel: string | null;
  availableModels: string[];
}

/**
 * Adopt snapshot model identity. Clears any pending selection (fresh truth
 * arrived) and any sticky error. Returns the input state on identical
 * content so subscribers can bail out.
 */
export function settingsModelsSynced(state: SettingsState, data: SnapshotModelData): SettingsState {
  const available = data.availableModels.filter((entry) => typeof entry === "string");
  if (
    state.activeModel === data.activeModel &&
    state.availableModels.length === available.length &&
    state.availableModels.every((entry, index) => entry === available[index]) &&
    state.pendingModel === null &&
    state.modelError === null
  ) {
    return state;
  }
  return {
    activeModel: data.activeModel,
    availableModels: available,
    pendingModel: null,
    modelError: null
  };
}

export function modelSubmitStarted(state: SettingsState, model: string): SettingsState {
  if (model.length === 0) return state;
  if (state.pendingModel === model && state.modelError === null) return state;
  return { ...state, pendingModel: model, modelError: null };
}

export function modelSubmitFailed(state: SettingsState, error: string): SettingsState {
  const message = error.length > 0 ? error : uiText("app.errors.modelChange");
  if (state.pendingModel === null && state.modelError === message) return state;
  return { ...state, pendingModel: null, modelError: message };
}
