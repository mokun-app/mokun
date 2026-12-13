import { describe, expect, it } from "vitest";

import { CAPABLE_CATALOG_SOAK_JUSTIFICATION } from "./model-catalog-soak.js";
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

describe("model-runtime-catalog capable soak inventory", () => {
  const profiles = buildModelRuntimeProfiles(DEFAULT_PROFILE);

  it("every catalog row with capable soak justification documents it", () => {
    const capableCatalog = profiles.filter((p) => p.soakJustification !== undefined);
    expect(capableCatalog.length).toBeGreaterThan(10);
    for (const profile of capableCatalog) {
      expect(profile.soakJustification, profile.label).toBeTruthy();
      expect(profile.soakJustification!.length).toBeGreaterThan(20);
    }
  });

  it("fragile MoE catalog rows do not require soak justification", () => {
    const fragile = profiles.filter((p) => reliabilityTierFromProfile(p) === "fragile");
    expect(fragile.every((p) => p.preferStructuredToolCalls === true)).toBe(true);
  });

  it("exports a non-empty shared capable soak string", () => {
    expect(CAPABLE_CATALOG_SOAK_JUSTIFICATION).toContain("2026-08-28");
  });
});
