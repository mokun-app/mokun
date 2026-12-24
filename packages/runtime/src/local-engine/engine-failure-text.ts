/** Why Mokun's own engine could not open a model, or takes long to, as the user can act on it. */

import { phrase } from "../agent/presentation/display-catalog/render-phrase.js";
import type { StepProseKey } from "../agent/presentation/display-catalog/step-prose-en.js";
import type { DisplayPhrase } from "../contracts/presentation-types.js";
import type { EngineFailureCode } from "./engine-types.js";

const NOT_STARTED = "error.detail.local_model_not_started";

const DETAIL = {
  "out-of-memory": "error.detail.local_model_out_of_memory",
  "unsupported-model": "error.detail.local_model_unsupported",
  "damaged-file": "error.detail.local_model_damaged",
  "missing-file": "error.detail.local_model_missing",
  "engine-missing": NOT_STARTED,
  "refused-options": "error.detail.local_model_refused_options",
  stopped: NOT_STARTED,
  unknown: NOT_STARTED
} as const satisfies Record<EngineFailureCode, StepProseKey>;

export const engineFailurePhrase = (code: EngineFailureCode): DisplayPhrase => phrase(DETAIL[code]);

/** The reason, where one is known; a page that names the failure itself needs no more. */
export const knownFailurePhrase = (
  code: EngineFailureCode | undefined
): DisplayPhrase | undefined =>
  code && DETAIL[code] !== NOT_STARTED ? engineFailurePhrase(code) : undefined;

export const LITTLE_MEMORY_PHRASE: DisplayPhrase = phrase("progress.loading_model_little_memory");
