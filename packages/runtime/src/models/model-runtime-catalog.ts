import type { ModelRuntimeProfile } from "./model-runtime-profile.js";
import { recommendedPromptTokensForWindow } from "./model-profile-evidence.js";
import { gptGemmaMistralProfiles } from "./model-catalog-gpt-gemma-mistral.js";
import { qwenProfiles } from "./model-catalog-qwen.js";
import { deepseekGlmProfiles } from "./model-catalog-deepseek-glm.js";
import { minimaxKimiProfiles } from "./model-catalog-minimax-kimi.js";
import { otherVendorProfiles } from "./model-catalog-other-vendors.js";
import { INKLING2_SAMPLING } from "./sampling-policy.js";

type DefaultProfile = Omit<ModelRuntimeProfile, "idPattern" | "label">;

/**
 * Curated open-weight / self-host family catalog: what no endpoint declares
 * (vendor sampling cards, edit and tool-call behaviour, completion budgets),
 * plus the architecture window as the fallback for an endpoint that reports
 * none. A served model's own declarations overlay these rows
 * (`applyServedEvidence`); the recommended prompt follows from the window.
 */
export function buildModelRuntimeProfiles(DEFAULT_PROFILE: DefaultProfile): ModelRuntimeProfile[] {
  const rows: ModelRuntimeProfile[] = [
    ...gptGemmaMistralProfiles(DEFAULT_PROFILE),
    ...qwenProfiles(DEFAULT_PROFILE),
    ...deepseekGlmProfiles(DEFAULT_PROFILE),
    ...minimaxKimiProfiles(DEFAULT_PROFILE),
    ...otherVendorProfiles(DEFAULT_PROFILE),
    ...inklingProfiles(DEFAULT_PROFILE)
  ];
  return rows.map((row) => ({
    ...row,
    recommendedMaxPromptTokens: recommendedPromptTokensForWindow(row.maxContextTokens)
  }));
}

/** Inkling 2 publishes sampling; earlier Inkling does not, so the server default stays in control there. */
function inklingProfiles(base: DefaultProfile): ModelRuntimeProfile[] {
  const inkling = { ...base, reasoningMode: "thinking" as const };
  return [
    { ...inkling, idPattern: /inkling[-_/ ]*2/i, label: "Inkling 2", sampling: INKLING2_SAMPLING },
    { ...inkling, idPattern: /inkling/i, label: "Inkling" }
  ];
}
