import { readFile } from "node:fs/promises";

import type { ProviderModel } from "../provider/openai-compatible-gateway.js";
import {
  servingCapabilityIdentityKey,
  type ServingCapabilityIdentity
} from "../provider/request-context-identity.js";
import type { FeatureGateResult, ModelCapability } from "./types.js";
import { recommendedPromptTokensForWindow } from "./model-profile-evidence.js";
import { resolveModelRuntimeProfile } from "./model-runtime-profile.js";

export interface CapabilityProbeRunner {
  probeTools(modelId: string): Promise<boolean>;
  probeVision(modelId: string): Promise<boolean>;
}

export class CapabilityRegistry {
  private readonly entries = new Map<string, ModelCapability>();

  loadFromModels(models: ProviderModel[], identity?: ServingCapabilityIdentity): void {
    for (const model of models) {
      const inferred = inferCapabilities(model.id, undefined, model.serving);
      this.entries.set(servingCapabilityIdentityKey(model.id, identity), inferred);
    }
  }

  async loadOverrides(overridePath: string): Promise<void> {
    try {
      const content = await readFile(overridePath, "utf8");
      const parsed = JSON.parse(content) as {
        models?: Array<Partial<ModelCapability> & { id: string }>;
      };

      for (const entry of parsed.models ?? []) {
        const current =
          this.entries.get(servingCapabilityIdentityKey(entry.id)) ??
          inferCapabilities(entry.id, {
            supportsTools: false,
            supportsVision: false,
            supportsReasoning: true,
            maxContextTokens: 32768,
            recommendedMaxPromptTokens: 16384,
            speedTier: "unknown"
          });

        this.entries.set(servingCapabilityIdentityKey(entry.id), {
          ...current,
          ...entry,
          id: entry.id
        });
      }
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "ENOENT") return;
      throw error;
    }
  }

  async runProbes(
    modelIds: string[],
    probes: CapabilityProbeRunner,
    identity?: ServingCapabilityIdentity
  ): Promise<void> {
    for (const modelId of modelIds) {
      const key = servingCapabilityIdentityKey(modelId, identity);
      const current = this.entries.get(key) ?? inferCapabilities(modelId);

      const [supportsTools, supportsVision] = await Promise.all([
        probes.probeTools(modelId),
        probes.probeVision(modelId)
      ]);

      this.entries.set(key, {
        ...current,
        supportsTools,
        supportsVision
      });
    }
  }

  get(modelId: string, identity?: ServingCapabilityIdentity): ModelCapability | undefined {
    return this.entries.get(servingCapabilityIdentityKey(modelId, identity));
  }

  gateVision(modelId: string, identity?: ServingCapabilityIdentity): FeatureGateResult {
    const capability = this.get(modelId, identity);
    if (capability === undefined) {
      return {
        enabled: false,
        reason: "Model capability is unknown",
        remediation: "Run model capability probe or choose a known vision model"
      };
    }

    if (!capability.supportsVision) {
      return {
        enabled: false,
        reason: `${modelId} does not advertise vision support`,
        remediation: "Switch to a vision-capable model or set a vision role override"
      };
    }

    return { enabled: true };
  }

  gateTools(modelId: string, identity?: ServingCapabilityIdentity): FeatureGateResult {
    const capability = this.get(modelId, identity);
    if (capability === undefined) {
      return {
        enabled: false,
        reason: "Model capability is unknown",
        remediation: "Run model capability probe or choose a known tool model"
      };
    }

    if (!capability.supportsTools) {
      return {
        enabled: false,
        reason: `${modelId} has unreliable tool support`,
        remediation: "Switch to a model with supportsTools=true"
      };
    }

    return { enabled: true };
  }
}

function inferCapabilities(
  modelId: string,
  fallback?: Omit<ModelCapability, "id">,
  serving?: ProviderModel["serving"]
): ModelCapability {
  const profile = resolveModelRuntimeProfile(modelId);
  const exactServing = serving?.identity.status === "exact-match" ? serving : undefined;
  const servingTools = exactServing?.capabilities.toolUse;
  const servingVision = exactServing?.capabilities.vision;
  const servingReasoning = exactServing?.capabilities.reasoning;
  const servingContext = exactServing?.contextTokens.value;

  const speedTier: ModelCapability["speedTier"] =
    profile.maxContextTokens <= 16_384
      ? "local-fast"
      : profile.maxContextTokens >= 131_072
        ? "local-slow"
        : "local-medium";

  return {
    id: modelId,
    supportsTools:
      servingTools?.status === "reported" ? servingTools.value === true : profile.supportsTools,
    supportsVision:
      servingVision?.status === "reported" ? servingVision.value === true : profile.supportsVision,
    supportsReasoning:
      servingReasoning?.status === "reported"
        ? servingReasoning.value === true
        : profile.reasoningMode !== "unknown",
    supportsStructuredOutput: profile.supportsStructuredOutput,
    reasoningMode:
      servingReasoning?.status === "reported"
        ? servingReasoning.value === true
          ? "thinking"
          : "non-thinking"
        : profile.reasoningMode,
    maxContextTokens: servingContext ?? profile.maxContextTokens,
    recommendedMaxPromptTokens:
      servingContext === undefined
        ? profile.recommendedMaxPromptTokens
        : recommendedPromptTokensForWindow(servingContext),
    toolLoopMaxTokens: profile.toolLoopMaxTokens,
    finalMaxTokens: profile.finalMaxTokens,
    speedTier,
    ...(fallback ?? {})
  };
}
