/**
 * Gemini thinking dialect — `generationConfig.thinkingConfig` from the
 * session's thinking setting (the request's `enable_thinking` /
 * `reasoning_effort` / `thinking_budget`, resolved upstream by the one
 * thinking owner). Version-shaped, never a snapshot allowlist:
 *
 * - Gemini 3+: `thinkingLevel`. Pro accepts `low` / `high` and cannot turn
 *   thinking off; Flash also accepts `minimal` / `medium`.
 *   (ai.google.dev/gemini-api/docs/thinking)
 * - Gemini 2.5: `thinkingBudget` tokens; `0` disables on Flash / Flash-Lite,
 *   Pro has a 128-token floor; `-1` (omitted here) is dynamic.
 * - Earlier / non-thinking ids (Gemini 2.0, Gemma): no thinkingConfig.
 *
 * `includeThoughts` asks for thought summaries — the semantic projection
 * shown as reasoning; the signatures ride on parts either way.
 */

import { geminiModelShape, type GeminiModelShape } from "../models/open-model-family-policy.js";
import type { ChatCompletionRequest } from "./openai-provider-types.js";

export interface GeminiThinkingConfig {
  includeThoughts?: boolean;
  thinkingLevel?: "minimal" | "low" | "medium" | "high";
  thinkingBudget?: number;
}

type Effort = NonNullable<ChatCompletionRequest["reasoning_effort"]>;

function thinkingOff(args: { enableThinking?: boolean; reasoningEffort?: Effort }): boolean {
  return (
    args.enableThinking === false ||
    args.reasoningEffort === "none" ||
    args.reasoningEffort === "minimal"
  );
}

function levelFor(shape: GeminiModelShape, effort: Effort | undefined, off: boolean) {
  const flash = shape.tier !== "pro";
  if (off) return flash ? "minimal" : "low";
  switch (effort) {
    case "low":
      return "low";
    case "medium":
      return flash ? "medium" : "high";
    case "high":
    case "xhigh":
    case "max":
      return "high";
    default:
      return undefined;
  }
}

function budgetFor(
  shape: GeminiModelShape,
  effort: Effort | undefined,
  off: boolean,
  explicit: number | undefined
): number | undefined {
  const pro = shape.tier === "pro";
  // Gemini 2.5 `thinkingBudget` ranges: Pro 128–32768 (cannot be switched off), Flash 0–24576.
  const ceiling = pro ? 32_768 : 24_576;
  const floor = pro ? 128 : 0;
  if (off) return floor;
  if (typeof explicit === "number" && Number.isFinite(explicit) && explicit >= 0) {
    return Math.max(floor, Math.min(ceiling, Math.floor(explicit)));
  }
  switch (effort) {
    case "low":
      return 1_024;
    case "medium":
      return 8_192;
    case "high":
      return 24_576;
    case "xhigh":
    case "max":
      return ceiling;
    default:
      return undefined;
  }
}

export function buildGeminiThinkingConfig(args: {
  modelId: string;
  enableThinking?: boolean;
  reasoningEffort?: Effort;
  thinkingBudget?: number;
}): GeminiThinkingConfig | undefined {
  const shape = geminiModelShape(args.modelId);
  if (shape.generation === undefined || shape.generation < 2.5) return undefined;
  const off = thinkingOff(args);
  const config: GeminiThinkingConfig = { includeThoughts: !off };
  if (shape.generation >= 3) {
    const level = levelFor(shape, args.reasoningEffort, off);
    if (level) config.thinkingLevel = level;
  } else {
    const budget = budgetFor(shape, args.reasoningEffort, off, args.thinkingBudget);
    if (budget !== undefined) config.thinkingBudget = budget;
  }
  return config;
}
