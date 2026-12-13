import type { ModelRuntimeProfile } from "./model-runtime-profile.js";
import { CAPABLE_CATALOG_SOAK_JUSTIFICATION } from "./model-catalog-soak.js";
import {
  DEEPSEEK_R1_SAMPLING,
  DEEPSEEK_V3_2_SAMPLING,
  DEEPSEEK_V4_SAMPLING,
  GLM_4_6_SAMPLING,
  GLM_SAMPLING
} from "./sampling-policy.js";

type DefaultProfile = Omit<ModelRuntimeProfile, "idPattern" | "label">;

/** Catalog rows: DeepSeek and GLM rows (data, in match order). */
export function deepseekGlmProfiles(DEFAULT_PROFILE: DefaultProfile): ModelRuntimeProfile[] {
  return [
    {
      ...DEFAULT_PROFILE,
      idPattern: /deepseek[-_/ ]*v4/i,
      label: "DeepSeek-V4",
      soakJustification: CAPABLE_CATALOG_SOAK_JUSTIFICATION,
      sampling: DEEPSEEK_V4_SAMPLING,
      maxContextTokens: 1_048_576,
      toolLoopMaxTokens: 32_768,
      finalMaxTokens: 65_536,
      reasoningMode: "thinking",
      disableReasoningRequestMode: "omit"
    },
    {
      ...DEFAULT_PROFILE,
      idPattern: /deepseek[-_/ ]*v3\.?2/i,
      label: "DeepSeek-V3.2",
      soakJustification: CAPABLE_CATALOG_SOAK_JUSTIFICATION,
      sampling: DEEPSEEK_V3_2_SAMPLING,
      maxContextTokens: 163_840,
      toolLoopMaxTokens: 16_384,
      finalMaxTokens: 32_768,
      reasoningMode: "thinking",
      disableReasoningRequestMode: "omit"
    },
    {
      ...DEFAULT_PROFILE,
      idPattern: /deepseek[-_/ ]*r1|r1[-_/ ]*(?:distill|0528)/i,
      label: "DeepSeek-R1",
      soakJustification: CAPABLE_CATALOG_SOAK_JUSTIFICATION,
      sampling: DEEPSEEK_R1_SAMPLING,
      maxContextTokens: 163_840,
      toolLoopMaxTokens: 16_384,
      finalMaxTokens: 32_768,
      reasoningMode: "thinking",
      disableReasoningRequestMode: "omit"
    },
    {
      ...DEFAULT_PROFILE,
      idPattern: /glm[-_/ ]*4\.?6\b/i,
      label: "GLM-4.6",
      soakJustification: CAPABLE_CATALOG_SOAK_JUSTIFICATION,
      sampling: GLM_4_6_SAMPLING,
      maxContextTokens: 202_752,
      toolLoopMaxTokens: 16_384,
      finalMaxTokens: 32_768,
      reasoningMode: "thinking",
      disableReasoningRequestMode: "omit"
    },
    {
      ...DEFAULT_PROFILE,
      idPattern: /glm[-_/ ]*(?:5(?:\.?\d+)?|4\.?[57])\b/i,
      label: "GLM-5/4.7",
      soakJustification: CAPABLE_CATALOG_SOAK_JUSTIFICATION,
      sampling: GLM_SAMPLING,
      maxContextTokens: 1_048_576,
      toolLoopMaxTokens: 32_768,
      finalMaxTokens: 65_536,
      reasoningMode: "thinking",
      disableReasoningRequestMode: "omit"
    }
  ];
}
