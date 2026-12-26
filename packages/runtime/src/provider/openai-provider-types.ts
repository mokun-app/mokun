/**
 * Shared wire types for the OpenAI-compatible provider gateway.
 *
 * Split out of `openai-compatible-gateway.ts` so the request-build, stream-
 * parser, and error-mapping sibling modules can share these shapes without
 * importing the gateway class itself (which would create a circular import).
 * The gateway file re-exports everything here for backward compatibility
 * with existing `@mokun/runtime` consumers.
 */

import type { ServingModelDescriptor } from "../models/serving-model-discovery.js";
import type { ProviderContinuation } from "./provider-continuation.js";
import type { NormalizedProviderUsage } from "./provider-usage.js";
import type { ProviderToolCall } from "../contracts/provider-tool-call.js";

export interface ProviderConfig {
  baseUrl: string;
  apiKey: string;
  requestTimeoutMs: number;
  /**
   * Max idle time between SSE body chunks. Defaults to `requestTimeoutMs`.
   * Hosted providers typically set a longer value via hosted-transport-policy.
   */
  streamIdleTimeoutMs?: number;
  maxRetries?: number;
  retryBaseDelayMs?: number;
  circuitBreakerThreshold?: number;
  circuitBreakerWindowMs?: number;
}

export type ProviderAuthStyle = "bearer" | "azure-api-key";

export type ProviderSystemPlacement = "leading_only" | "leading_or_interleaved" | "top_level_only";

export type OpenAICompatibleProviderConfig = ProviderConfig & {
  provider?: string;
  /** Evidence-backed message placement capability for the active template. */
  systemPlacement?: ProviderSystemPlacement;
  /**
   * Auth header style. Default `bearer` (OpenAI-compatible).
   * `azure-api-key` sends Azure's `api-key` header and Bearer for v1 compat.
   */
  authStyle?: ProviderAuthStyle;
  /**
   * Model ids always present in listModels (Azure deployment names).
   * Merged ahead of GET /models so the picker shows usable deployment ids.
   */
  configuredModelIds?: string[];
  /** OpenRouter `provider` routing object sent with every chat request. */
  routing?: Readonly<Record<string, unknown>>;
};

export type ProviderModel = {
  id: string;
  object?: string;
  created?: number;
  ownedBy?: string;
  /** Endpoint-scoped native metadata observed by the discovery preflight. */
  serving?: ServingModelDescriptor;
};

export interface MessageContentText {
  type: "text";
  text: string;
}

export interface MessageContentImageUrl {
  type: "image_url";
  image_url: {
    url: string;
    detail?: "auto" | "low" | "high";
  };
}

export type MessageContent = MessageContentText | MessageContentImageUrl;

export interface ProviderMessage {
  role: "system" | "user" | "assistant" | "tool";
  content?: string | MessageContent[];
  name?: string;
  tool_call_id?: string;
  tool_calls?: ProviderToolCall[];
  /** Reasoning/thinking content returned by the model. DeepSeek API requires
   *  this to be passed back in subsequent requests when using thinking mode. */
  reasoning_content?: string;
  /**
   * Opaque native continuation (signed thinking, encrypted reasoning, thought
   * signatures) — replayed only to the identical endpoint + model. Internal:
   * never serialized as-is (`provider-continuation.ts`).
   */
  continuation?: ProviderContinuation[];
}

/** Concatenated text parts of a message body; images and absent content contribute nothing. */
export function messageContentText(content: ProviderMessage["content"]): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .filter((part): part is MessageContentText => part.type === "text")
    .map((part) => part.text)
    .join("\n");
}

export interface ProviderToolDefinition {
  type: "function";
  function: {
    name: string;
    description?: string;
    parameters?: Record<string, unknown>;
    /** OpenAI-style strict mode — set for local providers by strict-tools.ts. */
    strict?: boolean;
  };
}

export interface ChatCompletionRequest {
  model: string;
  messages: ProviderMessage[];
  temperature?: number;
  top_p?: number;
  /** llama.cpp / LM Studio / vLLM extension — stripped for remote providers. */
  top_k?: number;
  /** llama.cpp / LM Studio extension — stripped for remote providers. */
  min_p?: number;
  presence_penalty?: number;
  /** Per-request decode seed. Mokun sends this only to loopback providers. */
  seed?: number;
  tools?: ProviderToolDefinition[];
  tool_choice?: "auto" | "none" | "required";
  /** Hard cap on generated tokens — prevents unbounded thinking chains from OOMing. */
  max_tokens?: number;
  /** Internal Mokun hint; stripped before the provider request is sent. */
  enable_thinking?: boolean;
  /**
   * Internal Mokun hint; maps to `reasoning_effort` in the provider payload.
   * Stripped before the request is sent. Graded levels (low/medium/high) apply
   * only when thinking is enabled; the disable values "none"/"minimal" are
   * forwarded even on profiles that otherwise omit reasoning controls, but only
   * when a live capability probe confirmed the provider accepts them.
   */
  reasoning_effort?: "none" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";
  /**
   * Internal Mokun hint for Qwen models; caps thinking tokens.
   * Stripped before the request is sent; forwarded as a provider extension for vLLM/SGLang.
   */
  thinking_budget?: number;
  response_format?: Record<string, unknown>;
  parallel_tool_calls?: boolean;
  /**
   * OpenAI prompt-cache routing key (stable per session). Only first-party
   * OpenAI accepts it; every other wire strips it before validation.
   */
  prompt_cache_key?: string;
}

export interface ChatCompletionResponse {
  id: string;
  model: string;
  choices: Array<{
    index: number;
    message: {
      role: string;
      content: string | null;
      tool_calls?: ProviderToolCall[];
      /** LM Studio / OpenAI reasoning models return thinking content here. */
      reasoning?: string;
      /** Alias used by some providers (Anthropic-style). */
      reasoning_content?: string;
      /** Alias used by some providers (DeepSeek-style). */
      thinking?: string;
      /** Native continuation parsed by the gateway (`provider-continuation.ts`). */
      continuation?: ProviderContinuation[];
    };
    finish_reason?: string;
    /** Server finish detail: vLLM's matched stop, a runaway cut (`server-runaway-stop.ts`). */
    stop_reason?: string | number | null;
  }>;
  /**
   * OpenAI semantics on every wire: `prompt_tokens` is the whole prompt and
   * the details are subsets of it (`provider-usage.ts` normalizes).
   */
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
    prompt_tokens_details?: { cached_tokens?: number; cache_write_tokens?: number };
    completion_tokens_details?: { reasoning_tokens?: number };
    /** OpenRouter / vendor USD. Only a finite number is honest. */
    cost?: number;
  };
}

export interface ProviderRequestDiagnostics {
  status: number;
  model?: string;
  messages?: number;
  tools?: number;
  payloadBytes?: number;
  stream?: boolean;
  responseBodyPreview?: string;
}

export type ProviderRequestLayoutCode =
  | "invalid_body"
  | "invalid_message"
  | "invalid_content"
  | "late_system_message"
  | "missing_leading_system"
  | "multiple_system_messages"
  | "orphan_tool_result"
  | "missing_tool_result"
  | "invalid_tool_call"
  | "conflicting_token_fields"
  | "unsupported_field";

export interface ProviderRequestLayoutDiagnostic {
  kind: "invalid_message_layout" | "unsupported_provider_field";
  code: ProviderRequestLayoutCode;
  index?: number;
  field?: string;
  provider?: string;
  model?: string;
  detail?: string;
  remedy?: string;
}

export type ProviderHttpError = Error & {
  status?: number;
  providerBody?: string;
  providerDiagnostics?: ProviderRequestDiagnostics;
  providerHeaders?: Record<string, string>;
};

export interface ChatCompletionChunk {
  id?: string;
  model?: string;
  choices: Array<{
    index: number;
    delta?: {
      role?: string;
      content?: string;
      reasoning_content?: string;
      /** OpenRouter / aggregator alias — fold onto `reasoning_content`. */
      reasoning?: string | Record<string, unknown>;
      /** Host alias — fold onto `reasoning_content`. */
      thinking?: string;
      /** OpenRouter details[] — fold onto `reasoning_content`; skip encrypted. */
      reasoning_details?: unknown;
      tool_calls?: Array<{
        index?: number;
        id?: string;
        function?: {
          name?: string;
          arguments?: string;
        };
        /** OpenAI-compat extension (Gemini `google.thought_signature`). */
        extra_content?: Record<string, unknown>;
      }>;
      /** Complete native continuation items; the accumulator appends them in order. */
      continuation?: ProviderContinuation[];
    };
    /** Some hosts put the completed message on the last chunk instead of a delta. */
    message?: {
      content?: string | null;
      reasoning?: string | Record<string, unknown>;
      reasoning_content?: string;
      thinking?: string;
      reasoning_details?: unknown;
    };
    finish_reason?: string | null;
    /** Server finish detail: vLLM's matched stop, a runaway cut (`server-runaway-stop.ts`). */
    stop_reason?: string | number | null;
  }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
    /** OpenRouter / vendor USD. Only a finite number is honest. */
    cost?: number;
  };
}

/** Streaming telemetry events emitted during LLM streaming. */
export interface StreamingTelemetry {
  /** Prompt processing progress (0.0–1.0), as LM Studio and llama.cpp stream it. */
  promptProgress?: number;
  /** Tokens generated in this chunk (from usage field). */
  completionTokens?: number;
  /** Timestamp when the first token arrived. */
  firstTokenAt?: number;
}

/** Callback interface for streaming telemetry events. */
export interface StreamingTelemetryCallbacks {
  onPromptProgress?: (progress: number) => void;
  onPromptDone?: () => void;
  onFirstToken?: (at: number) => void;
  onCompletionTokens?: (count: number) => void;
  /**
   * Total prompt tokens the model processed (cache reads and writes included,
   * on every wire — `provider-usage.ts`).
   */
  onPromptTokens?: (count: number) => void;
  /**
   * Host-reported usage, normalized (`provider-usage.ts`). Called only with
   * fields the provider actually sent — never guessed USD.
   */
  onProviderUsage?: (usage: NormalizedProviderUsage) => void;
  /**
   * Called with llama.cpp `timings` data when the server reports it:
   * `promptTokens` = tokens actually prefilled this request (`prompt_n`),
   * `cachedTokens` = tokens reused from the KV cache (`cache_n`).
   * A low cached/total ratio on long conversations means the prompt prefix
   * changed and the server had to re-prefill — the dominant latency cost on
   * local hardware.
   */
  onPromptCacheStats?: (stats: { promptTokens: number; cachedTokens: number }) => void;
}

export type { ProviderToolCall };

/** Wire values of `reasoning_effort` (the provider request type). */
export type ReasoningEffortWire = NonNullable<ChatCompletionRequest["reasoning_effort"]>;
