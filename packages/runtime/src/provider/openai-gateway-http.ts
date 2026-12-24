import { Agent } from "undici";
import { isLoopbackProviderUrl } from "../models/provider-url-utils.js";
import {
  createSseParseState,
  finishSseStream,
  parseSseEventToChunks,
  type SseParseState
} from "./openai-stream-parser.js";
import { makeProviderHttpError } from "./openai-error-mapping.js";
import {
  GATEWAY_CONNECT_TIMEOUT_MS,
  remoteFetchAgent,
  requestGatewayJson,
  streamSseRequest
} from "./gateway-request.js";
import type { ChatCompletionChunk, StreamingTelemetryCallbacks } from "./openai-provider-types.js";

/**
 * Loopback (llama.cpp / LM Studio) must not reuse idle sockets: a reused
 * keep-alive connection to a single-slot server dies with `socket hang up`,
 * while the immediate retry with a byte-identical body succeeds.
 * `pipelining: 0` forces `Connection: close` so each request opens a fresh
 * TCP session. `connections: 1` queues generation requests behind each other:
 * a second concurrent generation would take over the server's only slot and
 * evict the running request's KV cache.
 */
const LOOPBACK_AGENT_OPTIONS = {
  bodyTimeout: 0,
  headersTimeout: 0,
  connectTimeout: GATEWAY_CONNECT_TIMEOUT_MS,
  pipelining: 0,
  connections: 1
} as const;
const LOOPBACK_FETCH_AGENT = new Agent(LOOPBACK_AGENT_OPTIONS);

/**
 * Loopback reads that never touch a generation slot (`GET /models`, health
 * pings) get their own connection: behind the generation agent they would
 * wait for a running stream to end and time out as "unreachable".
 */
const LOOPBACK_METADATA_AGENT = new Agent(LOOPBACK_AGENT_OPTIONS);

function resolveFetchAgent(baseUrl: string, metadata = false): Agent {
  if (!isLoopbackProviderUrl(baseUrl)) return remoteFetchAgent();
  return metadata ? LOOPBACK_METADATA_AGENT : LOOPBACK_FETCH_AGENT;
}

/** The gateway's live timeouts: read at use, so `updateConfig` reaches a running call. */
export interface GatewayHttpConfig {
  readonly baseUrl: string;
  readonly requestTimeoutMs: number;
  readonly streamIdleTimeoutMs?: number | undefined;
}

export interface GatewayStreamParams {
  config: GatewayHttpConfig;
  path: string;
  serialized: string;
  headers: Record<string, string>;
  abortSignal: AbortSignal | undefined;
  telemetry: StreamingTelemetryCallbacks | undefined;
  /** Called once the response is accepted, before the first byte is read. */
  onConnected: () => void;
}

/** One connect-and-stream attempt over SSE. Retry policy lives in the caller. */
export function streamGatewaySse(params: GatewayStreamParams): AsyncGenerator<ChatCompletionChunk> {
  const { config, telemetry } = params;
  const parseState: SseParseState = createSseParseState();
  return streamSseRequest<ChatCompletionChunk>({
    url: `${config.baseUrl}${params.path}`,
    headers: params.headers,
    body: params.serialized,
    signal: params.abortSignal,
    dispatcher: resolveFetchAgent(config.baseUrl),
    baseUrl: config.baseUrl,
    connectTimeoutMs: config.requestTimeoutMs,
    idleTimeoutMs: () => config.streamIdleTimeoutMs ?? config.requestTimeoutMs,
    stallLabel: "Provider",
    emptyBodyMessage: "Provider response body is empty",
    httpError: (status, bodyText, headers) =>
      makeProviderHttpError(status, bodyText, params.serialized, headers),
    onConnected: params.onConnected,
    mapper: {
      event: (event) =>
        parseSseEventToChunks(event.eventType, event.payload, parseState, telemetry, event.json),
      end: (events, tail) => finishSseStream(events, tail, parseState, telemetry)
    }
  });
}

/** A JSON reply plus the validator a later conditional request sends back. */
export interface GatewayJsonReply<T> {
  /** Undefined only when the server answered 304 to our `If-None-Match`. */
  body: T | undefined;
  etag: string | undefined;
}

function headerValue(
  headers: { forEach: (callback: (value: string, key: string) => void) => void },
  name: string
): string | undefined {
  let found: string | undefined;
  headers.forEach((value, key) => {
    if (key.toLowerCase() === name) found = value;
  });
  return found;
}

/** One JSON request with a total timeout and an external abort signal. */
export async function fetchGatewayJson<T>(
  config: GatewayHttpConfig,
  authHeaders: Record<string, string>,
  endpoint: string,
  init: RequestInit,
  timeoutMs: number,
  externalSignal?: AbortSignal
): Promise<T> {
  const reply = await fetchGatewayJsonReply<T>(
    config,
    authHeaders,
    endpoint,
    init,
    timeoutMs,
    externalSignal
  );
  return reply.body as T;
}

/** {@link fetchGatewayJson} that can revalidate: `ifNoneMatch` makes a 304 a normal reply. */
export async function fetchGatewayJsonReply<T>(
  config: GatewayHttpConfig,
  authHeaders: Record<string, string>,
  endpoint: string,
  init: RequestInit,
  timeoutMs: number,
  externalSignal?: AbortSignal,
  ifNoneMatch?: string
): Promise<GatewayJsonReply<T>> {
  const reply = await requestGatewayJson<T>({
    url: `${config.baseUrl}${endpoint}`,
    init: {
      ...init,
      headers: {
        "content-type": "application/json",
        ...authHeaders,
        ...(ifNoneMatch ? { "if-none-match": ifNoneMatch } : {}),
        ...(init.headers ?? {})
      }
    },
    signal: externalSignal,
    timeoutMs,
    baseUrl: config.baseUrl,
    dispatcher: resolveFetchAgent(config.baseUrl, init.method === "GET"),
    httpError: (status, bodyText, headers) =>
      makeProviderHttpError(status, bodyText, init.body, headers),
    ...(ifNoneMatch ? { emptyStatus: 304 } : {})
  });
  return {
    body: reply.body,
    etag: reply.body === undefined && ifNoneMatch ? ifNoneMatch : headerValue(reply.headers, "etag")
  };
}
