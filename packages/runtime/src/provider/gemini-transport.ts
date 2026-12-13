/**
 * Gemini transport errors. HTTP errors become the shared provider HTTP error
 * (status, body, headers) so the one retry loop in `hosted-transport-policy.ts`
 * classifies them; Gemini puts its retry hint in the body
 * (`google.rpc.RetryInfo.retryDelay`, e.g. `"17s"`) rather than a header, so
 * it is lifted into `retry-after-ms`. An `error` object inside the SSE stream
 * ends the turn as a provider error — transient codes as transport-class.
 */

import { makeProviderHttpError, ProviderNetworkError } from "./openai-error-mapping.js";
import { PROVIDER_TRANSIENT_STATUS_CODES } from "./hosted-transport-policy.js";
import type { ProviderHttpError } from "./openai-provider-types.js";
import { asRecord } from "../utils/unknown-record.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

type HeaderSource = { forEach?: (callback: (value: string, key: string) => void) => void };

/** `RetryInfo.retryDelay` (protobuf Duration JSON, `"<seconds>s"`) in ms. */
function parseGeminiRetryDelayMs(bodyText: string): number | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(bodyText);
  } catch (error) {
    noteSuppressedError("gemini-transport.parseGeminiRetryDelayMs", error, "probe");
    return undefined;
  }
  const details = asRecord(asRecord(parsed)?.error)?.details;
  if (!Array.isArray(details)) return undefined;
  for (const detail of details) {
    const delay = asRecord(detail)?.retryDelay;
    const match = typeof delay === "string" ? /^(\d+(?:\.\d+)?)s$/.exec(delay.trim()) : null;
    if (match) return Math.ceil(Number(match[1]) * 1000);
  }
  return undefined;
}

export function geminiHttpError(
  status: number,
  bodyText: string,
  requestBody: string | undefined,
  headers?: HeaderSource
): ProviderHttpError {
  const error = makeProviderHttpError(status, bodyText, requestBody, headers);
  error.message = `Gemini ${error.message}`;
  const retryMs = parseGeminiRetryDelayMs(bodyText);
  if (retryMs !== undefined && !error.providerHeaders?.["retry-after"]) {
    error.providerHeaders = { ...(error.providerHeaders ?? {}), "retry-after-ms": String(retryMs) };
  }
  return error;
}

/** An in-stream `{ error: { code, status, message } }` chunk. */
export function geminiStreamError(raw: unknown): Error {
  const detail = asRecord(raw);
  const code = typeof detail?.code === "number" ? detail.code : undefined;
  const status = typeof detail?.status === "string" ? detail.status : "ERROR";
  const message = typeof detail?.message === "string" ? detail.message : "";
  const text = `Gemini stream terminated by provider error (${status}${code ? ` ${code}` : ""})${message ? `: ${message}` : ""}`;
  const transient =
    (code !== undefined && PROVIDER_TRANSIENT_STATUS_CODES.has(code)) ||
    status === "UNAVAILABLE" ||
    status === "RESOURCE_EXHAUSTED" ||
    status === "INTERNAL" ||
    status === "DEADLINE_EXCEEDED";
  const error = transient ? new ProviderNetworkError(text) : new Error(text);
  return code !== undefined ? Object.assign(error, { status: code }) : error;
}
