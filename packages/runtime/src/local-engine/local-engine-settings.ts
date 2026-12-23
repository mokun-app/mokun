/** What the user chose for Mokun's own engine (`AppSettings.localEngine`); everything absent is automatic. */

export interface LocalModelChoices {
  /** Conversation length in tokens. */
  contextTokens?: number;
}

export interface LocalEngineSettings {
  /** Folder new models go to; Mokun's own when absent. */
  modelsDir?: string;
  /** Also offer the models other apps on this computer already downloaded. */
  useOtherAppsModels?: boolean;
  /** Per model id. */
  models?: Record<string, LocalModelChoices>;
}

/** The wire id of Mokun's own engine among the providers. */
export const LOCAL_ENGINE_PROVIDER_ID = "mokun";
