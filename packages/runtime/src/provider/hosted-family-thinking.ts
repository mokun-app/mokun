/**
 * Hosted model-family thinking dialects — one mechanism for the
 * frontier/open-weight labs that share Chat Completions but not the same
 * thinking JSON. Host allowlists stay in `remote-wire-policy.ts`; OpenAI GPT-5
 * stays in `openai-chat-wire.ts`; this module owns the remaining family
 * transforms so a new Kimi / GLM / MiniMax / Grok / DeepSeek snapshot cannot
 * 400 the wire or silently drop thinking.
 *
 * Classification is version-shaped (K3 vs K2, GLM-5.3 vs 5.2, grok-4.3+),
 * never a per-snapshot allowlist.
 */

import {
  claudeVersion,
  detectHostedThinkingFamily,
  type HostedThinkingFamily
} from "../models/open-model-family-policy.js";

export type HostedReasoningEffort =
  | "none"
  | "minimal"
  | "low"
  | "medium"
  | "high"
  | "xhigh"
  | "max"
  | "default";

/**
 * OpenRouter's unified `reasoning` object for Claude (openrouter.ai/docs
 * reasoning-tokens): `effort` none…max, `enabled` for the
 * default. OpenRouter turns it into Anthropic's thinking budget / effort.
 * Thinking off on a generation that cannot disable it becomes the lowest
 * effort instead of a 400; thinking on drops sampling overrides Anthropic
 * rejects alongside thinking.
 */
function applyClaudeRouterReasoning(
  payload: Record<string, unknown>,
  modelId: string,
  effort: HostedReasoningEffort | undefined,
  enableThinking: boolean
): void {
  const alwaysThinks = (claudeVersion(modelId)?.major ?? 0) >= 5;
  const off = !enableThinking || effort === "none";
  delete payload.thinking;
  if (off) {
    payload.reasoning = alwaysThinks ? { effort: "low" } : { effort: "none" };
  } else if (!effort || effort === "default") {
    payload.reasoning = { enabled: true };
  } else {
    payload.reasoning = { effort: effort === "minimal" && alwaysThinks ? "low" : effort };
  }
  if (!off || alwaysThinks) {
    delete payload.temperature;
    delete payload.top_p;
  }
}

function mapLowHighMax(
  effort: HostedReasoningEffort | undefined,
  enableThinking: boolean,
  offAs?: "omit" | "low"
): HostedReasoningEffort | undefined {
  if (!enableThinking || effort === "none" || effort === "minimal") {
    return offAs === "low" ? "low" : undefined;
  }
  if (!effort || effort === "default") return undefined;
  if (effort === "low") return "low";
  if (effort === "xhigh" || effort === "max") return "max";
  return "high";
}

function mapDeepSeekEffort(
  effort: HostedReasoningEffort | undefined,
  enableThinking: boolean
): { thinkingType?: "enabled" | "disabled"; effort?: "low" | "high" | "max" } {
  if (!enableThinking || effort === "none" || effort === "minimal") {
    return { thinkingType: "disabled" };
  }
  if (!effort) return {};
  if (effort === "low") return { thinkingType: "enabled", effort: "low" };
  if (effort === "xhigh" || effort === "max") return { thinkingType: "enabled", effort: "max" };
  return { thinkingType: "enabled", effort: "high" };
}

function applyOpenRouterReasoning(
  payload: Record<string, unknown>,
  effort: HostedReasoningEffort | undefined,
  enabled: boolean
): void {
  delete payload.thinking;
  if (!enabled) {
    payload.reasoning = { effort: "none" };
    return;
  }
  // Empty object ≡ OpenRouter include_reasoning: still return the channel
  // when the family has no graded effort this turn.
  payload.reasoning = effort ? { effort } : {};
}

function setThinking(
  payload: Record<string, unknown>,
  allowThinkingField: boolean,
  thinking: Record<string, unknown>
): void {
  if (!allowThinkingField) return;
  payload.thinking = thinking;
}

/**
 * Mutate a hosted Chat Completions body for the active model family.
 * Returns the `reasoning_effort` value that should go on the wire, or
 * undefined to omit the field (effort may live on `thinking` / `reasoning`).
 *
 * Local catalog `disableReasoningRequestMode: "omit"` must not silence these
 * hosted dialects — llama.cpp rejecting the field is a different host.
 */
export function applyHostedFamilyThinking(args: {
  payload: Record<string, unknown>;
  modelId: string;
  reasoningEffort?: HostedReasoningEffort;
  enableThinking: boolean;
  allowThinkingField: boolean;
  allowReasoningObject: boolean;
  useOpenRouterReasoning: boolean;
}): HostedReasoningEffort | undefined {
  const family = detectHostedThinkingFamily(args.modelId);
  if (family === "other") return undefined;

  const { payload, reasoningEffort, enableThinking } = args;

  if (family === "claude") {
    // Only a router's `reasoning` object speaks for Claude here; native
    // Anthropic has its own gateway, other hosts keep their effort path.
    if (!args.useOpenRouterReasoning || !args.allowReasoningObject) return undefined;
    applyClaudeRouterReasoning(payload, args.modelId, reasoningEffort, enableThinking);
    return undefined;
  }

  if (family === "deepseek") {
    const mapped = mapDeepSeekEffort(reasoningEffort, enableThinking);
    if (args.useOpenRouterReasoning && args.allowReasoningObject) {
      delete payload.thinking;
      if (mapped.thinkingType === "disabled") {
        payload.reasoning = { effort: "none" };
        return undefined;
      }
      if (mapped.effort) {
        payload.reasoning = { effort: mapped.effort };
        delete payload.temperature;
        delete payload.top_p;
        delete payload.presence_penalty;
        delete payload.frequency_penalty;
        delete payload.stop;
      } else if (enableThinking) {
        // Thinking on, no graded effort — still ask OpenRouter to include
        // the reasoning channel (omit = host default; exclude would hide it).
        payload.reasoning = {};
      }
      return undefined;
    }
    if (mapped.thinkingType)
      setThinking(payload, args.allowThinkingField, { type: mapped.thinkingType });
    if (mapped.thinkingType === "enabled") {
      delete payload.temperature;
      delete payload.top_p;
      delete payload.presence_penalty;
      delete payload.frequency_penalty;
      delete payload.stop;
    }
    return mapped.thinkingType === "enabled" ? mapped.effort : undefined;
  }

  if (family === "kimi-k3") {
    // Always-on. Official vocab is low|high|max (default max). none/minimal → low.
    const effort =
      mapLowHighMax(reasoningEffort, true, "low") ?? (enableThinking ? undefined : "low");
    const wireEffort = effort ?? (enableThinking ? undefined : "low");
    if (args.useOpenRouterReasoning && args.allowReasoningObject) {
      applyOpenRouterReasoning(payload, wireEffort, true);
      return undefined;
    }
    return wireEffort;
  }

  if (family === "kimi-k2") {
    // K2.x uses thinking:{type}; reasoning_effort is rejected.
    if (args.useOpenRouterReasoning && args.allowReasoningObject) {
      applyOpenRouterReasoning(payload, enableThinking ? "high" : "none", enableThinking);
      return undefined;
    }
    setThinking(payload, args.allowThinkingField, {
      type: enableThinking ? "enabled" : "disabled"
    });
    return undefined;
  }

  if (family === "glm-forced") {
    // GLM-5.3 / 4.7: thinking.type disabled → 400. Off maps to effort low.
    const effort =
      mapLowHighMax(reasoningEffort, true, "low") ?? (enableThinking ? undefined : "low");
    setThinking(payload, args.allowThinkingField, { type: "enabled" });
    if (args.useOpenRouterReasoning && args.allowReasoningObject) {
      applyOpenRouterReasoning(payload, effort ?? "low", true);
      return undefined;
    }
    return effort ?? (enableThinking ? undefined : "low");
  }

  if (family === "glm-toggle") {
    if (!enableThinking || reasoningEffort === "none" || reasoningEffort === "minimal") {
      setThinking(payload, args.allowThinkingField, { type: "disabled" });
      if (args.useOpenRouterReasoning && args.allowReasoningObject) {
        applyOpenRouterReasoning(payload, "none", false);
        return undefined;
      }
      return undefined;
    }
    setThinking(payload, args.allowThinkingField, { type: "enabled" });
    const effort = mapLowHighMax(reasoningEffort, true);
    if (args.useOpenRouterReasoning && args.allowReasoningObject) {
      applyOpenRouterReasoning(payload, effort, true);
      return undefined;
    }
    return effort;
  }

  if (family === "minimax-m3") {
    const on = enableThinking && reasoningEffort !== "none" && reasoningEffort !== "minimal";
    setThinking(payload, args.allowThinkingField, { type: on ? "adaptive" : "disabled" });
    if (args.allowThinkingField) payload.reasoning_split = true;
    if (args.useOpenRouterReasoning && args.allowReasoningObject) {
      applyOpenRouterReasoning(payload, on ? "high" : "none", on);
      return undefined;
    }
    return undefined;
  }

  if (family === "minimax-m2") {
    // M2.x cannot disable; disabled is accepted but ignored. Don't send it.
    setThinking(payload, args.allowThinkingField, { type: "enabled" });
    if (args.allowThinkingField) payload.reasoning_split = true;
    return undefined;
  }

  if (family === "grok-effort") {
    if (!reasoningEffort) return undefined;
    if (reasoningEffort === "minimal") return "none";
    if (reasoningEffort === "xhigh" || reasoningEffort === "max" || reasoningEffort === "default") {
      return "high";
    }
    if (
      reasoningEffort === "none" ||
      reasoningEffort === "low" ||
      reasoningEffort === "medium" ||
      reasoningEffort === "high"
    ) {
      return reasoningEffort;
    }
    return "high";
  }

  return undefined;
}

/**
 * True when the family's dialect replaced `reasoning_effort` this request.
 * Claude owns it only behind a router's `reasoning` object.
 */
export function hostedFamilyOwnsEffort(
  family: HostedThinkingFamily,
  routerReasoning = false
): boolean {
  if (family === "claude") return routerReasoning;
  return family !== "other";
}
