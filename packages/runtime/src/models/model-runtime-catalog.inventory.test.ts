import { describe, expect, it } from "vitest";

import { buildModelRuntimeProfiles } from "./model-runtime-catalog.js";
import {
  deriveModelAdaptivity,
  reliabilityTierFromProfile,
  type ModelRuntimeProfile
} from "./model-runtime-profile.js";

const DEFAULT_PROFILE: Omit<ModelRuntimeProfile, "idPattern" | "label"> = {
  ...deriveModelAdaptivity("unknown"),
  maxContextTokens: 65_536,
  recommendedMaxPromptTokens: 32_768,
  toolLoopMaxTokens: 8_192,
  finalMaxTokens: 12_288,
  supportsTools: true,
  supportsVision: false,
  supportsStructuredOutput: true,
  reasoningMode: "unknown",
  systemPlacement: "leading_or_interleaved",
  nonStreamingTools: true,
  disableReasoningRequestMode: "omit",
  forcedToolMode: false,
  preferredEditFormat: "replace",
  preferStructuredToolCalls: false
};

describe("model-runtime-catalog inventory", () => {
  const profiles = buildModelRuntimeProfiles(DEFAULT_PROFILE);

  it("fragile MoE catalog rows prefer the structured envelope", () => {
    const fragile = profiles.filter((p) => reliabilityTierFromProfile(p) === "fragile");
    expect(fragile.every((p) => p.preferStructuredToolCalls === true)).toBe(true);
  });
});
