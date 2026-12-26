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

import { hasForeignToolCallMarkup } from "../dialect/foreign-markup.js";
import { maskQuotedMarkup } from "../dialect/quoted-markup.js";
import type {
  ProviderMessage,
  ProviderToolDefinition
} from "../../provider/openai-compatible-gateway.js";
import { sideCallCacheKey } from "../../provider/host-cache-policy.js";
import type { SamplingParams } from "../../models/sampling-policy.js";
import type { WarmTurnSurface } from "../../provider/warm-turn-surface.js";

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
  reasoning_effort?: import("../../provider/openai-provider-types.js").ReasoningEffortWire;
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
  reasoning_effort?: import("../../provider/openai-provider-types.js").ReasoningEffortWire;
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

export type { WarmTurnSurface };
