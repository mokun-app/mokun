/**
 * Error classes and HTTP-error-to-diagnostics mapping for the OpenAI-
 * compatible provider gateway, which re-exports these classes.
 */

import {
  errorCauseChain,
  networkErrorCode,
  noteSuppressedError,
  unknownErrorMessage
} from "../utils/unknown-error.js";
import { isLoopbackProviderUrl } from "../models/provider-url-utils.js";
import { declaredHttpStatus, stringField } from "./provider-error-fields.js";
import type {
  ProviderHttpError,
  ProviderRequestDiagnostics,
  ProviderRequestLayoutDiagnostic
} from "./openai-provider-types.js";

export const PROVIDER_FAILURE_PREFIX = "Provider request failed with";

/** Where a connect failed: the endpoint's host, whether it is this machine, and the socket error code. */
export interface ProviderConnectFailure {
  host: string;
  loopback: boolean;
  code?: string;
}

/** What Mokun itself saw go wrong on the wire — set where the error is thrown, never read back from its message. */
export type ProviderNetworkKind = "stalled" | "connection_lost" | "timeout";

export class ProviderNetworkError extends Error {
  readonly cause?: unknown;
  readonly connect?: ProviderConnectFailure;
  readonly kind?: ProviderNetworkKind;
  constructor(
    message: string,
    cause?: unknown,
    connect?: ProviderConnectFailure,
    kind?: ProviderNetworkKind
  ) {
    super(message);
    this.name = "ProviderNetworkError";
    this.cause = cause;
    if (connect) this.connect = connect;
    if (kind) this.kind = kind;
  }
}

/**
 * This machine's own server answered the connect with a refusal: no process
 * listens on that port. The OS said so at once — nothing is loading (a server
 * that is still loading its model has its port open and answers 502/503), so
 * waiting out a backoff ladder changes nothing; the gateway's own retries
 * already covered a restart blip.
 */
export function isRefusedByLocalServer(error: unknown): boolean {
  const connect = error instanceof ProviderNetworkError ? error.connect : undefined;
  return connect?.loopback === true && connect.code === "ECONNREFUSED";
}

/**
 * An error envelope a provider sent inside an HTTP-200 stream. It carries the
 * same `{ error: { message, type, code, param } }` an HTTP error body does; its
 * `status` is the one the envelope declares, if any. The protocol fields are kept so classifiers can read the
 * class the server declared (`provider-errors.ts`) instead of matching its prose.
 */
export class ProviderStreamError extends Error {
  readonly providerCode: string | undefined;
  readonly providerType: string | undefined;
  readonly status: number | undefined;
  readonly wholeBody: boolean;

  constructor(message: string, envelope?: Record<string, unknown>, wholeBody = false) {
    super(message);
    this.name = "ProviderStreamError";
    this.wholeBody = wholeBody;
    this.providerCode = stringField(envelope?.code);
    this.providerType = stringField(envelope?.type);
    this.status = declaredHttpStatus(envelope);
  }
}

export class CircuitOpenError extends Error {
  /** Time until the breaker half-opens; a retry earlier than this hits it again. */
  readonly retryAfterMs: number | undefined;
  constructor(message: string, retryAfterMs?: number) {
    super(message);
    this.name = "CircuitOpenError";
    this.retryAfterMs = retryAfterMs;
  }
}

export class ProviderRequestLayoutError extends Error {
  readonly kind = "invalid_layout" as const;
  readonly diagnostics: readonly ProviderRequestLayoutDiagnostic[];

  constructor(diagnostics: readonly ProviderRequestLayoutDiagnostic[]) {
    const first = diagnostics[0];
    super(
      first
        ? `Provider request layout is invalid (${first.code})${first.detail ? `: ${first.detail}` : ""}`
        : "Provider request layout is invalid"
    );
    this.name = "ProviderRequestLayoutError";
    this.diagnostics = diagnostics;
  }
}

/**
 * A local exception raised while the next request was being prepared (history
 * projection, budgeting, tool surface) — nothing had been sent, so it is not a
 * provider failure. The phase boundary wraps it once; `cause` keeps the original.
 */
export class RequestPreparationError extends Error {
  readonly cause: unknown;
  constructor(cause: unknown) {
    super(unknownErrorMessage(cause, "request preparation failed"));
    this.name = "RequestPreparationError";
    this.cause = cause;
  }
}

/**
 * The fixed part of every request (system prompt, tool block, the new user
 * message) alone exceeds what the loaded model can take. No compaction frees
 * it and the provider is never asked: the user reloads the model with a larger
 * context or picks another one. Both numbers are tokens.
 */
export class ContextWindowTooSmallError extends Error {
  readonly windowTokens: number;
  readonly neededTokens: number;
  constructor(windowTokens: number, neededTokens: number) {
    super(
      `The model's context window (${windowTokens} tokens) is smaller than the ${neededTokens} tokens this request needs.`
    );
    this.name = "ContextWindowTooSmallError";
    this.windowTokens = windowTokens;
    this.neededTokens = neededTokens;
  }
}

/** Our own request failed to build or lay out: deterministic, and nothing reached the provider. */
export function isLocalRequestFailure(error: unknown): boolean {
  return (
    error instanceof RequestPreparationError ||
    error instanceof ProviderRequestLayoutError ||
    error instanceof ContextWindowTooSmallError
  );
}

const providerOrigin = new WeakSet<object>();

/** Runs a call that talks to the provider from inside local request preparation; what it throws stays a provider error. */
export async function fromProvider<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (error) {
    if (typeof error === "object" && error !== null) providerOrigin.add(error);
    throw error;
  }
}

/**
 * What a local step's throw becomes: a `RequestPreparationError`, except a
 * provider call's error (`fromProvider`), a cancellation (`cancelled()`, or an
 * abort-named error), a layout verdict (already its own local class) and an
 * already-wrapped error, which pass through unchanged.
 */
function preparationFailure(error: unknown, cancelled: () => boolean): unknown {
  const passesThrough =
    isLocalRequestFailure(error) ||
    cancelled() ||
    isAbortLike(error) ||
    (typeof error === "object" && error !== null && providerOrigin.has(error));
  return passesThrough ? error : new RequestPreparationError(error);
}

/** Runs asynchronous request preparation (the assemble phase). */
export async function inRequestPreparation<T>(
  step: () => Promise<T>,
  cancelled: () => boolean
): Promise<T> {
  try {
    return await step();
  } catch (error) {
    throw preparationFailure(error, cancelled);
  }
}

/**
 * Runs a synchronous local step of building the wire request (message and tool
 * conversion, serialization), before anything is sent. A gateway wraps exactly
 * these calls, never the network call that follows.
 */
export function preparingRequest<T>(build: () => T): T {
  try {
    return build();
  } catch (error) {
    throw preparationFailure(error, () => false);
  }
}

/** Build a rich provider HTTP error carrying diagnostics for `formatProviderError`. */
export function makeProviderHttpError(
  status: number,
  bodyText: string,
  requestBody?: unknown,
  headers?: { forEach?: (callback: (value: string, key: string) => void) => void }
): ProviderHttpError {
  const bodyPreview = bodyText.trim().slice(0, 512);
  const requestText = typeof requestBody === "string" ? requestBody : "";
  let parsedRequest: Record<string, unknown> | undefined;
  if (requestText) {
    try {
      parsedRequest = JSON.parse(requestText) as Record<string, unknown>;
    } catch {
      parsedRequest = undefined;
    }
  }

  const diagnostics: ProviderRequestDiagnostics = { status };
  if (requestText) {
    diagnostics.payloadBytes = new TextEncoder().encode(requestText).byteLength;
  }
  if (bodyPreview) {
    diagnostics.responseBodyPreview = bodyPreview;
  }

  if (parsedRequest) {
    if (typeof parsedRequest.model === "string") {
      diagnostics.model = parsedRequest.model;
    }
    if (Array.isArray(parsedRequest.messages)) {
      diagnostics.messages = parsedRequest.messages.length;
    }
    diagnostics.tools = Array.isArray(parsedRequest.tools) ? parsedRequest.tools.length : 0;
    diagnostics.stream = parsedRequest.stream === true;
  }

  const suffix = bodyPreview ? `: ${bodyPreview}` : " (empty response body)";
  const providerHeaders: Record<string, string> = {};
  headers?.forEach?.((value, key) => {
    providerHeaders[key.toLowerCase()] = value;
  });

  const error = new Error(`${PROVIDER_FAILURE_PREFIX} ${status}${suffix}`) as ProviderHttpError;
  error.status = status;
  error.providerBody = bodyText;
  error.providerDiagnostics = diagnostics;
  if (Object.keys(providerHeaders).length > 0) {
    error.providerHeaders = providerHeaders;
  }
  return error;
}

/**
 * The error body's text, or "" when it cannot be read (aborted by the request
 * timer, connection cut): the HTTP status alone still classifies the failure.
 */
export async function readErrorBodyText(response: { text(): Promise<string> }): Promise<string> {
  try {
    return await response.text();
  } catch (error) {
    noteSuppressedError("openai-error-mapping.error-body", error, "best-effort");
    return "";
  }
}

function isAbortLike(error: unknown): boolean {
  return errorCauseChain(error).some(
    (link) => link instanceof Error && (link.name === "AbortError" || link.name === "TimeoutError")
  );
}

/** undici reports a connect-phase failure as `TypeError("fetch failed")` with the socket error as `cause`. */
export function hostOfUrl(url: string): string {
  try {
    return new URL(url).host;
  } catch (error) {
    noteSuppressedError("openai-error-mapping.hostOfUrl", error, "probe");
    return url;
  }
}

function isFetchConnectFailure(error: unknown): boolean {
  return error instanceof TypeError && error.message.includes("fetch");
}

/**
 * The socket or session itself failed (a code from undici or the OS on the
 * error or its causes), as opposed to an HTTP answer, our own timeout abort or
 * the caller's cancel: the pooled connection that carried it cannot be trusted.
 */
export function isTransportFailure(error: unknown): boolean {
  if (!(error instanceof Error) || isAbortLike(error)) return false;
  if (typeof (error as { status?: unknown }).status === "number") return false;
  return networkErrorCode(error) !== undefined;
}

/** What a JSON call rejects with when the caller's own cancel (Stop) ended it. */
export function providerAbortError(): Error {
  return new Error("Provider request aborted.");
}

export interface FetchErrorContext {
  baseUrl: string;
  /** The timer that aborts the request when no external signal did. */
  timeoutMs: number;
  /** The caller's own cancel (Stop): never reported as a timeout. */
  externalSignal?: AbortSignal | undefined;
  /** A one-shot JSON call, not a stream. */
  nonStreaming?: boolean;
}

/**
 * Re-voice a `fetch` rejection for the retry loop and turn recovery: our own
 * timeout abort (`AbortError` carries no cause) and an unreachable endpoint
 * (`TypeError: fetch failed` whose cause is the socket error) become
 * `ProviderNetworkError`s; the caller's cancel becomes a plain abort. HTTP
 * errors and errors already classified pass through unchanged. Called only
 * from `gateway-request.ts`, the one request skeleton of every gateway.
 */
export function describeFetchError(error: unknown, context: FetchErrorContext): unknown {
  if (!(error instanceof Error)) return error;
  if (
    error.name === "ProviderNetworkError" ||
    typeof (error as { status?: unknown }).status === "number"
  ) {
    return error;
  }
  if (isAbortLike(error)) {
    if (context.externalSignal?.aborted) return providerAbortError();
    const suffix = context.nonStreaming
      ? " (non-streaming). Consider increasing Request Timeout in Settings."
      : " — the connection was dropped";
    return new ProviderNetworkError(
      `Provider request timed out after ${context.timeoutMs}ms${suffix}`,
      error,
      undefined,
      "timeout"
    );
  }
  if (isFetchConnectFailure(error)) {
    const code = networkErrorCode(error);
    return new ProviderNetworkError(
      `Cannot reach the provider — verify it is running and accessible at ${hostOfUrl(context.baseUrl)}${code ? ` (${code})` : ""}`,
      error,
      {
        host: hostOfUrl(context.baseUrl),
        loopback: isLoopbackProviderUrl(context.baseUrl),
        ...(code ? { code } : {})
      }
    );
  }
  return error;
}

/** What a rejection carried: status, request size and the start of the response body. */
type ProviderRejectionDiagnostics = {
  status?: number;
  messages?: number;
  payloadBytes?: number;
  responseBodyPreview?: string;
};

export function getProviderDiagnostics(error: unknown): ProviderRejectionDiagnostics | undefined {
  if (!(error instanceof Error)) return undefined;
  const providerError = error as Error & {
    status?: number;
    providerDiagnostics?: ProviderRejectionDiagnostics;
  };
  return {
    ...(providerError.providerDiagnostics ?? {}),
    ...(providerError.status ? { status: providerError.status } : {})
  };
}

export function providerErrorText(error: unknown): string {
  return [
    unknownErrorMessage(error, ""),
    getProviderDiagnostics(error)?.responseBodyPreview ?? ""
  ].join("\n");
}

export function isRecoverableProviderPayloadRejection(error: unknown): boolean {
  const diagnostics = getProviderDiagnostics(error);
  if (diagnostics?.status !== 400 && diagnostics?.status !== 413) return false;
  const hasProviderBody = Boolean(diagnostics.responseBodyPreview?.trim());
  // This is a recovery classifier after an actual provider rejection, not a
  // preflight limit. The request diagnostics prove that a request was sent;
  // the next attempt is allowed to compact against the token budget.
  return (
    !hasProviderBody && ((diagnostics.payloadBytes ?? 0) > 0 || (diagnostics.messages ?? 0) > 0)
  );
}
