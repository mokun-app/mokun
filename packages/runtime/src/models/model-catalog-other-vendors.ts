import type { ModelRuntimeProfile } from "./model-runtime-profile.js";
import { CAPABLE_CATALOG_SOAK_JUSTIFICATION } from "./model-catalog-soak.js";
import {
  GRANITE_SAMPLING,
  HERMES_SAMPLING,
  HY_SAMPLING,
  LING3_SAMPLING,
  LLAMA4_SAMPLING,
  MIMO_SAMPLING,
  MUSE_GLIMMER_SAMPLING,
  NEMOTRON_SAMPLING,
  SEED_OSS_SAMPLING
} from "./sampling-policy.js";

type DefaultProfile = Omit<ModelRuntimeProfile, "idPattern" | "label">;

/** Catalog rows: Llama 4, Muse, Ling, Nemotron, MiMo, Hy, Granite, Hermes, Seed-OSS and Step rows (data, in match order). */
export function otherVendorProfiles(DEFAULT_PROFILE: DefaultProfile): ModelRuntimeProfile[] {
  return [
    {
      ...DEFAULT_PROFILE,
      idPattern: /llama[-_/ ]*4|llama4/i,
      label: "Llama 4",
      soakJustification: CAPABLE_CATALOG_SOAK_JUSTIFICATION,
      sampling: LLAMA4_SAMPLING,
      maxContextTokens: 1_048_576,
      toolLoopMaxTokens: 16_384,
      finalMaxTokens: 32_768,
      supportsVision: true,
      reasoningMode: "non-thinking",
      disableReasoningRequestMode: "omit"
    },
    {
      ...DEFAULT_PROFILE,
      idPattern: /muse[-_/ ]*glimmer/i,
      label: "Muse Glimmer",
      soakJustification: CAPABLE_CATALOG_SOAK_JUSTIFICATION,
      sampling: MUSE_GLIMMER_SAMPLING,
      maxContextTokens: 262_144,
      toolLoopMaxTokens: 16_384,
      finalMaxTokens: 32_768,
      reasoningMode: "thinking",
      disableReasoningRequestMode: "omit"
    },
    {
      ...DEFAULT_PROFILE,
      idPattern: /ling[-_/ ]*3(?:\.0)?\b/i,
      label: "Ling-3.0",
      soakJustification: CAPABLE_CATALOG_SOAK_JUSTIFICATION,
      sampling: LING3_SAMPLING,
      maxContextTokens: 131_072,
      toolLoopMaxTokens: 12_288,
      finalMaxTokens: 24_576,
      reasoningMode: "thinking",
      disableReasoningRequestMode: "omit"
    },
    {
      ...DEFAULT_PROFILE,
      idPattern: /nemotron[-_/ ]*3(?:\.5)?\b/i,
      label: "Nemotron 3.5",
      soakJustification: CAPABLE_CATALOG_SOAK_JUSTIFICATION,
      sampling: NEMOTRON_SAMPLING,
      maxContextTokens: 262_144,
      toolLoopMaxTokens: 16_384,
      finalMaxTokens: 32_768,
      reasoningMode: "thinking",
      disableReasoningRequestMode: "omit"
    },
    // Top open-weight families from their official cards and
    // templates. Context sizes stay at the conservative default
    // until live discovery reports the served window. Step 3.7 publishes no
    // sampling, so the server default stays in control.
    {
      ...DEFAULT_PROFILE,
      idPattern: /\bmimo[-_/ ]*v?\d/i,
      label: "MiMo V2",
      sampling: MIMO_SAMPLING,
      reasoningMode: "thinking"
    },
    {
      ...DEFAULT_PROFILE,
      idPattern: /\bhy[-_/ ]*[34]\b|hunyuan/i,
      label: "Hy3/Hy4",
      sampling: HY_SAMPLING,
      reasoningMode: "thinking"
    },
    {
      ...DEFAULT_PROFILE,
      idPattern: /granite[-_/ ]*4/i,
      label: "Granite 4",
      sampling: GRANITE_SAMPLING,
      reasoningMode: "thinking"
    },
    {
      ...DEFAULT_PROFILE,
      idPattern: /hermes[-_/ ]*4/i,
      label: "Hermes 4",
      sampling: HERMES_SAMPLING
    },
    {
      ...DEFAULT_PROFILE,
      idPattern: /seed[-_/ ]*oss/i,
      label: "Seed-OSS",
      sampling: SEED_OSS_SAMPLING
    },
    {
      ...DEFAULT_PROFILE,
      idPattern: /\bstep[-_/ ]*3/i,
      label: "Step 3",
      reasoningMode: "thinking"
    }
  ];
}
