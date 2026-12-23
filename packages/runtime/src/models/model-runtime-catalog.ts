import type { ModelRuntimeProfile } from "./model-runtime-profile.js";
import { gptGemmaMistralProfiles } from "./model-catalog-gpt-gemma-mistral.js";
import { qwenProfiles } from "./model-catalog-qwen.js";
import { deepseekGlmProfiles } from "./model-catalog-deepseek-glm.js";
import { minimaxKimiProfiles } from "./model-catalog-minimax-kimi.js";
import { otherVendorProfiles } from "./model-catalog-other-vendors.js";
import { INKLING2_SAMPLING } from "./sampling-policy.js";

type DefaultProfile = Omit<ModelRuntimeProfile, "idPattern" | "label">;

/**
 * How Mokun treats an open-weight family: edit and tool-call behaviour,
 * completion budgets, per-turn sampling a card splits. No row states a fact
 * about a model (window, images, thinking); those come from
 * `models-dev-model-list.ts`, and a row that did would only go stale.
 */
export function buildModelRuntimeProfiles(DEFAULT_PROFILE: DefaultProfile): ModelRuntimeProfile[] {
  return [
    ...gptGemmaMistralProfiles(DEFAULT_PROFILE),
    ...qwenProfiles(DEFAULT_PROFILE),
    ...deepseekGlmProfiles(DEFAULT_PROFILE),
    ...minimaxKimiProfiles(DEFAULT_PROFILE),
    ...otherVendorProfiles(DEFAULT_PROFILE),
    {
      ...DEFAULT_PROFILE,
      idPattern: /inkling[-_/ ]*2/i,
      label: "Inkling 2",
      sampling: INKLING2_SAMPLING
    }
  ];
}
