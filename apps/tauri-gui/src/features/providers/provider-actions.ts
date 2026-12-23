/**
 * The ports of the Providers pane: provider list and checks over IPC, the
 * settings record, and the commands that need the runtime (remove a provider,
 * choose the live model, the ChatGPT plan sign-in).
 */

import type { LocalModelActions } from "../local-models/local-model-actions.js";
import type { ChatgptPlanActions } from "./chatgpt-plan.js";
import type { LocalServer } from "./local-servers.js";
import { readProviderEntry, type ProviderEntry } from "./provider-catalog.js";
import type { ProviderModelsResult, ProviderTestResult } from "./provider-settings-model.js";

export {
  readProviderEntry,
  type ProviderEntry,
  type ProviderModelsResult,
  type ProviderTestResult
};

export interface RemoveProviderResult {
  /** Where chats continue when the removed provider served them; null otherwise. */
  switchedTo: { provider: string; model: string } | null;
}

export interface ProviderActions {
  list: () => Promise<ProviderEntry[]>;
  test: (provider?: string) => Promise<ProviderTestResult>;
  getModels: (provider?: string) => Promise<ProviderModelsResult>;
  /** Which model servers answer on this machine (first-run onboarding, Add provider). */
  discoverLocalServers: () => Promise<LocalServer[]>;
  /** Asks the runtime to re-list catalogs when a view opens; it decides which and how often. */
  revalidateCatalogs?: () => void;
  chatgptPlan?: ChatgptPlanActions;
  /** The models of Mokun's own engine. */
  localModels: LocalModelActions;
  /** Removes the provider's checked models, custom slot and place in the list (the key is the client's to delete). */
  removeProvider?: (provider: string) => Promise<RemoveProviderResult>;
  /** Makes `model` of `provider` the one chats run on. */
  chooseModel?: (model: string, provider: string) => Promise<boolean>;
}

export interface ProviderSettingsActions {
  load: () => Promise<Record<string, unknown> | null>;
  save: (settings: Record<string, unknown>) => Promise<void>;
}
