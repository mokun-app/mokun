/**
 * Provider error formatting utilities.
 *
 * Converts runtime provider errors into actionable, user-facing diagnostics.
 * User-facing copy never includes raw JSON bodies — those stay on
 * `technicalDetail` for logs. Resume/compaction still match class keywords
 * in the human sentence (HTTP 400, inappropriate content, history truncated).
 */

import { endsSentence } from "../utils/text-segmentation.js";
import { isAzureDeploymentNotFound } from "./azure-openai-config.js";
import {
  chatgptFailureCopy,
  isChatgptUsageLimitError
} from "./chatgpt-plan/chatgpt-plan-errors.js";
import { ProviderNotSelectedError } from "./unselected-provider-gateway.js";
import { authFailureDetail } from "./host-key-handoff.js";
import {
  CircuitOpenError,
  ContextWindowTooSmallError,
  isRefusedByLocalServer,
  ProviderNetworkError,
  type ProviderNetworkKind,
  ProviderRequestLayoutError,
  ProviderStreamError,
  RequestPreparationError
} from "./openai-error-mapping.js";
import {
  phrase,
  renderBasePhrase,
  textPhrase
} from "../agent/presentation/display-catalog/render-phrase.js";
import {
  STEP_PROSE_EN,
  type StepProseKey
} from "../agent/presentation/display-catalog/step-prose-en.js";
import type { DisplayPhrase } from "../agent/presentation/types.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";
import {
  extractProviderErrorFields,
  looksLikeJsonBlob,
  type ProviderErrorFields
} from "./provider-error-fields.js";
import { truncate, truncateWithin } from "../utils/text-utils.js";

export type ProviderFailureKind =
  | "model_unloaded"
  | "model_not_found"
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
function errorCopy(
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
function userSentencePhrase(text: string | undefined, fallback: StepProseKey): DisplayPhrase {
  const sentence = asUserSentence(text, "");
  return sentence ? textPhrase(sentence) : phrase(fallback);
}

function errorMessage(error: unknown): string {
  return unknownErrorMessage(error, "");
}

function inferHttpStatus(
  error: unknown,
  diagnosticsStatus: number | undefined,
  message: string
): number | undefined {
  const fromError = (error as { status?: number } | null)?.status ?? diagnosticsStatus;
  if (typeof fromError === "number" && fromError > 0) return fromError;
  const match = /(?:failed with|HTTP)\s+(\d{3})\b/i.exec(message);
  if (!match?.[1]) return undefined;
  const status = Number.parseInt(match[1], 10);
  return Number.isFinite(status) ? status : undefined;
}

function isQuotaExhausted(
  status: number | undefined,
  fields: ProviderErrorFields,
  haystack: string
): boolean {
  if (status === 402) return true;
  const code = `${fields.code ?? ""} ${fields.type ?? ""}`.toLowerCase();
  if (
    code.includes("insufficient_quota") ||
    code.includes("insufficient_credit") ||
    code.includes("billing")
  ) {
    return true;
  }
  return /insufficient.{0,48}(quota|balance|credit)|quota.?exceeded|out of credits|credit.?balance|billing.?hard.?limit|payment.?required/i.test(
    haystack
  );
}

/**
 * True when the provider says the account's quota or credit is spent (402, an
 * `insufficient_quota` code, a billing message). Waiting cannot help, so a
 * 429 of this class is not a transient rate limit.
 */
export function isQuotaExhaustedError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if (isChatgptUsageLimitError(error)) return true;
  const http = error as {
    providerBody?: unknown;
    providerDiagnostics?: { status?: number; responseBodyPreview?: unknown };
  };
  const body =
    typeof http.providerBody === "string"
      ? http.providerBody
      : typeof http.providerDiagnostics?.responseBodyPreview === "string"
        ? http.providerDiagnostics.responseBodyPreview
        : "";
  const status = inferHttpStatus(error, http.providerDiagnostics?.status, error.message);
  const fields = extractProviderErrorFields(`${body}\n${error.message}`);
  const haystack = `${error.message}\n${body}\n${fields.message ?? ""}\n${fields.code ?? ""}\n${fields.type ?? ""}`;
  return isQuotaExhausted(status, fields, haystack);
}

function isRateLimited(
  status: number | undefined,
  fields: ProviderErrorFields,
  haystack: string
): boolean {
  if (status === 429) return true;
  const code = `${fields.code ?? ""} ${fields.type ?? ""}`.toLowerCase();
  if (code.includes("rate_limit")) return true;
  return /too many requests|rate.?limit(?:ed|ing)?/i.test(haystack);
}

// The provider names the requested model as absent: retired, renamed, never
// offered, or not visible to this key. Phrase classes, never one vendor string.
const MODEL_ABSENT_RE =
  /\bmodels?\b[^\n]{0,160}?(?:\bnot found\b|\bdoes(?: not|n't) exist\b|\bnot exist\b|\bno longer (?:available|supported)\b|\bhas been (?:deprecated|decommissioned|retired)\b)/i;
const MODEL_INVALID_ID_RE =
  /\bnot a valid model\b|\binvalid model(?: id)?\b|\bunknown model\b|\bno such model\b/i;

function isTransportOnlyFailure(error: unknown): boolean {
  if (error instanceof CircuitOpenError) return true;
  return error instanceof Error && error.name === "ProviderNetworkError";
}

/** Fixed, safe copy for {@link ProviderFailureKind} `model_not_found`. */
export const MODEL_NOT_FOUND_TITLE = STEP_PROSE_EN["error.title.model_not_found"];

/**
 * True when the provider rejected the request because the requested model id
 * does not exist for it. Never a transient failure: retrying the same id
 * cannot succeed, so no recovery path may replay it.
 */
export function isModelNotFoundError(error: unknown): boolean {
  // No HTTP response was read (unreachable host, dropped stream, open breaker): the provider
  // never named a model, whatever the transport message happens to mention.
  if (isTransportOnlyFailure(error)) return false;
  const message = errorMessage(error);
  const diagnostics = (
    error as { providerDiagnostics?: { status?: number; responseBodyPreview?: string } } | null
  )?.providerDiagnostics;
  const body = diagnostics?.responseBodyPreview ?? "";
  const status = inferHttpStatus(error, diagnostics?.status, message);
  // A server error or an overloaded model is transient even when its text names the model.
  if (status !== undefined && (status < 400 || status >= 500)) return false;
  const fields = extractProviderErrorFields(`${body}\n${message}`);
  if (`${fields.code ?? ""} ${fields.type ?? ""}`.toLowerCase().includes("model_not_found")) {
    return true;
  }
  const haystack = `${message}\n${body}`;
  if (/\bmodel_not_found\b/i.test(haystack)) return true;
  if (MODEL_ABSENT_RE.test(haystack) || MODEL_INVALID_ID_RE.test(haystack)) return true;
  // A 404 that names a model (e.g. `not_found_error` + "model: …") is the same class.
  return status === 404 && /\bmodels?\b/i.test(fields.message ?? haystack);
}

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

/**
 * Protocol error codes a server uses to say the MODEL's output, not the
 * request, was invalid: it parsed the generation (tool-call markup,
 * schema-checked arguments, structured output) and refused it. Matched on the
 * declared `code` / `type` only — never on a server's prose, and only codes
 * whose meaning is unambiguous: a code that can also name a request or server
 * fault must not route a run into model-output recovery.
 */
const MODEL_OUTPUT_REJECTION_CODES: ReadonlySet<string> = new Set(["invalid_model_output"]);

function isModelOutputRejectionCode(value: string | undefined): boolean {
  return value !== undefined && MODEL_OUTPUT_REJECTION_CODES.has(value.toLowerCase());
}

/** Names the endpoint when the connect failure knows it, and says a refused local one is not running. */
function unreachableDetail(error: unknown): DisplayPhrase {
  const connect = error instanceof ProviderNetworkError ? error.connect : undefined;
  if (!connect) return phrase("error.detail.unreachable");
  return isRefusedByLocalServer(error)
    ? phrase("error.detail.unreachable_local", { host: connect.host })
    : phrase("error.detail.unreachable_host", { host: connect.host });
}

/**
 * True when the provider refused the model's own generation (a repeated or
 * unknown tool parameter, malformed call markup, arguments that fail the tool
 * schema). A fresh sample can succeed, so this is a recoverable model-output
 * failure, never a provider fault: no blind transport replay, no circuit
 * breaker, and the loop re-asks the model in structured form.
 */
export function isModelOutputRejection(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if (error instanceof ProviderStreamError) {
    return (
      isModelOutputRejectionCode(error.providerCode) ||
      isModelOutputRejectionCode(error.providerType)
    );
  }
  const httpError = error as {
    providerBody?: unknown;
    providerDiagnostics?: { responseBodyPreview?: unknown };
  };
  const body =
    typeof httpError.providerBody === "string"
      ? httpError.providerBody
      : typeof httpError.providerDiagnostics?.responseBodyPreview === "string"
        ? httpError.providerDiagnostics.responseBodyPreview
        : "";
  if (!body) return false;
  const fields = extractProviderErrorFields(body);
  return isModelOutputRejectionCode(fields.code) || isModelOutputRejectionCode(fields.type);
}

/** Provider text that is safe to show — never a JSON blob. */
function asUserSentence(text: string | undefined, fallback: string): string {
  const cleaned = (text ?? "")
    .replace(/\[ERROR\]:\s*/gi, "")
    .replace(/^[A-Za-z][A-Za-z0-9]+Failed:\s*/, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned || looksLikeJsonBlob(cleaned)) return fallback;
  const withStop = endsSentence(cleaned) ? cleaned : `${cleaned}.`;
  return truncateWithin(withStop, 180);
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

/** Errors whose class alone names the failure — no message matching. */
function classifiedErrorCopy(error: unknown): NormalizedProviderError | undefined {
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
