import type { ModelRuntimeProfile } from "./model-runtime-profile.js";
import {
  KIMI_K2_INSTRUCT_SAMPLING,
  KIMI_K2_SAMPLING,
  KIMI_K3_SAMPLING
} from "./sampling-policy.js";

type DefaultProfile = Omit<ModelRuntimeProfile, "idPattern" | "label">;

/** Catalog rows: MiniMax and Kimi rows (data, in match order). */
export function minimaxKimiProfiles(DEFAULT_PROFILE: DefaultProfile): ModelRuntimeProfile[] {
  return [
    {
      ...DEFAULT_PROFILE,
      idPattern: /minimax[-_/ ]*m3\b/i,
      label: "MiniMax-M3",
      toolLoopMaxTokens: 32_768,
      finalMaxTokens: 65_536,
      disableReasoningRequestMode: "omit"
    },
    {
      ...DEFAULT_PROFILE,
      idPattern: /minimax[-_/ ]*m2\b/i,
      label: "MiniMax-M2",
      toolLoopMaxTokens: 16_384,
      finalMaxTokens: 32_768,
      disableReasoningRequestMode: "omit"
    },
    {
      ...DEFAULT_PROFILE,
      idPattern: /kimi[-_/ ]*k3\b/i,
      label: "Kimi-K3",
      sampling: KIMI_K3_SAMPLING,
      toolLoopMaxTokens: 32_768,
      finalMaxTokens: 65_536,
      disableReasoningRequestMode: "omit"
    },
    {
      ...DEFAULT_PROFILE,
      idPattern: /kimi[-_/ ]*k2[-_/ ]*instruct\b/i,
      label: "Kimi-K2-Instruct",
      sampling: KIMI_K2_INSTRUCT_SAMPLING,
      toolLoopMaxTokens: 16_384,
      finalMaxTokens: 32_768,
      disableReasoningRequestMode: "omit"
    },
    {
      ...DEFAULT_PROFILE,
      idPattern: /kimi[-_/ ]*k2(?:\.?[567])?\b/i,
      label: "Kimi-K2",
      sampling: KIMI_K2_SAMPLING,
      toolLoopMaxTokens: 16_384,
      finalMaxTokens: 32_768,
      disableReasoningRequestMode: "omit"
    }
  ];
}
