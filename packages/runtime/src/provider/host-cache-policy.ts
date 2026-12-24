/**
 * Host prompt-cache and routing fields: where each host takes the per-chat
 * cache key, OpenAI retention, router upstream pinning and Anthropic
 * breakpoints behind a router. Applied on top of `remote-wire-policy.ts`.
 */

import { detectHostedThinkingFamily } from "../models/open-model-family-policy.js";
import { CHATGPT_PLAN_PROVIDER_ID } from "./chatgpt-plan/chatgpt-plan-protocol.js";
import type { RemoteWirePolicy } from "./remote-wire-policy.js";
import {
  isAzureFoundryEndpoint,
  isBodyCacheKeyEndpoint,
  isFireworksEndpoint,
  isOpenAiFirstPartyEndpoint,
  isOpenCodeEndpoint,
  isOpenRouterEndpoint,
  isXaiEndpoint
} from "./remote-host-detect.js";

/**
 * Per-host carrier of the session cache key (per provider docs):
 * OpenAI, Azure (GPT-5.6+), Mistral (caches ONLY with the key), Together,
 * Cerebras, DeepInfra and Moonshot take `prompt_cache_key`; OpenRouter routes sticky on `session_id`; xAI on
 * the `x-grok-conv-id` header; Fireworks on `x-session-affinity`; OpenCode on
 * `x-opencode-session`. Anthropic and Gemini have their own gateways; DeepSeek,
 * Groq, Z.AI, MiniMax, Novita, SambaNova and DashScope (implicit cache) cache
 * without a key. A `required` header is one the host rejects a request
 * without, so a call outside any chat still carries a stable stand-in.
 */
export type CacheAffinityCarrier = { body: string } | { header: string; required?: true };

export function resolveCacheAffinity(
  provider: string | undefined,
  baseUrl: string
): CacheAffinityCarrier | undefined {
  // The plan route lists `prompt_cache_retention` as unsupported and names no cache key.
  if (provider === CHATGPT_PLAN_PROVIDER_ID) return undefined;
  if (isOpenRouterEndpoint(provider, baseUrl)) return { body: "session_id" };
  if (isFireworksEndpoint(provider, baseUrl)) return { header: "x-session-affinity" };
  if (isOpenCodeEndpoint(provider, baseUrl))
    return { header: "x-opencode-session", required: true };
  if (isXaiEndpoint(provider, baseUrl)) return { header: "x-grok-conv-id" };
  if (
    isOpenAiFirstPartyEndpoint(baseUrl) ||
    isAzureFoundryEndpoint(provider, baseUrl) ||
    isBodyCacheKeyEndpoint(provider, baseUrl)
  ) {
    return { body: "prompt_cache_key" };
  }
  return undefined;
}

export function withCacheAffinity(
  policy: RemoteWirePolicy,
  carrier: CacheAffinityCarrier | undefined
): RemoteWirePolicy {
  if (!carrier) return policy;
  if ("header" in carrier) return { ...policy, cacheAffinity: carrier };
  const fields = [carrier.body, ...(policy.promptCacheRetention ? ["prompt_cache_retention"] : [])];
  return {
    ...policy,
    cacheAffinity: carrier,
    acceptedTopLevelFields: [...new Set([...policy.acceptedTopLevelFields, ...fields])],
    parameterMappings:
      carrier.body === "prompt_cache_key"
        ? policy.parameterMappings
        : { ...policy.parameterMappings, prompt_cache_key: carrier.body }
  };
}

/**
 * Host cache and routing fields on a built remote body — after the session
 * key's carrier mapping, before allowlist validation:
 * - OpenAI's 24 h retention rides with the cache key;
 * - a router's upstream `provider` object (OpenRouter order / no fallback);
 * - Claude behind a router gets Anthropic caching: a breakpoint on the system
 *   prompt (tools + system, the large stable prefix) plus top-level automatic
 *   caching for the conversation. Both are the same bytes every turn, so the
 *   prefix stays stable; that is 2 of Anthropic's 4 breakpoints.
 */
export function applyHostCacheAndRouting(
  payload: Record<string, unknown>,
  policy: RemoteWirePolicy,
  context: { familyModelId: string; routing?: Readonly<Record<string, unknown>> }
): void {
  if (policy.promptCacheRetention && payload.prompt_cache_key !== undefined) {
    payload.prompt_cache_retention = policy.promptCacheRetention;
  }
  if (context.routing && policy.acceptedTopLevelFields.includes("provider")) {
    payload.provider = context.routing;
  }
  if (
    policy.routedAnthropicCacheControl &&
    detectHostedThinkingFamily(context.familyModelId) === "claude"
  ) {
    payload.cache_control = { type: "ephemeral" };
    payload.messages = withSystemCacheBreakpoint(payload.messages);
  }
}

/** A copy of the messages with the first system prompt as a cached text part (never mutates history). */
function withSystemCacheBreakpoint(messages: unknown): unknown {
  if (!Array.isArray(messages)) return messages;
  let marked = false;
  return messages.map((message: unknown) => {
    const row = message as { role?: unknown; content?: unknown } | null;
    if (
      marked ||
      !row ||
      row.role !== "system" ||
      typeof row.content !== "string" ||
      !row.content
    ) {
      return message;
    }
    marked = true;
    return {
      ...row,
      content: [{ type: "text", text: row.content, cache_control: { type: "ephemeral" } }]
    };
  });
}

/**
 * Per-request headers a host reads: the session cache key when its carrier is
 * a header, plus the host's static headers (OpenRouter app attribution,
 * OpenCode's user agent). A call without a chat key sends `fallbackKey` where
 * the host rejects requests without the header.
 */
export function hostRequestHeaders(
  policy: RemoteWirePolicy | null,
  promptCacheKey: string | undefined,
  fallbackKey?: string
): Record<string, string> {
  if (!policy) return {};
  const carrier = policy.cacheAffinity;
  const header = carrier && "header" in carrier ? carrier : undefined;
  const key = promptCacheKey || (header?.required ? fallbackKey : undefined);
  return {
    ...(policy.requestHeaders ?? {}),
    ...(header && key ? { [header.header]: key } : {})
  };
}

const CHAT_KEY_START = "mokun-";
const SIDE_KEY_END = ":side";

/** The routing key of a chat's requests, the same for all of them. */
export function chatCacheKey(sessionId: string): string {
  return `${CHAT_KEY_START}${sessionId}`;
}

/**
 * The routing key of a hosted side call: the chat's key with a fixed suffix. Session-sticky
 * hosted routers move a session to the machine that served its last request, and a side call's
 * request does not open with the chat's bytes, so under the chat's own key it left the next chat
 * turn on a machine without the chat's prefix (OpenCode Go, DeepSeek v4.1 Flash: every
 * `cachedTokens: 0` turn of four research runs followed a digest side call; 19 of 19 turns without
 * one hit the cache). The side call keeps its own reuse across
 * side calls of the same chat.
 */
export function sideCallCacheKey(chatKey: string): string {
  return `${chatKey}${SIDE_KEY_END}`;
}

/** Which chat a request belongs to; `side`: it only reads along. */
export function chatOfCacheKey(key: string | undefined): { sessionId?: string; side: boolean } {
  if (!key?.startsWith(CHAT_KEY_START)) return { side: false };
  const side = key.endsWith(SIDE_KEY_END);
  const end = side ? -SIDE_KEY_END.length : undefined;
  return { sessionId: key.slice(CHAT_KEY_START.length, end), side };
}
