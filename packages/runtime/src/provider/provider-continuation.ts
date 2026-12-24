/**
 * Lossless provider continuation — the opaque native state a provider needs
 * back verbatim on the next request of a tool loop.
 *
 * `reasoning_content` is the SEMANTIC projection of a model's thinking (what
 * the UI shows, what demotion folds into prose). It is not what providers
 * validate. Current wire contracts:
 *
 * - Anthropic Messages: `thinking` (+ `signature`) and `redacted_thinking`
 *   (`data`) blocks must come back unmodified, in order, within a tool-use
 *   turn; Fable 5.1+ also binds each block to the byte-identical prefix.
 *   https://platform.claude.com/docs/en/build-with-claude/thinking
 * - OpenAI Responses (`store:false`): reasoning items (`id`, `summary`,
 *   `encrypted_content`) returned with tool calls must be passed back with
 *   the tool outputs. A summary is not a substitute.
 *   https://developers.openai.com/api/docs/guides/reasoning
 * - Gemini (OpenAI-compat): `tool_calls[i].extra_content.google.thought_signature`
 *   must be returned exactly; Gemini 3 answers a missing one with HTTP 400.
 *   https://ai.google.dev/gemini-api/docs/generate-content/thought-signatures
 *   On the native `generateContent` wire the same signature is the part's
 *   `thoughtSignature`, replayed in part order (`gemini-content-wire.ts`).
 * - OpenRouter: `reasoning_details[]` must come back on the assistant message
 *   unmodified. https://openrouter.ai/docs/guides/best-practices/reasoning-tokens
 *
 * One mechanism for the class: the gateway that PARSED a response records its
 * native items here; the same wire RENDERS them back only when the request
 * goes to the identical endpoint + model (`origin`). Everything else — model
 * switch, other provider, local serving — never sees the bytes. Continuation
 * lives in history (append-only, byte-stable per message), never request-only.
 */

import type { ChatCompletionChunk, ProviderMessage } from "./openai-provider-types.js";
import { resolveEndpointDialect } from "../models/request-context-identity.js";

export type ProviderContinuationWire =
  /** Ordered Anthropic content layout: thinking / redacted_thinking / text / tool_use refs. */
  | "anthropic-messages"
  /** OpenAI Responses `reasoning` output items, verbatim. */
  | "openai-responses"
  /** Chat Completions `tool_calls[i].extra_content`, keyed by tool call id. */
  | "chat-tool-call-extra"
  /** Chat Completions `reasoning_details[]` (OpenRouter), merged by index. */
  | "chat-reasoning-details"
  /** Ordered native Gemini parts (thought / text / functionCall refs) with `thoughtSignature`. */
  | "gemini-parts";

export type ContinuationItem = Readonly<Record<string, unknown>>;

export interface ProviderContinuation {
  wire: ProviderContinuationWire;
  /** Endpoint + model that minted the items. Stamped by the gateway. */
  origin: string;
  items: readonly ContinuationItem[];
}

/** Identity a continuation is bound to: credential-free endpoint + exact model id. */
export function continuationOrigin(baseUrl: string | undefined, model: string): string {
  return `${resolveEndpointDialect(baseUrl)}|${model.trim()}`;
}

/** Append `next` segments onto `current`, concatenating items of the same wire + origin. */
export function mergeContinuations(
  current: readonly ProviderContinuation[] | undefined,
  next: readonly ProviderContinuation[] | undefined
): ProviderContinuation[] | undefined {
  if (!next?.length) return current ? [...current] : undefined;
  const merged = current ? current.map((segment) => ({ ...segment })) : [];
  for (const segment of next) {
    if (!segment.items.length) continue;
    const existing = merged.find(
      (candidate) => candidate.wire === segment.wire && candidate.origin === segment.origin
    );
    if (existing) {
      existing.items = [...existing.items, ...segment.items];
    } else {
      merged.push({ wire: segment.wire, origin: segment.origin, items: [...segment.items] });
    }
  }
  return merged.length ? merged : undefined;
}

/** Stamp the gateway's origin onto every segment a parser emitted. */
export function stampContinuationOrigin(
  segments: readonly ProviderContinuation[] | undefined,
  origin: string
): ProviderContinuation[] | undefined {
  if (!segments?.length) return undefined;
  return segments.map((segment) => ({ ...segment, origin }));
}

/** Native items for `wire` when `message` was produced by the identical origin. */
export function replayableContinuationItems(
  message: Pick<ProviderMessage, "continuation">,
  wire: ProviderContinuationWire,
  origin: string
): readonly ContinuationItem[] | undefined {
  const segment = message.continuation?.find(
    (candidate) => candidate.wire === wire && candidate.origin === origin
  );
  return segment?.items.length ? segment.items : undefined;
}

/** True when this request carries native state minted by `origin` (a replay). */
export function requestReplaysContinuation(
  messages: readonly Pick<ProviderMessage, "continuation">[],
  origin: string
): boolean {
  return messages.some((message) =>
    message.continuation?.some((segment) => segment.origin === origin && segment.items.length > 0)
  );
}

/** Drop the internal field before a message is serialized onto any wire. */
export function withoutContinuation(message: ProviderMessage): ProviderMessage {
  if (!message.continuation) return message;
  const { continuation: _continuation, ...rest } = message;
  return rest;
}

/**
 * Collects Chat Completions continuation fields from streamed deltas (or a
 * completed message): `tool_calls[i].extra_content` and `reasoning_details[]`.
 * Field names are the OpenAI-compatible extensions themselves — no provider
 * or model is named here; any host that emits them gets them back.
 */
export class ChatContinuationCollector {
  readonly #toolIds = new Map<number, string>();
  readonly #toolExtra = new Map<number, Record<string, unknown>>();
  readonly #details: Record<string, unknown>[] = [];
  readonly #detailByIndex = new Map<number, Record<string, unknown>>();

  observe(source: unknown): void {
    if (!source || typeof source !== "object") return;
    const record = source as Record<string, unknown>;
    if (Array.isArray(record.tool_calls)) {
      record.tool_calls.forEach((raw, position) => {
        if (!raw || typeof raw !== "object") return;
        const call = raw as Record<string, unknown>;
        const index = typeof call.index === "number" ? call.index : position;
        if (typeof call.id === "string" && call.id) this.#toolIds.set(index, call.id);
        if (call.extra_content && typeof call.extra_content === "object") {
          this.#toolExtra.set(index, call.extra_content as Record<string, unknown>);
        }
      });
    }
    if (Array.isArray(record.reasoning_details)) {
      for (const raw of record.reasoning_details) {
        if (raw && typeof raw === "object") this.#mergeDetail(raw as Record<string, unknown>);
      }
    }
  }

  #mergeDetail(detail: Record<string, unknown>): void {
    const index = typeof detail.index === "number" ? detail.index : undefined;
    const existing = index === undefined ? undefined : this.#detailByIndex.get(index);
    if (!existing) {
      const copy = { ...detail };
      this.#details.push(copy);
      if (index !== undefined) this.#detailByIndex.set(index, copy);
      return;
    }
    for (const [key, value] of Object.entries(detail)) {
      if (value === undefined || value === null || value === "") continue;
      if ((key === "text" || key === "summary") && typeof value === "string") {
        existing[key] = `${typeof existing[key] === "string" ? existing[key] : ""}${value}`;
      } else {
        existing[key] = value;
      }
    }
  }

  /** Segments for everything observed; origin is stamped by the gateway. */
  finish(): ProviderContinuation[] | undefined {
    const segments: ProviderContinuation[] = [];
    const extras: ContinuationItem[] = [];
    for (const [index, extra] of [...this.#toolExtra.entries()].sort((a, b) => a[0] - b[0])) {
      const id = this.#toolIds.get(index);
      if (id) extras.push({ tool_call_id: id, extra_content: extra });
    }
    if (extras.length) segments.push({ wire: "chat-tool-call-extra", origin: "", items: extras });
    if (this.#details.length) {
      segments.push({ wire: "chat-reasoning-details", origin: "", items: [...this.#details] });
    }
    return segments.length ? segments : undefined;
  }
}

/**
 * Gateway stream wrapper: stamp `origin` on parser-emitted segments (Anthropic
 * layout, Responses items) and collect the Chat Completions fields, yielding
 * them as one final continuation chunk.
 */
export async function* captureChatContinuation(
  chunks: AsyncIterable<ChatCompletionChunk>,
  origin: string
): AsyncGenerator<ChatCompletionChunk> {
  const collector = new ChatContinuationCollector();
  for await (const chunk of chunks) {
    const delta = chunk.choices?.[0]?.delta;
    if (delta) {
      collector.observe(delta);
      const stamped = stampContinuationOrigin(delta.continuation, origin);
      if (stamped) delta.continuation = stamped;
    }
    yield chunk;
  }
  const collected = stampContinuationOrigin(collector.finish(), origin);
  if (collected) {
    yield { choices: [{ index: 0, delta: { continuation: collected }, finish_reason: null }] };
  }
}

/**
 * Current turn = everything after the last user message. A step whose calls
 * carry no `extra_content` at all (the original never arrived) gets the
 * provider's documented fallback on its first call — parallel calls only
 * carry a signature on the first one.
 */
export function applyToolCallContinuationFallback<T extends object>(
  messages: T[],
  fallback: Readonly<Record<string, unknown>> | undefined
): T[] {
  if (!fallback) return messages;
  let lastUser = -1;
  messages.forEach((message, index) => {
    if ((message as { role?: unknown }).role === "user") lastUser = index;
  });
  return messages.map((message, index) => {
    const record = message as { role?: unknown; tool_calls?: Array<Record<string, unknown>> };
    if (index <= lastUser || record.role !== "assistant" || !record.tool_calls?.length) {
      return message;
    }
    if (record.tool_calls.some((call) => call.extra_content)) return message;
    const [first, ...rest] = record.tool_calls;
    return { ...message, tool_calls: [{ ...first, extra_content: fallback }, ...rest] };
  });
}

/**
 * Chat Completions replay: re-attach `extra_content` to matching tool calls
 * and `reasoning_details` to the assistant message when the origin matches.
 * Always strips the internal `continuation` field.
 */
export function renderChatContinuation(message: ProviderMessage, origin: string): object {
  const base = withoutContinuation(message);
  if (message.role !== "assistant" || !message.continuation) return base;
  const extras = replayableContinuationItems(message, "chat-tool-call-extra", origin);
  const details = replayableContinuationItems(message, "chat-reasoning-details", origin);
  if (!extras && !details) return base;
  const extraById = new Map(
    (extras ?? []).map((item) => [String(item.tool_call_id), item.extra_content] as const)
  );
  return {
    ...base,
    ...(base.tool_calls && extraById.size
      ? {
          tool_calls: base.tool_calls.map((call) =>
            extraById.has(call.id) ? { ...call, extra_content: extraById.get(call.id) } : call
          )
        }
      : {}),
    ...(details ? { reasoning_details: details } : {})
  };
}
