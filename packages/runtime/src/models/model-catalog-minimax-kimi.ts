import type { ModelRuntimeProfile } from "./model-runtime-profile.js";
import { CAPABLE_CATALOG_SOAK_JUSTIFICATION } from "./model-catalog-soak.js";
import {
  KIMI_K2_INSTRUCT_SAMPLING,
  KIMI_K2_SAMPLING,
  KIMI_K3_SAMPLING,
  MINIMAX_M2_SAMPLING,
  MINIMAX_M3_SAMPLING
} from "./sampling-policy.js";

type DefaultProfile = Omit<ModelRuntimeProfile, "idPattern" | "label">;

/** Catalog rows: MiniMax and Kimi rows (data, in match order). */
export function minimaxKimiProfiles(DEFAULT_PROFILE: DefaultProfile): ModelRuntimeProfile[] {
  return [
    {
      ...DEFAULT_PROFILE,
      idPattern: /minimax[-_/ ]*m3\b/i,
      label: "MiniMax-M3",
      soakJustification: CAPABLE_CATALOG_SOAK_JUSTIFICATION,
      sampling: MINIMAX_M3_SAMPLING,
      maxContextTokens: 1_048_576,
      toolLoopMaxTokens: 32_768,
      finalMaxTokens: 65_536,
      supportsVision: true,
      reasoningMode: "thinking",
      disableReasoningRequestMode: "omit"
    },
    {
      ...DEFAULT_PROFILE,
      idPattern: /minimax[-_/ ]*m2\b/i,
      label: "MiniMax-M2",
      soakJustification: CAPABLE_CATALOG_SOAK_JUSTIFICATION,
      sampling: MINIMAX_M2_SAMPLING,
      maxContextTokens: 204_800,
      toolLoopMaxTokens: 16_384,
      finalMaxTokens: 32_768,
      reasoningMode: "thinking",
      disableReasoningRequestMode: "omit"
    },
    {
      ...DEFAULT_PROFILE,
      idPattern: /kimi[-_/ ]*k3\b/i,
      label: "Kimi-K3",
      soakJustification: CAPABLE_CATALOG_SOAK_JUSTIFICATION,
      sampling: KIMI_K3_SAMPLING,
      maxContextTokens: 1_048_576,
      toolLoopMaxTokens: 32_768,
      finalMaxTokens: 65_536,
      supportsVision: true,
      reasoningMode: "thinking",
      disableReasoningRequestMode: "omit"
    },
    {
      ...DEFAULT_PROFILE,
      idPattern: /kimi[-_/ ]*k2[-_/ ]*instruct\b/i,
      label: "Kimi-K2-Instruct",
      soakJustification: CAPABLE_CATALOG_SOAK_JUSTIFICATION,
      sampling: KIMI_K2_INSTRUCT_SAMPLING,
      maxContextTokens: 131_072,
      toolLoopMaxTokens: 16_384,
      finalMaxTokens: 32_768,
      reasoningMode: "non-thinking",
      disableReasoningRequestMode: "omit"
    },
    {
      ...DEFAULT_PROFILE,
      idPattern: /kimi[-_/ ]*k2(?:\.?[567])?\b/i,
      label: "Kimi-K2",
      soakJustification: CAPABLE_CATALOG_SOAK_JUSTIFICATION,
      sampling: KIMI_K2_SAMPLING,
      maxContextTokens: 262_144,
      toolLoopMaxTokens: 16_384,
      finalMaxTokens: 32_768,
      supportsVision: true,
      reasoningMode: "thinking",
      disableReasoningRequestMode: "omit"
    }
  ];
}
