/**
 * Provider error formatting utilities.
 *
 * Converts runtime provider errors into actionable, user-facing diagnostics.
 * User-facing copy never includes raw JSON bodies — those stay on
 * `technicalDetail` for logs. Resume/compaction still match class keywords
 * in the human sentence (HTTP 400, inappropriate content, history truncated).
 */

import { isAzureDeploymentNotFound } from "./azure-openai-config.js";
import { authFailureDetail } from "./host-key-handoff.js";
import {
  isRefusedByLocalServer,
  ProviderNetworkError,
  type ProviderNetworkKind,
  ProviderRequestLayoutError
} from "./openai-error-mapping.js";
import { phrase, renderBasePhrase, textPhrase } from "../display-catalog/render-phrase.js";
import { STEP_PROSE_EN } from "../display-catalog/step-prose-en.js";
import type { DisplayPhrase } from "../contracts/presentation-types.js";
import {
  asUserSentence,
  classifiedErrorCopy,
  errorCopy,
  errorMessage,
  userSentencePhrase,
  type NormalizedProviderError,
  type ProviderFailureKind
} from "./provider-error-copy.js";
import { extractProviderErrorFields, looksLikeJsonBlob } from "./provider-error-fields.js";
import {
  inferHttpStatus,
  isModelNotFoundError,
  isModelOutputRejection,
  isQuotaExhausted,
  isRateLimited
} from "./provider-error-classes.js";
import { truncate } from "../utils/text-utils.js";

/** Fixed, safe copy for {@link ProviderFailureKind} `model_not_found`. */
export const MODEL_NOT_FOUND_TITLE = STEP_PROSE_EN["error.title.model_not_found"];

/** User-facing notice when a known-absent model is rejected before a submit is accepted. */
export function formatModelNotFoundNotice(args: { model: string; providerName: string }): string {
  return renderBasePhrase(modelNotFoundNoticePhrase(args));
}

/** `formatModelNotFoundNotice` as a display-catalog phrase. */
export function modelNotFoundNoticePhrase(args: {
  model: string;
  providerName: string;
}): DisplayPhrase {
  return phrase("error.notice", {
    title: phrase("error.title.model_not_found"),
    detail: phrase("error.detail.model_not_in_list", {
      model: args.model,
      provider: args.providerName
    })
  });
}

/** Names the endpoint when the connect failure knows it, and says a refused local one is not running. */
function unreachableDetail(error: unknown): DisplayPhrase {
  const connect = error instanceof ProviderNetworkError ? error.connect : undefined;
  if (!connect) return phrase("error.detail.unreachable");
  return isRefusedByLocalServer(error)
    ? phrase("error.detail.unreachable_local", { host: connect.host })
    : phrase("error.detail.unreachable_host", { host: connect.host });
}

function humanizeHttpRejection(
  status: number | undefined,
  message: string,
  body: string
): NormalizedProviderError | undefined {
  const fields = extractProviderErrorFields(`${body}\n${message}`);
  const haystack = `${message}\n${body}\n${fields.message ?? ""}\n${fields.code ?? ""}\n${fields.type ?? ""}`;

  if (isQuotaExhausted(status, fields, haystack)) {
    return errorCopy(
      "quota_exhausted",
      "error.title.out_of_credits",
      phrase("error.detail.out_of_credits"),
      message
    );
  }
  if (isRateLimited(status, fields, haystack)) {
    return errorCopy(
      "rate_limited",
      "error.title.rate_limited",
      phrase("error.detail.rate_limited"),
      message
    );
  }
  // Auth owns 401/403 unless the body was a quota/rate-limit class above.
  if (status === undefined || status === 401 || status === 403) return undefined;

  if (status >= 500) {
    return errorCopy(
      "provider_rejected",
      "error.title.provider_unavailable",
      phrase("error.detail.server_error"),
      message
    );
  }

  const extracted = asUserSentence(
    fields.message && !looksLikeJsonBlob(fields.message) ? fields.message : undefined,
    ""
  );
  const bodyPlain = !extracted && body && !looksLikeJsonBlob(body) ? asUserSentence(body, "") : "";
  const human = extracted || bodyPlain;

  const reason = human ? textPhrase(human) : phrase("error.detail.rejected_before_start");
  if (status === 400 || status === 413) {
    return errorCopy(
      "provider_rejected",
      "error.title.provider_rejected",
      phrase("error.detail.http_rejected", { status, reason }),
      message
    );
  }

  return errorCopy("provider_rejected", "error.title.provider_rejected", reason, message);
}

/** The refusal shown while no provider is chosen — before a send, or when a run still reaches the gateway. */
export function providerUnselectedNoticePhrase(): DisplayPhrase {
  return phrase("error.notice", {
    title: phrase("error.title.provider_unselected"),
    detail: phrase("error.detail.provider_unselected")
  });
}

/** What the message-matching steps read about one error. */
interface ErrorFacts {
  error: unknown;
  message: string;
  /** The provider's response body preview, when one was captured. */
  body: string;
  lower: string;
  /** Message and body, lowercased. */
  combined: string;
  status: number | undefined;
}

function errorFacts(error: unknown): ErrorFacts {
  const message = errorMessage(error);
  const diagnostics = (
    error as {
      status?: number;
      providerDiagnostics?: {
        status?: number;
        responseBodyPreview?: string;
      };
    } | null
  )?.providerDiagnostics;
  const body = diagnostics?.responseBodyPreview ?? "";
  return {
    error,
    message,
    body,
    lower: message.toLowerCase(),
    combined: `${message}\n${body}`.toLowerCase(),
    status: inferHttpStatus(error, diagnostics?.status, message)
  };
}

/** A structured class beats every phrase and status rule: an HTTP-500 variant must not read as "Provider unavailable". */
function modelOutputRejectionCopy(error: unknown): NormalizedProviderError | undefined {
  if (!isModelOutputRejection(error)) return undefined;
  const message = errorMessage(error);
  return errorCopy(
    "model_output_rejected",
    "error.title.model_output_rejected",
    phrase("error.detail.model_output_rejected", {
      reason: userSentencePhrase(
        extractProviderErrorFields(message).message ?? message,
        "error.detail.no_detail"
      )
    }),
    message
  );
}

const NETWORK_KIND_FAILURE = {
  stalled: "stream_stalled",
  connection_lost: "provider_crashed",
  timeout: "timeout"
} as const satisfies Record<ProviderNetworkKind, ProviderFailureKind>;

/** The failure class the throw site declared for a wire error of our own. */
function networkKindCopy(error: unknown): NormalizedProviderError | undefined {
  if (!(error instanceof ProviderNetworkError) || !error.kind) return undefined;
  const kind = NETWORK_KIND_FAILURE[error.kind];
  return errorCopy(kind, `error.title.${kind}`, phrase(`error.detail.${kind}`), error.message);
}

/** A stream that was cut, stalled, malformed or lost its server. */
function streamFailureCopy({ combined, message }: ErrorFacts): NormalizedProviderError | undefined {
  if (combined.includes("cancelled") || combined.includes("canceled")) {
    return errorCopy(
      "client_cancelled",
      "error.title.cancelled",
      phrase("error.detail.cancelled"),
      message
    );
  }
  if (combined.includes("malformed sse") || combined.includes("malformed event stream")) {
    return errorCopy(
      "malformed_sse",
      "error.title.malformed_sse",
      phrase("error.detail.malformed_sse"),
      message
    );
  }
  if (combined.includes("model crashed")) {
    return errorCopy(
      "provider_crashed",
      "error.title.provider_crashed",
      phrase("error.detail.provider_crashed"),
      message
    );
  }
  return undefined;
}

/** The model or deployment the request named is not served. */
function modelAvailabilityCopy(facts: ErrorFacts): NormalizedProviderError | undefined {
  const { combined, message, body } = facts;
  if (combined.includes("model is unloaded") || combined.includes("model unloaded")) {
    return errorCopy(
      "model_unloaded",
      "error.title.model_unloaded",
      phrase("error.detail.model_unloaded"),
      body || message
    );
  }
  if (isAzureDeploymentNotFound(`${message}\n${body}`)) {
    return errorCopy(
      "deployment_not_found",
      "error.title.deployment_not_found",
      phrase("error.detail.deployment_not_found"),
      body || message
    );
  }
  if (isModelNotFoundError(facts.error)) {
    return errorCopy(
      "model_not_found",
      "error.title.model_not_found",
      phrase("error.detail.model_not_found"),
      body || message
    );
  }
  return undefined;
}

/** A timeout, a refused credential or an unreachable host. */
function connectionFailureCopy({
  error,
  message,
  lower,
  status
}: ErrorFacts): NormalizedProviderError | undefined {
  if (lower.includes("timed out") || lower.includes("timeout")) {
    return errorCopy("timeout", "error.title.timeout", phrase("error.detail.timeout"), message);
  }
  if (
    lower.includes("unauthorized") ||
    lower.includes("forbidden") ||
    lower.includes("api key") ||
    status === 401 ||
    status === 403
  ) {
    return errorCopy(
      "auth_missing",
      "error.title.auth_failed",
      phrase(authFailureDetail()),
      message
    );
  }
  if (
    error instanceof ProviderNetworkError ||
    lower.includes("connection") ||
    lower.includes("econn")
  ) {
    return errorCopy(
      "provider_unreachable",
      "error.title.unreachable",
      unreachableDetail(error),
      message
    );
  }
  return undefined;
}

/** The provider's own sentence when it sent one, else the catalog's generic failure. */
function unknownFailureCopy(message: string): NormalizedProviderError {
  const fallbackHuman = asUserSentence(
    extractProviderErrorFields(message).message,
    message && !looksLikeJsonBlob(message) ? message : ""
  );
  return errorCopy(
    "unknown",
    "error.title.request_failed",
    fallbackHuman ? textPhrase(fallbackHuman) : phrase("error.detail.request_failed"),
    message || undefined
  );
}

export function normalizeProviderError(error: unknown): NormalizedProviderError {
  const byClass =
    classifiedErrorCopy(error) ?? modelOutputRejectionCopy(error) ?? networkKindCopy(error);
  if (byClass) return byClass;
  const facts = errorFacts(error);
  return (
    streamFailureCopy(facts) ??
    modelAvailabilityCopy(facts) ??
    humanizeHttpRejection(facts.status, facts.message, facts.body) ??
    connectionFailureCopy(facts) ??
    unknownFailureCopy(facts.message)
  );
}

/**
 * The provider failure notice as a display-catalog phrase ("title: detail"),
 * or undefined where `formatProviderError` is not that phrase (a request
 * layout error, a notice cut to its length cap).
 */
export function providerErrorNoticePhrase(error: unknown): DisplayPhrase | undefined {
  if (error instanceof ProviderRequestLayoutError) return undefined;
  const normalized = normalizeProviderError(error);
  const notice = phrase("error.notice", {
    title: normalized.titlePhrase,
    detail: normalized.detailPhrase
  });
  return renderBasePhrase(notice) === formatProviderError(error) ? notice : undefined;
}

export function formatProviderError(error: unknown): string {
  if (error instanceof ProviderRequestLayoutError) {
    const diagnostic = error.diagnostics[0];
    return `${error.message}${diagnostic?.remedy ? ` Remedy: ${diagnostic.remedy}.` : ""}`;
  }
  const normalized = normalizeProviderError(error);
  const formatted = `${normalized.title}: ${normalized.detail}`;
  return truncate(formatted, 300, "... [truncated]");
}

/**
 * What a tool row says when the provider failed under it: the failure's title
 * from the display catalog, so the row reads in the caller's language and says
 * what the failure notice says. Mokun's own wire errors are classified by the
 * kind their throw site set, never by their message.
 */
export function providerFailureRowPhrase(error: unknown): DisplayPhrase {
  return normalizeProviderError(error).titlePhrase;
}
