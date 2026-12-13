import type { ModelRuntimeProfile } from "./model-runtime-profile.js";
import { CAPABLE_CATALOG_SOAK_JUSTIFICATION } from "./model-catalog-soak.js";
import {
  DEVSTRAL_SAMPLING,
  GEMMA_SAMPLING,
  GPT_OSS_SAMPLING,
  MAGISTRAL_SAMPLING
} from "./sampling-policy.js";

type DefaultProfile = Omit<ModelRuntimeProfile, "idPattern" | "label">;

/** Catalog rows: gpt-oss, Gemma 4, Devstral, Magistral and Mistral 2026 rows (data, in match order). */
export function gptGemmaMistralProfiles(DEFAULT_PROFILE: DefaultProfile): ModelRuntimeProfile[] {
  return [
    {
      ...DEFAULT_PROFILE,
      idPattern: /gpt[-_/ ]*oss[-_/ ]*(?:20b|120b)?/i,
      label: "gpt-oss",
      soakJustification: CAPABLE_CATALOG_SOAK_JUSTIFICATION,
      sampling: GPT_OSS_SAMPLING,
      maxContextTokens: 131_072,
      toolLoopMaxTokens: 16_384,
      finalMaxTokens: 32_768,
      reasoningMode: "thinking",
      disableReasoningRequestMode: "omit"
    },
    {
      ...DEFAULT_PROFILE,
      idPattern: /gemma[-_/ ]*4|gemma4/i,
      label: "Gemma 4",
      soakJustification: CAPABLE_CATALOG_SOAK_JUSTIFICATION,
      sampling: GEMMA_SAMPLING,
      maxContextTokens: 262_144,
      toolLoopMaxTokens: 12_288,
      finalMaxTokens: 24_576,
      supportsVision: true,
      reasoningMode: "thinking",
      disableReasoningRequestMode: "omit"
    },
    // Devstral / Magistral before the broader Mistral 2026 catch-all — they
    // publish different sampling (0.15 vs 0.7/0.95) and must not share a table.
    {
      ...DEFAULT_PROFILE,
      idPattern: /devstral/i,
      label: "Devstral 2",
      soakJustification: CAPABLE_CATALOG_SOAK_JUSTIFICATION,
      sampling: DEVSTRAL_SAMPLING,
      maxContextTokens: 262_144,
      toolLoopMaxTokens: 12_288,
      finalMaxTokens: 24_576,
      supportsVision: true,
      reasoningMode: "thinking",
      disableReasoningRequestMode: "omit"
    },
    {
      ...DEFAULT_PROFILE,
      idPattern: /magistral/i,
      label: "Magistral",
      soakJustification: CAPABLE_CATALOG_SOAK_JUSTIFICATION,
      sampling: MAGISTRAL_SAMPLING,
      maxContextTokens: 262_144,
      toolLoopMaxTokens: 12_288,
      finalMaxTokens: 24_576,
      supportsVision: true,
      reasoningMode: "thinking",
      disableReasoningRequestMode: "omit"
    },
    {
      ...DEFAULT_PROFILE,
      idPattern:
        /mistral[-_/ ]*(?:small[-_/ ]*4|medium[-_/ ]*3\.?5|3\b|2603|26\.0[34])|ministral[-_/ ]*3|leanstral/i,
      label: "Mistral 2026",
      soakJustification: CAPABLE_CATALOG_SOAK_JUSTIFICATION,
      maxContextTokens: 262_144,
      toolLoopMaxTokens: 12_288,
      finalMaxTokens: 24_576,
      supportsVision: true,
      reasoningMode: "thinking",
      disableReasoningRequestMode: "omit"
    }
  ];
}
