import type { ProviderModel } from "../provider/openai-compatible-gateway.js";

/**
 * Which model a request runs on. `main` is the model picked in the composer
 * (`defaultModel`) and never has an override; it also reads every image.
 * `subagent` may route to its own provider + model from settings.
 */
export type ModelRole = "main" | "subagent";

/**
 * Refresh serving metadata (context window, model descriptors) for the model a
 * role is about to run. `force` re-probes past the discovery cache — after the
 * server rejected a prompt as too long without naming its window.
 */
export type PrepareServingModel = (
  role: ModelRole,
  modelId: string,
  options?: { force?: boolean }
) => Promise<void>;

/** Settings-backed per-role model overrides (`main` is `defaultModel`). */
export interface ModelRoleOverrides {
  subagent: string | null;
}

export interface PersistedModelSelection {
  schemaVersion: "1.0.0";
  selectedAt: number;
  defaultModel: string;
  roleOverrides: ModelRoleOverrides;
  /**
   * Served model id → catalog id. A llama.cpp alias inherits that catalog
   * row (context, tool-loop ceiling, edit format) instead of the generic
   * unknown-model defaults.
   */
  modelRefs?: Readonly<Record<string, string>>;
}

export interface ModelCapability {
  id: string;
  supportsTools: boolean;
  supportsVision: boolean;
  supportsReasoning: boolean;
  supportsStructuredOutput?: boolean;
  reasoningMode?: "thinking" | "non-thinking" | "unknown";
  maxContextTokens: number;
  recommendedMaxPromptTokens: number;
  toolLoopMaxTokens?: number;
  finalMaxTokens?: number;
  speedTier: "local-fast" | "local-medium" | "local-slow" | "unknown";
}

export interface FeatureGateResult {
  enabled: boolean;
  reason?: string;
  remediation?: string;
}

export interface ModelCatalog {
  models: ProviderModel[];
  source: "live" | "cache";
  fetchedAt: number;
}
