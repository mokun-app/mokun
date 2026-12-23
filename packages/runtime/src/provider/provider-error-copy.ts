/**
 * What a provider failure looks like to the user: its kinds, how a title and
 * detail are taken from the display catalog, and the copy of failures whose
 * error class alone names them. `provider-errors.ts` classifies the rest.
 */

import {
  phrase,
  renderBasePhrase,
  textPhrase
} from "../agent/presentation/display-catalog/render-phrase.js";
import type { StepProseKey } from "../agent/presentation/display-catalog/step-prose-en.js";
import type { DisplayPhrase } from "../agent/presentation/types.js";
import { EngineFailureError, type EngineFailureCode } from "../local-engine/engine-types.js";
import { endsSentence } from "../utils/text-segmentation.js";
import { truncateWithin } from "../utils/text-utils.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";
import { chatgptFailureCopy } from "./chatgpt-plan/chatgpt-plan-errors.js";
import {
  CircuitOpenError,
  ContextWindowTooSmallError,
  ProviderRequestLayoutError,
  RequestPreparationError
} from "./openai-error-mapping.js";
import { looksLikeJsonBlob } from "./provider-error-fields.js";
import { ProviderNotSelectedError } from "./unselected-provider-gateway.js";

export type ProviderFailureKind =
  | "model_unloaded"
  | "model_not_found"
  | "local_model_failed"
  | "deployment_not_found"
  | "provider_unreachable"
  | "provider_unselected"
  | "stream_stalled"
  | "provider_crashed"
  | "malformed_sse"
  | "model_output_rejected"
  | "client_cancelled"
  | "provider_rejected"
  | "quota_exhausted"
  | "rate_limited"
  | "timeout"
  | "auth_missing"
  | "circuit_open"
  | "invalid_layout"
  | "request_preparation"
  | "context_window_too_small"
  | "unknown";

export interface NormalizedProviderError {
  kind: ProviderFailureKind;
  title: string;
  detail: string;
  /** Display-catalog phrases behind `title` / `detail` (provider text inside them is data). */
  titlePhrase: DisplayPhrase;
  detailPhrase: DisplayPhrase;
  technicalDetail?: string;
}

/** A normalized error whose title and detail render from the display catalog. */
export function errorCopy(
  kind: ProviderFailureKind,
  titleKey: StepProseKey,
  detailPhrase: DisplayPhrase,
  technicalDetail?: string
): NormalizedProviderError {
  const titlePhrase = phrase(titleKey);
  return {
    kind,
    title: renderBasePhrase(titlePhrase),
    detail: renderBasePhrase(detailPhrase),
    titlePhrase,
    detailPhrase,
    ...(technicalDetail !== undefined ? { technicalDetail } : {})
  };
}

/** Provider text as a sentence, or the catalog fallback when it has none. */
export function userSentencePhrase(
  text: string | undefined,
  fallback: StepProseKey
): DisplayPhrase {
  const sentence = asUserSentence(text, "");
  return sentence ? textPhrase(sentence) : phrase(fallback);
}

export function errorMessage(error: unknown): string {
  return unknownErrorMessage(error, "");
}

/** Provider text that is safe to show — never a JSON blob. */
export function asUserSentence(text: string | undefined, fallback: string): string {
  const cleaned = (text ?? "")
    .replace(/\[ERROR\]:\s*/gi, "")
    .replace(/^[A-Za-z][A-Za-z0-9]+Failed:\s*/, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned || looksLikeJsonBlob(cleaned)) return fallback;
  const withStop = endsSentence(cleaned) ? cleaned : `${cleaned}.`;
  return truncateWithin(withStop, 180);
}

/** Why Mokun's own engine could not open the model, as the user can act on it. */
const LOCAL_MODEL_FAILURE_DETAIL = {
  "out-of-memory": "error.detail.local_model_out_of_memory",
  "unsupported-model": "error.detail.local_model_unsupported",
  "damaged-file": "error.detail.local_model_damaged",
  "missing-file": "error.detail.local_model_missing",
  "engine-missing": "error.detail.local_model_not_started",
  "refused-options": "error.detail.local_model_refused_options",
  stopped: "error.detail.local_model_not_started",
  unknown: "error.detail.local_model_not_started"
} as const satisfies Record<EngineFailureCode, StepProseKey>;

/** Errors whose class alone names the failure — no message matching. */
export function classifiedErrorCopy(error: unknown): NormalizedProviderError | undefined {
  const chatgpt = chatgptFailureCopy(error);
  if (chatgpt) {
    return errorCopy(chatgpt.kind, chatgpt.title, phrase(chatgpt.detail), errorMessage(error));
  }
  if (error instanceof ProviderNotSelectedError) {
    return errorCopy(
      "provider_unselected",
      "error.title.provider_unselected",
      phrase("error.detail.provider_unselected"),
      error.message
    );
  }
  if (error instanceof EngineFailureError) {
    return errorCopy(
      "local_model_failed",
      "error.title.local_model_failed",
      phrase(LOCAL_MODEL_FAILURE_DETAIL[error.failure.code]),
      error.failure.detail || error.message
    );
  }
  if (error instanceof CircuitOpenError) {
    return errorCopy(
      "circuit_open",
      "error.title.circuit_open",
      phrase("error.detail.circuit_open")
    );
  }
  if (error instanceof ContextWindowTooSmallError) {
    return errorCopy(
      "context_window_too_small",
      "error.title.context_window_too_small",
      phrase("error.detail.context_window_too_small", {
        window: error.windowTokens,
        needed: error.neededTokens
      }),
      error.message
    );
  }
  if (error instanceof RequestPreparationError) {
    return errorCopy(
      "request_preparation",
      "error.title.request_preparation",
      phrase("error.detail.request_preparation", {
        reason: userSentencePhrase(error.message, "error.detail.no_detail")
      }),
      error.message
    );
  }
  if (error instanceof ProviderRequestLayoutError) {
    return errorCopy(
      "invalid_layout",
      "error.title.invalid_layout",
      phrase("error.detail.invalid_layout"),
      error.message
    );
  }
  return undefined;
}
