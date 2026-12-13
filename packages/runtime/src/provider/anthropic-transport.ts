/**
 * Anthropic transport errors: HTTP errors keep their headers (Retry-After) and
 * SSE `error` events become provider errors. Retry is the shared gateway loop
 * in `hosted-transport-policy.ts`.
 */

import { ProviderNetworkError, makeProviderHttpError } from "./openai-error-mapping.js";
import type { ProviderHttpError } from "./openai-provider-types.js";
import { asRecord } from "../utils/unknown-record.js";

/**
 * Anthropic HTTP failure as the shared provider HTTP error (status, body,
 * request diagnostics, headers incl. Retry-After), voiced "<label> failed <status>".
 */
export function anthropicHttpError(
  label: string,
  status: number,
  bodyText: string,
  requestBody: string | undefined,
  headers?: { forEach?: (callback: (value: string, key: string) => void) => void }
): ProviderHttpError {
  const error = makeProviderHttpError(status, bodyText, requestBody, headers);
  error.message = `${label} failed ${status}: ${bodyText.slice(0, 512)}`;
  return error;
}

/**
 * An SSE `error` event (e.g. `overloaded_error`) ends the turn as a provider
 * error — never as a silently complete message. Overload / API errors are
 * transport-class so the turn-level recovery may retry them.
 */
export function anthropicStreamEventError(ev: Record<string, unknown>): Error {
  const detail = asRecord(ev.error);
  const type = typeof detail?.type === "string" ? detail.type : "error";
  const message = typeof detail?.message === "string" ? detail.message : "";
  const text = `Anthropic stream terminated by provider error (${type})${message ? `: ${message}` : ""}`;
  if (type === "overloaded_error" || type === "api_error" || type === "rate_limit_error") {
    return new ProviderNetworkError(text);
  }
  return new Error(text);
}
