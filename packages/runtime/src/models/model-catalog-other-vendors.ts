import type { ModelRuntimeProfile } from "./model-runtime-profile.js";
import { LLAMA4_SAMPLING } from "./sampling-policy.js";

type DefaultProfile = Omit<ModelRuntimeProfile, "idPattern" | "label">;

/** Catalog rows: Llama 4, Muse, Ling, Nemotron and Granite rows (data, in match order). */
export function otherVendorProfiles(DEFAULT_PROFILE: DefaultProfile): ModelRuntimeProfile[] {
  return [
    {
      ...DEFAULT_PROFILE,
      idPattern: /llama[-_/ ]*4|llama4/i,
      label: "Llama 4",
      sampling: LLAMA4_SAMPLING,
      toolLoopMaxTokens: 16_384,
      finalMaxTokens: 32_768,
      disableReasoningRequestMode: "omit"
    },
    {
      ...DEFAULT_PROFILE,
      idPattern: /muse[-_/ ]*glimmer/i,
      label: "Muse Glimmer",
      toolLoopMaxTokens: 16_384,
      finalMaxTokens: 32_768,
      disableReasoningRequestMode: "omit"
    },
    {
      ...DEFAULT_PROFILE,
      idPattern: /ling[-_/ ]*3(?:\.0)?\b/i,
      label: "Ling-3.0",
      toolLoopMaxTokens: 12_288,
      finalMaxTokens: 24_576,
      disableReasoningRequestMode: "omit"
    },
    {
      ...DEFAULT_PROFILE,
      idPattern: /nemotron[-_/ ]*3(?:\.5)?\b/i,
      label: "Nemotron 3.5",
      toolLoopMaxTokens: 16_384,
      finalMaxTokens: 32_768,
      disableReasoningRequestMode: "omit"
    },
    {
      ...DEFAULT_PROFILE,
      idPattern: /granite[-_/ ]*4/i,
      label: "Granite 4"
    }
  ];
}
