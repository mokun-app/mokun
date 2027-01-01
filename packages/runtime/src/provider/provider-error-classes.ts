/**
 * Which class a provider failure belongs to: quota spent, rate limited, model
 * unknown to the provider, or the model's own output refused.
 */

import { isChatgptUsageLimitError } from "./chatgpt-plan/chatgpt-plan-errors.js";
import { CircuitOpenError, ProviderStreamError } from "./openai-error-mapping.js";
import { errorMessage } from "./provider-error-copy.js";
import { extractProviderErrorFields, type ProviderErrorFields } from "./provider-error-fields.js";

export function inferHttpStatus(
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

export function isQuotaExhausted(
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

export function isRateLimited(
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

/**
 * Protocol classes with which a server blames the request or the account, not
 * itself: the same request fails again however often it is sent. Read from the
 * declared `code` / `type` only.
 */
const REQUEST_FAULT_CLASS_RE =
  /invalid|unsupported|not_(?:found|supported)|too_(?:large|long)|context_length|content_(?:filter|policy)|authentication|permission|unauthorized|forbidden|billing|quota|credit/i;

/**
 * True when an error inside an accepted stream says the request itself cannot
 * succeed. Any other one broke off an answer that was already being written
 * (an upstream that went away, an internal error, overload), whatever the
 * gateway in front of it calls that. A body that is only the error answers the
 * request and is judged by the status it names.
 */
export function isRequestFaultInStream(error: ProviderStreamError): boolean {
  if (error.wholeBody && error.status === undefined) return true;
  const declared = `${error.providerCode ?? ""} ${error.providerType ?? ""}`;
  return REQUEST_FAULT_CLASS_RE.test(declared) || isQuotaExhaustedError(error);
}
