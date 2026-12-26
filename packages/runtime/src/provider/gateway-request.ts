/**
 * The one HTTP skeleton under every gateway: connect timeout, idle timer,
 * abort listener, reader cancel, SSE chunking and JSON event parsing. A
 * gateway supplies its URL, headers, body, HTTP-error voice and an
 * event→chunk mapper; retry policy stays in `gateway-retry.ts` and
 * error re-voicing in `describeFetchError`.
 *
 * A caller's cancel (Stop) ends a stream quietly and rejects a JSON call with
 * `providerAbortError`; an already-aborted signal never issues a request.
 */

import { fetch, Agent } from "undici";
import { asRecord } from "../utils/unknown-record.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import {
  ProviderNetworkError,
  describeFetchError,
  isTransportFailure,
  readErrorBodyText
} from "./openai-error-mapping.js";
import { SseEventStream, type SseEvent } from "./sse-event-stream.js";

/**
 * How long a connect may take before the endpoint counts as unreachable. A local server that is
 * loading a model accepts late and a hosted peer can queue, so the value only separates "slow"
 * from "never"; the agent is built once per pool, so a per-request learned deadline cannot reach
 * it (the idle timer owns every stall after the connect).
 * @provenance cap
 */
export const GATEWAY_CONNECT_TIMEOUT_MS = 60_000;

/** Hosted endpoints: no body/headers timeout (the idle timer owns stalls). */
function newRemoteFetchAgent(): Agent {
  return new Agent({
    bodyTimeout: 0,
    headersTimeout: 0,
    connectTimeout: GATEWAY_CONNECT_TIMEOUT_MS
  });
}

let remoteAgent = newRemoteFetchAgent();

/** The pooled agent of every hosted provider; resolve it per request, never keep it. */
export function remoteFetchAgent(): Agent {
  return remoteAgent;
}

/**
 * Replaces `agent` when it is still the current remote agent, so the next
 * request (the retry, other sessions) connects on a fresh pool instead of the
 * one whose session just broke. The old agent closes gracefully: streams of
 * other sessions already on it finish. A stale or foreign agent (loopback) is a
 * no-op, so concurrent failures rotate once.
 */
export function retireRemoteFetchAgent(agent: Agent): boolean {
  if (agent !== remoteAgent) return false;
  remoteAgent = newRemoteFetchAgent();
  agent.close().catch((error: unknown) => {
    noteSuppressedError("gateway-request.retire-agent", error, "best-effort");
  });
  return true;
}

function describeAndRotate(
  error: unknown,
  dispatcher: Agent,
  context: Parameters<typeof describeFetchError>[1]
): unknown {
  const described = describeFetchError(error, context);
  if (isTransportFailure(described)) retireRemoteFetchAgent(dispatcher);
  return described;
}

interface GatewayStreamReader {
  read(): Promise<{ done: boolean; value?: Uint8Array | undefined }>;
  cancel(): Promise<void>;
}

type GatewayHeaders = { forEach: (callback: (value: string, key: string) => void) => void };

/** The slice of undici's `fetch` the gateways use, typed once instead of cast per call. */
interface GatewayResponse {
  ok: boolean;
  status: number;
  headers: GatewayHeaders;
  body: { getReader(): GatewayStreamReader } | null;
  text(): Promise<string>;
  json(): Promise<unknown>;
}
type GatewayFetch = (
  url: string,
  init: Record<string, unknown> & { signal: AbortSignal; dispatcher: Agent }
) => Promise<GatewayResponse>;
const gatewayFetch = fetch as unknown as GatewayFetch;

/** Builds the wire's HTTP error from a non-2xx reply. */
export type GatewayHttpError = (status: number, bodyText: string, headers: GatewayHeaders) => Error;

/**
 * One request's abort plumbing: the connect timer, and the caller's signal
 * forwarded so the HTTP connection is closed, not just abandoned.
 */
class RequestScope {
  readonly controller = new AbortController();
  private connectTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly forwardAbort = () => this.controller.abort();

  constructor(
    private readonly signal: AbortSignal | undefined,
    connectTimeoutMs: number
  ) {
    this.connectTimer = setTimeout(() => this.controller.abort(), connectTimeoutMs);
    if (signal?.aborted) this.controller.abort();
    signal?.addEventListener("abort", this.forwardAbort, { once: true });
  }

  /** Headers arrived: from here the idle timer, not this one, bounds the call. */
  connected(): void {
    clearTimeout(this.connectTimer);
  }

  dispose(): void {
    clearTimeout(this.connectTimer);
    this.signal?.removeEventListener("abort", this.forwardAbort);
  }
}

// ── JSON ──────────────────────────────────────────────────────────────────────

export interface GatewayJsonRequest {
  url: string;
  /** `method`, `headers`, `body` (and any other fetch field) of the request. */
  init: Record<string, unknown>;
  signal: AbortSignal | undefined;
  /** Total time for the whole call. */
  timeoutMs: number;
  baseUrl: string;
  dispatcher: Agent;
  httpError: GatewayHttpError;
  /** A status answered without a body (a conditional request's 304). */
  emptyStatus?: number;
}

export interface GatewayJsonReply<T> {
  /** Undefined only for {@link GatewayJsonRequest.emptyStatus}. */
  body: T | undefined;
  headers: GatewayHeaders;
}

/** One JSON request with a total timeout and the caller's abort signal. */
export async function requestGatewayJson<T>(
  request: GatewayJsonRequest
): Promise<GatewayJsonReply<T>> {
  const scope = new RequestScope(request.signal, request.timeoutMs);
  try {
    const response = await gatewayFetch(request.url, {
      ...request.init,
      signal: scope.controller.signal,
      dispatcher: request.dispatcher
    });
    if (request.emptyStatus !== undefined && response.status === request.emptyStatus) {
      return { body: undefined, headers: response.headers };
    }
    if (!response.ok) {
      throw request.httpError(response.status, await readErrorBodyText(response), response.headers);
    }
    return { body: (await response.json()) as T, headers: response.headers };
  } catch (error) {
    throw describeAndRotate(error, request.dispatcher, {
      baseUrl: request.baseUrl,
      timeoutMs: request.timeoutMs,
      externalSignal: request.signal,
      nonStreaming: true
    });
  } finally {
    scope.dispose();
  }
}

// ── SSE ───────────────────────────────────────────────────────────────────────

/** Wire-specific half of a stream: tokenized events in, chunks out. */
export interface SseStreamMapper<C> {
  event(event: SseEvent): Iterable<C>;
  /**
   * Clean end of body. `tail` is the decoder's remaining text; the mapper
   * drains `events.end(tail)` and decides whether the stream finished.
   */
  end(events: SseEventStream, tail: string): Iterable<C>;
}

export interface SseRequest<C> {
  url: string;
  headers: Record<string, string>;
  body: string;
  signal: AbortSignal | undefined;
  dispatcher: Agent;
  baseUrl: string;
  /** Bounds getting the response headers; the timer stays armed through an error body. */
  connectTimeoutMs: number;
  /** Read per chunk, so a settings change reaches a running stream. */
  idleTimeoutMs: () => number;
  /** Names the wire in the stall message (`<label> stream stalled for …`). */
  stallLabel: string;
  emptyBodyMessage: string;
  httpError: GatewayHttpError;
  mapper: SseStreamMapper<C>;
  /** Called once the response is accepted, before the first byte is read. */
  onConnected?: () => void;
}

/** One connect-and-stream attempt over SSE. Retry policy lives in the caller. */
export async function* streamSseRequest<C>(request: SseRequest<C>): AsyncGenerator<C> {
  const { signal } = request;
  if (signal?.aborted) return;
  const scope = new RequestScope(signal, request.connectTimeoutMs);
  // Outside the try so `finally` cancels it even when the consumer abandons the generator.
  let reader: GatewayStreamReader | null = null;
  try {
    const response = await gatewayFetch(request.url, {
      method: "POST",
      headers: { "content-type": "application/json", ...request.headers },
      body: request.body,
      signal: scope.controller.signal,
      dispatcher: request.dispatcher
    });
    if (!response.ok) {
      throw request.httpError(response.status, await readErrorBodyText(response), response.headers);
    }
    scope.connected();
    if (!response.body) throw new ProviderNetworkError(request.emptyBodyMessage);
    request.onConnected?.();
    reader = response.body.getReader();
    yield* readSseEvents(reader, scope.controller, request);
  } catch (error) {
    if (signal?.aborted) return;
    throw describeAndRotate(error, request.dispatcher, {
      baseUrl: request.baseUrl,
      timeoutMs: request.connectTimeoutMs,
      externalSignal: signal
    });
  } finally {
    scope.dispose();
    // Releases the TCP connection when the caller breaks out before stream end.
    reader?.cancel().catch((error: unknown) => {
      noteSuppressedError("gateway-request.stream-cancel", error, "probe");
    });
  }
}

async function* readSseEvents<C>(
  reader: GatewayStreamReader,
  controller: AbortController,
  request: SseRequest<C>
): AsyncGenerator<C> {
  const decoder = new TextDecoder();
  const events = new SseEventStream();
  for (;;) {
    const read = await readWithIdleTimeout(reader, controller, request);
    if (read.done) {
      yield* request.mapper.end(events, decoder.decode());
      return;
    }
    for (const event of events.feed(decoder.decode(read.value, { stream: true }))) {
      yield* request.mapper.event(event);
    }
  }
}

async function readWithIdleTimeout<C>(
  reader: GatewayStreamReader,
  controller: AbortController,
  request: SseRequest<C>
): Promise<{ done: boolean; value: Uint8Array<ArrayBufferLike> }> {
  let idleTimedOut = false;
  const idleMs = request.idleTimeoutMs();
  const timer = setTimeout(() => {
    idleTimedOut = true;
    controller.abort();
  }, idleMs);
  try {
    const result = await reader.read();
    return { done: result.done, value: result.value ?? new Uint8Array() };
  } catch (readError) {
    // A caller's cancel is not a failure: `streamSseRequest` ends quietly on it.
    if (request.signal?.aborted) throw readError;
    if (idleTimedOut) {
      throw new ProviderNetworkError(
        `${request.stallLabel} stream stalled for ${idleMs}ms without sending data`,
        readError,
        undefined,
        "stalled"
      );
    }
    throw new ProviderNetworkError(
      "Stream connection lost — the provider may have crashed or become unreachable",
      readError,
      undefined,
      "connection_lost"
    );
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Mapper for wires whose every event is one JSON object (Anthropic, Gemini).
 * An unparsable or non-object event is noted and skipped, never thrown.
 * `finish` runs once at a clean end of body and may throw when the stream
 * ended before the wire's terminal event.
 */
export function jsonSseMapper<C>(
  site: string,
  handlers: {
    record(record: Record<string, unknown>): Iterable<C>;
    finish(): Iterable<C>;
  }
): SseStreamMapper<C> {
  const event = (raw: SseEvent): Iterable<C> => {
    let record: Record<string, unknown> | undefined;
    try {
      record = asRecord(raw.json !== undefined ? raw.json : JSON.parse(raw.payload));
    } catch (error) {
      noteSuppressedError(site, error, "best-effort");
      return [];
    }
    if (!record) {
      noteSuppressedError(site, new TypeError("SSE event is not a JSON object"), "best-effort");
      return [];
    }
    return handlers.record(record);
  };
  return {
    event,
    *end(events, tail) {
      for (const raw of events.end(tail)) yield* event(raw);
      yield* handlers.finish();
    }
  };
}
