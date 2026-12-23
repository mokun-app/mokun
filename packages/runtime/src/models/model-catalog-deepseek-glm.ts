import type { ModelRuntimeProfile } from "./model-runtime-profile.js";
import { DEEPSEEK_V4_SAMPLING, GLM_4_6_SAMPLING } from "./sampling-policy.js";

type DefaultProfile = Omit<ModelRuntimeProfile, "idPattern" | "label">;

/** Catalog rows: DeepSeek and GLM rows (data, in match order). */
export function deepseekGlmProfiles(DEFAULT_PROFILE: DefaultProfile): ModelRuntimeProfile[] {
  return [
    {
      ...DEFAULT_PROFILE,
      idPattern: /deepseek[-_/ ]*v4/i,
      label: "DeepSeek-V4",
      sampling: DEEPSEEK_V4_SAMPLING,
      toolLoopMaxTokens: 32_768,
      finalMaxTokens: 65_536,
      disableReasoningRequestMode: "omit"
    },
    {
      ...DEFAULT_PROFILE,
      idPattern: /deepseek[-_/ ]*v3\.?2/i,
      label: "DeepSeek-V3.2",
      toolLoopMaxTokens: 16_384,
      finalMaxTokens: 32_768,
      disableReasoningRequestMode: "omit"
    },
    {
      ...DEFAULT_PROFILE,
      idPattern: /deepseek[-_/ ]*r1|r1[-_/ ]*(?:distill|0528)/i,
      label: "DeepSeek-R1",
      toolLoopMaxTokens: 16_384,
      finalMaxTokens: 32_768,
      disableReasoningRequestMode: "omit"
    },
    {
      ...DEFAULT_PROFILE,
      idPattern: /glm[-_/ ]*4\.?6\b/i,
      label: "GLM-4.6",
      sampling: GLM_4_6_SAMPLING,
      toolLoopMaxTokens: 16_384,
      finalMaxTokens: 32_768,
      disableReasoningRequestMode: "omit"
    },
    {
      ...DEFAULT_PROFILE,
      idPattern: /glm[-_/ ]*(?:5(?:\.?\d+)?|4\.?[57])\b/i,
      label: "GLM-5/4.7",
      toolLoopMaxTokens: 32_768,
      finalMaxTokens: 65_536,
      disableReasoningRequestMode: "omit"
    }
  ];
}
