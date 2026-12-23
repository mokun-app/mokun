/**
 * Warm side calls — the one place that decides how a utility inference runs.
 *
 * A "side call" is any inference Mokun makes that is not the user-facing turn:
 * context bridge, loop-recovery analyst, web digest, research planner. On a
 * llama.cpp server with `total_slots: 1`, a side call sent as its own prompt
 * family — own system prompt, no tool block, own template kwargs — evicts the
 * main conversation twice over: the side call itself is cold, and the main
 * agent's next turn is cold again. Measured in one session: ~26 min of wall
 * clock, four families on one slot; the loop-recovery analyst ran at
 * `cache_n = 0`, fully cold.
 *
 * The fix is not "a second model" and not "a second slot". It is to send the
 * utility inference as an APPEND-TURN on the live conversation: identical system
 * prompt, identical tool block, identical template kwargs, whole brief in the
 * last user message. The prefix stays byte-identical, so the server prefills
 * only the brief. Measured after the change: `cache_n = 30_019 / prompt_n = 401`
 * → 98.7 % reuse for the bridge, 93.7 % for the analyst.
 *
 * Three rules make that work, and they are the reason this module exists rather
 * than a fourth hand-rolled call site:
 *
 * 1. **The brief travels last.** Its size is cache-neutral at the end of the
 *    prompt; as a second system prompt at position 0 it breaks everything.
 * 2. **A warm prefix belongs to exactly one model.** If the side call resolves
 *    to a different model there is no warm KV state to preserve, and the small
 *    isolated call is the cheaper one.
 * 3. **The tool block is re-served, never dropped.** Dropping it changes the
 *    front of the prompt. `tool_choice: "none"` forbids use without changing
 *    bytes — but it only stops NATIVE calls, so every caller must treat an
 *    in-band tool call as a failed reply (`looksLikeInBandToolCall`). There is
 *    deliberately no opt-out: identical messages are not an identical prompt.
 *    Qwen templates render `<|im_start|>system\n# Tools…` ahead of the system
 *    prompt, so a warm call without tools diverges after ~3 tokens, re-prefills
 *    the whole live conversation, and evicts it for the next main turn.
 */

import { hasForeignToolCallMarkup } from "./dialect/foreign-markup.js";
import { maskQuotedMarkup } from "./dialect/quoted-markup.js";
import type {
  ChatCompletionChunk,
  ProviderMessage,
  ProviderToolDefinition
} from "../provider/openai-compatible-gateway.js";
import type { ProviderGateway } from "../provider/provider-types.js";
import type { SamplingParams } from "../models/sampling-policy.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";
import { StreamAccumulator } from "./stream-accumulator.js";
import { countTokens } from "../utils/tokenizer.js";
import { StreamHandler } from "./orchestrator/stream-handler.js";
import { AgentEventEmitter } from "./events.js";

/**
 * Reply budget added on top of a caller's own allowance when the live turn has
 * thinking enabled.
 *
 * Warm side calls inherit the live template kwargs (that is the point), so on a
 * thinking session the reply may open with a reasoning block drawn from the same
 * budget. `/no_think` in the brief suppresses it on Qwen; the allowance covers
 * the models that ignore it, because a truncated reply is a lost side call. It
 * is a ceiling: a reply that ends early pays nothing for it.
 *
 * Research planner replayed on Inkling-2-Mini at temperature 1.0, reasoning
 * tokens before the answer: effort high, 16 calls, 170-2_474; effort xhigh,
 * 10 calls, 458-5_783. A surcharge of 2_048 cut 2 of the 16 and 4 of the 10.
 * @provenance measured
 */
export const WARM_SIDE_CALL_THINKING_SURCHARGE_TOKENS = 8_192;

/**
 * Byte-identical surface of the live request: what a warm side call has to
 * reproduce to keep the prefix intact.
 */
export interface WarmTurnSurface {
  /** Model the live turn ran on — the only model whose KV state is warm. */
  modelId: string;
  /** Live prefix: system prompt, history, ephemeral run-control tail. */
  livePrefix: ProviderMessage[];
  /** Native history → the live view, for a caller that starts from native history (the compaction bridge). */
  renderLivePrefix?: ((messages: ProviderMessage[]) => ProviderMessage[]) | undefined;
  /** Raw history length when this request was sent: what follows it is the live answer. */
  historyLength?: number | undefined;
  /** Live tool block, re-served verbatim. Undefined when the live turn sent none. */
  tools?: ProviderToolDefinition[] | undefined;
  /** Session-frozen template kwargs flag for this run (2-07). */
  enableThinking: boolean;
  /** Session `reasoning_effort` (template input) — re-served so the side call renders the same head. */
  reasoningEffort?: import("./thinking-mode-config.js").ReasoningEffortWire | undefined;
  /** The live turn's sampling row; a thinking side call samples like the turn it extends. */
  sampling?: SamplingParams | undefined;
  /** The live turn's session cache key; a side call routes under its own key derived from it (`sideCallCacheKey`). */
  promptCacheKey?: string | undefined;
  /**
   * Whether the live turn's model, as served, takes image input — the value the
   * vision injection plane uses. Tools read it to decide if an image is attached
   * or stays a path; absent when no turn has resolved it.
   */
  imagesAccepted?: boolean | undefined;
}

export interface WarmSideCallInput {
  /**
   * Whole instruction plus payload for the warm form. Goes into the last user
   * message; length here is cache-neutral.
   */
  brief: string;
  /**
   * Tokens the answer itself needs; the thinking surcharge is added on top.
   * Omit to let the provider default stand (the analyst does — a truncated
   * diagnosis is worse than a long one).
   */
  replyTokens?: number;
  /** Live surface, when one exists. Absent outside a live turn (e.g. cold start). */
  surface?: WarmTurnSurface | undefined;
  /** Isolated fallback, used when there is no warm surface or the model differs. */
  isolated: {
    modelId: string;
    messages: ProviderMessage[];
    /** On: think as the session does (`sessionThinkingOf` the surface); off: no thinking. */
    enableThinking: boolean;
  };
}

export interface WarmSideCallRequest extends SamplingParams {
  model: string;
  messages: ProviderMessage[];
  max_tokens?: number;
  enable_thinking: boolean;
  reasoning_effort?: import("./thinking-mode-config.js").ReasoningEffortWire;
  tools?: ProviderToolDefinition[];
  tool_choice?: "none";
  prompt_cache_key?: string;
}

export interface WarmSideCall {
  /** Spreadable provider request — no extra keys, it goes into the JSON body. */
  request: WarmSideCallRequest;
  /** True when the request reuses the live prefix. For logging and tests. */
  warm: boolean;
}

/**
 * Greedy decoding makes a thinking model loop inside its reasoning (planner
 * replay on Inkling-2-Mini: up to 83 % repeated lines, 16_000 tokens and no
 * answer; none at 1.0), and vendor cards warn against it. A reply that thinks
 * therefore samples like the live turn, or as the server defaults. Without
 * thinking a utility call is an extraction: greedy.
 */
function sideCallSampling(thinking: boolean, live: SamplingParams | undefined): SamplingParams {
  return thinking ? (live ?? {}) : { temperature: 0 };
}

/** The thinking the user set for the session, as its live turn sent it: switch and level. */
export interface SessionThinking {
  enable_thinking: boolean;
  reasoning_effort?: import("./thinking-mode-config.js").ReasoningEffortWire;
}

export function sessionThinkingOf(
  surface: Pick<WarmTurnSurface, "enableThinking" | "reasoningEffort">
): SessionThinking {
  return {
    enable_thinking: surface.enableThinking,
    ...(surface.reasoningEffort ? { reasoning_effort: surface.reasoningEffort } : {})
  };
}

/**
 * Build the provider request for a side call, warm when possible.
 *
 * Callers keep their own prompt wording and their own fallback message list; the
 * decision of WHICH form to send, and the invariants that make the warm form
 * cache-preserving, live here.
 */
export function buildWarmSideCall(input: WarmSideCallInput): WarmSideCall {
  const surface =
    input.surface && input.surface.modelId === input.isolated.modelId ? input.surface : undefined;
  if (!surface) {
    const thinking =
      input.isolated.enableThinking && input.surface
        ? sessionThinkingOf(input.surface)
        : { enable_thinking: input.isolated.enableThinking };
    return {
      warm: false,
      request: {
        model: input.isolated.modelId,
        messages: input.isolated.messages,
        ...(input.replyTokens === undefined ? {} : { max_tokens: input.replyTokens }),
        ...thinking,
        ...sideCallSampling(thinking.enable_thinking, undefined)
      }
    };
  }
  return {
    warm: true,
    request: {
      model: surface.modelId,
      messages: [...surface.livePrefix, { role: "user", content: input.brief }],
      ...(input.replyTokens === undefined
        ? {}
        : {
            max_tokens:
              input.replyTokens +
              (surface.enableThinking ? WARM_SIDE_CALL_THINKING_SURCHARGE_TOKENS : 0)
          }),
      enable_thinking: surface.enableThinking,
      ...sideCallSampling(surface.enableThinking, surface.sampling),
      ...(surface.reasoningEffort ? { reasoning_effort: surface.reasoningEffort } : {}),
      ...(surface.tools?.length ? { tools: surface.tools, tool_choice: "none" as const } : {}),
      ...(surface.promptCacheKey
        ? { prompt_cache_key: sideCallCacheKey(surface.promptCacheKey) }
        : {})
    }
  };
}

/**
 * The routing key of a hosted side call: the chat's key with a fixed suffix. Session-sticky
 * hosted routers move a session to the machine that served its last request, and a side call's
 * request does not open with the chat's bytes, so under the chat's own key it left the next chat
 * turn on a machine without the chat's prefix (OpenCode Go, DeepSeek v4.1 Flash: every
 * `cachedTokens: 0` turn of four research runs followed a digest side call; 19 of 19 turns without
 * one hit the cache). Local servers ignore the key; the side call keeps its own reuse across
 * side calls of the same chat.
 */
export function sideCallCacheKey(chatKey: string): string {
  return `${chatKey}:side`;
}

/**
 * How far an answer may outgrow its caller's allowance. The thinking surcharge is
 * room to reason, not to write: an answer keeps at most the room it had beside a
 * 2_048-token surcharge.
 * @provenance design
 */
const WARM_SIDE_CALL_ANSWER_SLACK_TOKENS = 2_048;

/**
 * Read a side call's reply into `acc`. False when it was cut, and the text is no
 * whole answer: a loop the live turn's repetition detectors see, or an answer
 * past its allowance — a loop of near-identical sentences passes the detectors
 * and would run to the token ceiling.
 */
export async function readSideCallReply(
  chunks: AsyncIterable<ChatCompletionChunk>,
  acc: StreamAccumulator,
  replyTokens: number | undefined
): Promise<boolean> {
  const watch = new StreamHandler("side-call", new AgentEventEmitter(), acc);
  const ceiling =
    replyTokens === undefined ? Infinity : replyTokens + WARM_SIDE_CALL_ANSWER_SLACK_TOKENS;
  let answerTokens = 0;
  for await (const chunk of chunks) {
    if (watch.processChunk(chunk)) return false;
    answerTokens += countTokens(chunk.choices[0]?.delta?.content ?? "");
    // Thinking written into the content channel is bounded by `max_tokens` alone.
    if (answerTokens > ceiling && !/<\/?think/i.test(acc.content)) return false;
  }
  return true;
}

/**
 * True when a reply contains in-band tool-call syntax instead of an answer.
 *
 * `tool_choice: "none"` only blocks the native path. Measured once in a
 * verification run: a bridge reply consisted entirely of a `<tool_call>` blob
 * for `workspace_browser_verify`, and it would have replaced the whole compacted
 * window. Every warm side call re-serves the tool block, so every warm side call
 * can see this — it is a property of the mechanism, not of one caller.
 */
export function looksLikeInBandToolCall(text: string): boolean {
  return hasForeignToolCallMarkup(maskQuotedMarkup(text).text);
}

/** Why a warm-only side call produced no answer. */
export type WarmSideCallFailure = "cold" | "error" | "empty" | "truncated" | "tool_call";

export type WarmSideCallOutcome =
  { ok: true; text: string } | { ok: false; reason: WarmSideCallFailure; detail?: string };

/**
 * Run one side call that is worth sending ONLY as an append-turn on the live
 * prefix (a caller with no cheap cold form): without a live surface nothing is
 * sent. The reply is plain text — an in-band tool call, a reply cut by the token
 * limit and an empty reply are failures, never answers (the tool call's text is
 * the failure's `detail`). Never throws.
 */
export async function runWarmSideCall(
  gateway: Pick<ProviderGateway, "streamChatCompletion">,
  input: { brief: string; replyTokens: number; surface: WarmTurnSurface | undefined },
  signal?: AbortSignal
): Promise<WarmSideCallOutcome> {
  const { surface } = input;
  if (!surface) return { ok: false, reason: "cold" };
  const { request } = buildWarmSideCall({
    brief: input.brief,
    replyTokens: input.replyTokens,
    surface,
    isolated: { modelId: surface.modelId, messages: [], enableThinking: surface.enableThinking }
  });
  const acc = new StreamAccumulator();
  let whole: boolean;
  try {
    const chunks = gateway.streamChatCompletion(request, undefined, signal);
    whole = await readSideCallReply(chunks, acc, input.replyTokens);
  } catch (error) {
    return { ok: false, reason: "error", detail: unknownErrorMessage(error) };
  }
  const text = acc.content.trim();
  if (!text) return { ok: false, reason: "empty" };
  // The reply rides along: a caller whose answer has a tool-call form can still read it.
  if (looksLikeInBandToolCall(text)) return { ok: false, reason: "tool_call", detail: text };
  return whole && !acc.isTruncated ? { ok: true, text } : { ok: false, reason: "truncated" };
}

/**
 * The provider, model and live surface of the conversation an idle fork
 * continues. Pinned when the pass is scheduled: reading them when it runs
 * (after a session switch) would send chat A's history to chat B's provider.
 */
export interface ForkServing {
  gateway: ProviderGateway;
  modelId: string;
  /** Live surface for the warm side-call path. Absent → isolated form. */
  surface?: WarmTurnSurface | undefined;
}
