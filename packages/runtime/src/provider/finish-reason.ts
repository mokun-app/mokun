/**
 * One owner for "why did the model stop" across the native wires. Every
 * provider reason lands on the Chat Completions vocabulary the orchestrator
 * reads (`length` arms the truncation gates, `tool_calls` runs tools); a
 * reason with no Chat equivalent keeps its native name in `stop_reason`.
 */

export type ChatFinishReason = "stop" | "length" | "tool_calls" | "content_filter";

export interface MappedFinish {
  finishReason: ChatFinishReason;
  /** Native reason when it carries more than the mapped one. */
  stopReason?: string;
}

/** The finishing choice fields for a mapped reason. */
export function finishChoiceFields(mapped: MappedFinish): {
  finish_reason: ChatFinishReason;
  stop_reason?: string;
} {
  return {
    finish_reason: mapped.finishReason,
    ...(mapped.stopReason ? { stop_reason: mapped.stopReason } : {})
  };
}

/**
 * Anthropic `stop_reason`. An output cap or context overflow ends the turn
 * mid-content, so it wins over a tool block (which may be cut short). An
 * absent reason (proxies that omit it) falls back to the tool blocks seen.
 * `pause_turn` is a server-tool pause the harness does not resume: it ends
 * the turn as `stop` and keeps the native name.
 */
export function mapAnthropicStopReason(stopReason: unknown, sawToolCalls: boolean): MappedFinish {
  switch (stopReason) {
    case "max_tokens":
    case "model_context_window_exceeded":
      return { finishReason: "length", stopReason };
    case "tool_use":
      return { finishReason: "tool_calls" };
    case "refusal":
      return { finishReason: "content_filter", stopReason };
    case "pause_turn":
      return { finishReason: "stop", stopReason };
    case undefined:
    case null:
      return { finishReason: sawToolCalls ? "tool_calls" : "stop" };
    default:
      return { finishReason: "stop" };
  }
}

const GEMINI_BLOCKED_REASONS = new Set([
  "SAFETY",
  "RECITATION",
  "LANGUAGE",
  "BLOCKLIST",
  "PROHIBITED_CONTENT",
  "SPII",
  "IMAGE_SAFETY",
  "IMAGE_PROHIBITED_CONTENT",
  "IMAGE_RECITATION"
]);

/**
 * Gemini candidate `finishReason`. Function calls arrive whole, so a call
 * wins over `MAX_TOKENS`. A malformed or unexpected call ends the turn as
 * `stop` with the native name kept.
 */
export function mapGeminiFinishReason(finishReason: unknown, callCount: number): MappedFinish {
  if (callCount > 0) return { finishReason: "tool_calls" };
  if (finishReason === "MAX_TOKENS") return { finishReason: "length" };
  if (typeof finishReason !== "string") return { finishReason: "stop" };
  if (GEMINI_BLOCKED_REASONS.has(finishReason)) {
    return { finishReason: "content_filter", stopReason: finishReason };
  }
  if (finishReason === "STOP" || finishReason === "FINISH_REASON_UNSPECIFIED") {
    return { finishReason: "stop" };
  }
  return { finishReason: "stop", stopReason: finishReason };
}

/**
 * OpenAI Responses terminal state: `status: "incomplete"` (or the stream's
 * `response.incomplete`) with `incomplete_details.reason` of
 * `max_output_tokens` / `content_filter`.
 */
export function mapResponsesTerminal(
  incomplete: boolean,
  incompleteDetails: unknown,
  sawToolCalls: boolean
): MappedFinish {
  if (!incomplete) return { finishReason: sawToolCalls ? "tool_calls" : "stop" };
  const reason =
    incompleteDetails && typeof incompleteDetails === "object"
      ? (incompleteDetails as Record<string, unknown>).reason
      : undefined;
  return reason === "content_filter"
    ? { finishReason: "content_filter", stopReason: reason }
    : {
        finishReason: "length",
        ...(typeof reason === "string" && reason ? { stopReason: reason } : {})
      };
}
