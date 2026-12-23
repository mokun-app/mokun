import type { ModelRuntimeProfile } from "./model-runtime-profile.js";
import { GPT_OSS_SAMPLING } from "./sampling-policy.js";

type DefaultProfile = Omit<ModelRuntimeProfile, "idPattern" | "label">;

/** Catalog rows: gpt-oss, Gemma 4, Devstral, Magistral and Mistral 2026 rows (data, in match order). */
export function gptGemmaMistralProfiles(DEFAULT_PROFILE: DefaultProfile): ModelRuntimeProfile[] {
  return [
    {
      ...DEFAULT_PROFILE,
      idPattern: /gpt[-_/ ]*oss[-_/ ]*(?:20b|120b)?/i,
      label: "gpt-oss",
      sampling: GPT_OSS_SAMPLING,
      toolLoopMaxTokens: 16_384,
      finalMaxTokens: 32_768,
      disableReasoningRequestMode: "omit"
    },
    {
      ...DEFAULT_PROFILE,
      idPattern: /gemma[-_/ ]*4|gemma4/i,
      label: "Gemma 4",
      toolLoopMaxTokens: 12_288,
      finalMaxTokens: 24_576,
      disableReasoningRequestMode: "omit"
    },
    {
      ...DEFAULT_PROFILE,
      idPattern: /devstral/i,
      label: "Devstral 2",
      toolLoopMaxTokens: 12_288,
      finalMaxTokens: 24_576,
      disableReasoningRequestMode: "omit"
    },
    {
      ...DEFAULT_PROFILE,
      idPattern: /magistral/i,
      label: "Magistral",
      toolLoopMaxTokens: 12_288,
      finalMaxTokens: 24_576,
      disableReasoningRequestMode: "omit"
    },
    {
      ...DEFAULT_PROFILE,
      idPattern:
        /mistral[-_/ ]*(?:small[-_/ ]*4|medium[-_/ ]*3\.?5|3\b|2603|26\.0[34])|ministral[-_/ ]*3|leanstral/i,
      label: "Mistral 2026",
      toolLoopMaxTokens: 12_288,
      finalMaxTokens: 24_576,
      disableReasoningRequestMode: "omit"
    }
  ];
}
