/**
 * Anthropic Messages thinking dialect — extended (budget_tokens) vs adaptive
 * (Claude 4.6+ / Claude 5 / Fable / Mythos). Sending the wrong shape 400s the
 * turn; this is the same class as hosted Chat Completions family dialects.
 *
 * Spec:
 * - 4.5 and earlier: `thinking: { type: "enabled", budget_tokens }` only
 * - 4.6+: prefer `thinking: { type: "adaptive" }` + `output_config.effort`
 * - 4.7+ / Claude 5 / Fable / Mythos: `type: "enabled"` + budget → 400
 * - Fable / Mythos: always-on; `type: "disabled"` → 400; forced tool_choice → 400
 *
 * Preserved thinking (platform.claude.com/docs/en/build-with-claude/preserved-thinking):
 * - Fable 5.1+ binds every thinking block's signature to the byte-identical
 *   prefix before it; new accounts get a 400 on mismatch. `block_binding`
 *   (beta `ANTHROPIC_THINKING_BINDING_BETA`) with `drop_block` makes the
 *   API drop a stale block instead. Earlier models accept the object and skip
 *   the prefix check, so one body works across models.
 * - Mid-conversation `role: "system"` messages (append-only steering instead of
 *   rewriting top-level system): Fable 5+, Mythos 5+, Opus 4.8+ — not Sonnet 5
 *   (platform.claude.com/docs/en/build-with-claude/mid-conversation-system-messages).
 */

import type { ProviderSystemPlacement } from "./openai-provider-types.js";
import { anthropicModelShape } from "../models/open-model-family-policy.js";

/** Beta header that enables `thinking.block_binding`. Sending the field without it 400s. */
export const ANTHROPIC_THINKING_BINDING_BETA = "thinking-binding-controls-2026-08-01";

export type AnthropicThinkingMode = "extended" | "adaptive" | "adaptive-always-on";

export interface AnthropicThinkingContract {
  mode: AnthropicThinkingMode;
  /** `tool_choice: any` 400s (Fable 5.1 / Mythos). */
  forbidForcedTools: boolean;
  /** Non-default temperature/top_p 400 on Fable 5.1. */
  omitSampling: boolean;
  /**
   * Catalog seed for mid-history system rows. `leading_or_interleaved` keeps
   * them in place as `role: "system"`; `leading_only` folds them into the
   * user turn. A live rejection still escalates via system-placement-capability.
   */
  systemPlacement: ProviderSystemPlacement;
  /** A request whose last message is an assistant turn (prefill) 400s on adaptive-thinking models. */
  acceptsAssistantPrefill: boolean;
}

export function resolveAnthropicThinkingContract(modelId: string): AnthropicThinkingContract {
  const shape = anthropicModelShape(modelId);
  const systemPlacement: ProviderSystemPlacement = shape.interleavedSystem
    ? "leading_or_interleaved"
    : "leading_only";
  if (shape.alwaysOnThinking) {
    return {
      mode: "adaptive-always-on",
      forbidForcedTools: true,
      omitSampling: true,
      systemPlacement,
      acceptsAssistantPrefill: false
    };
  }
  return {
    mode: shape.adaptiveThinking ? "adaptive" : "extended",
    forbidForcedTools: false,
    omitSampling: false,
    systemPlacement,
    acceptsAssistantPrefill: !shape.adaptiveThinking
  };
}

export type AnthropicThinkingBody = {
  thinking?: {
    type: "enabled" | "disabled" | "adaptive";
    budget_tokens?: number;
    display?: string;
    block_binding?: { prefix_mismatch_behavior: "error" | "drop_block" };
  };
  output_config?: { effort: "low" | "high" | "max" };
  temperature?: number;
};

function mapAnthropicEffort(reasoningEffort?: string): "low" | "high" | "max" | undefined {
  if (!reasoningEffort || reasoningEffort === "default" || reasoningEffort === "auto") {
    return undefined;
  }
  if (reasoningEffort === "none" || reasoningEffort === "minimal" || reasoningEffort === "low") {
    return "low";
  }
  if (reasoningEffort === "xhigh" || reasoningEffort === "max") return "max";
  return "high";
}

/**
 * Any request that runs thinking asks the API to drop a block whose prefix
 * binding does not hold (a fold epoch, compaction, or a request-only tail
 * the model saw last turn) instead of failing the whole turn — a stale block
 * is lost reasoning continuity, never a dead run.
 */
function withBlockBinding(body: AnthropicThinkingBody): AnthropicThinkingBody {
  if (!body.thinking || body.thinking.type === "disabled") return body;
  return {
    ...body,
    thinking: { ...body.thinking, block_binding: { prefix_mismatch_behavior: "drop_block" } }
  };
}

export function buildAnthropicThinking(args: {
  modelId: string;
  enableThinking?: boolean;
  thinkingBudget?: number;
  reasoningEffort?: string;
  maxTokens: number;
}): AnthropicThinkingBody {
  return withBlockBinding(buildAnthropicThinkingBody(args));
}

function buildAnthropicThinkingBody(args: {
  modelId: string;
  enableThinking?: boolean;
  thinkingBudget?: number;
  reasoningEffort?: string;
  maxTokens: number;
}): AnthropicThinkingBody {
  const contract = resolveAnthropicThinkingContract(args.modelId);
  const effort = mapAnthropicEffort(args.reasoningEffort);

  if (contract.mode === "adaptive-always-on") {
    const body: AnthropicThinkingBody = {
      thinking: { type: "adaptive", display: "summarized" }
    };
    if (effort) body.output_config = { effort };
    return body;
  }

  if (contract.mode === "adaptive") {
    if (args.enableThinking === false) {
      return { thinking: { type: "disabled" } };
    }
    const body: AnthropicThinkingBody = {
      thinking: { type: "adaptive", display: "summarized" }
    };
    if (effort) body.output_config = { effort };
    return body;
  }

  if (args.enableThinking === false) {
    return { thinking: { type: "disabled" } };
  }
  if (args.enableThinking === true || (args.thinkingBudget ?? 0) > 0) {
    // The API rejects `budget_tokens` below 1,024 and requires it below `max_tokens`.
    const budget = Math.max(
      1024,
      Math.min(args.thinkingBudget ?? 16_384, Math.max(1024, args.maxTokens - 1), 31_999)
    );
    return { thinking: { type: "enabled", budget_tokens: budget } };
  }
  return {};
}
