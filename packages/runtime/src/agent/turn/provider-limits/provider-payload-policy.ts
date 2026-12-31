import type {
  MessageContent,
  ProviderMessage,
  ProviderToolDefinition
} from "../../../provider/openai-compatible-gateway.js";
import type { ModelRuntimeProfile } from "../../../models/model-runtime-profile.js";
import { countTokensMemo } from "../../../utils/tokenizer.js";
import { serializeToolSpecs } from "../../../tools/wire-tool-specs.js";
import { getTokenEstimateUndercount } from "../../../models/token-calibration.js";
import { DEFAULT_MAX_CONTEXT_TOKENS } from "../../../models/context-window-discovery.js";
import {
  applyLearnedContextLimitToBudget,
  getLearnedProviderContextLimit,
  type ProviderContextBreakdown
} from "../history/prompt-compaction-policy.js";
import { getLearnedProviderOutputCap, hostedOutputAllowance } from "./provider-output-cap.js";

export const MIN_PROMPT_BUDGET_TOKENS = 8_192;

/** Share of the profile's recommended prompt budget used when no live window is known (5 % headroom). */
const PROFILE_PROMPT_BUDGET_SHARE = 0.95; // @provenance design

/** Share of the pre-discovery window a completion may ask for while the live window is unknown. */
const PRE_DISCOVERY_COMPLETION_WINDOW_SHARE = 0.5;

/**
 * The window to assume before the live window is discovered: the profile's
 * window capped at `DEFAULT_MAX_CONTEXT_TOKENS` (typical local n_ctx). Without
 * an endpoint declaration the profile carries a catalog architecture maximum
 * (262k for Qwen rows), not what a server loaded — sizing against it before
 * discovery overcommits the window and wipes the KV cache.
 */
export function resolvePreDiscoveryContextTokens(modelProfile: ModelRuntimeProfile): number {
  return Math.min(modelProfile.maxContextTokens, DEFAULT_MAX_CONTEXT_TOKENS);
}

/** The profile's prompt budget scaled onto the pre-discovery window (same prompt/window ratio). */
function preDiscoveryPromptTokens(modelProfile: ModelRuntimeProfile): number {
  const window = resolvePreDiscoveryContextTokens(modelProfile);
  const scale = Math.min(1, window / Math.max(1, modelProfile.maxContextTokens));
  return Math.floor(modelProfile.recommendedMaxPromptTokens * scale);
}

export function resolveEffectivePromptBudget(
  modelProfile: ModelRuntimeProfile,
  configuredMaxPromptTokens?: number,
  /** Keys the learned live n_ctx so one model's overflow cannot cap another. */
  modelId?: string
): number {
  const profileBudget = Math.floor(
    preDiscoveryPromptTokens(modelProfile) * PROFILE_PROMPT_BUDGET_SHARE
  );
  const configured =
    typeof configuredMaxPromptTokens === "number" && Number.isFinite(configuredMaxPromptTokens)
      ? Math.floor(configuredMaxPromptTokens)
      : undefined;
  // A configured value is authoritative when it comes from the live serving
  // window or the explicit manual setting. The static profile is only the
  // fallback for callers that have no configured context information.
  const rawBudget = configured ?? profileBudget;
  // Floor only when we have no configured/live budget — never force 8k into a
  // smaller discovered window (tiny local models / tests).
  const floored =
    configured !== undefined
      ? Math.max(1_024, rawBudget)
      : Math.max(MIN_PROMPT_BUDGET_TOKENS, rawBudget);
  return applyLearnedContextLimitToBudget(floored, modelId);
}

/**
 * Completion cap a thinking turn starts from, in every mode: one turn may
 * think, then call a tool or write a whole file, all inside one `max_tokens`
 * (Splash and llama.cpp share it between reasoning and output); a long think
 * (~50k chars) can precede a small create. The window clamp in
 * `resolveCompletionBudget` keeps the cap inside the served context.
 */
export const THINKING_TURN_MIN_COMPLETION_TOKENS = 32_768; // @provenance design

/**
 * The completion cap a turn asks for before the window clamp. A turn that
 * offers tools may answer or act, so it gets the larger of the profile's two
 * budgets — a cap, not a reservation: a model that is cut mid-write loses the
 * write, one that stops early costs nothing.
 */
export function resolveDesiredTurnMaxTokens(args: {
  modelProfile: Pick<
    ModelRuntimeProfile,
    "toolLoopMaxTokens" | "finalMaxTokens" | "outputTokenLimit"
  >;
  offersTools: boolean;
  thinking: boolean;
  /** Who serves the model; a hosted API may be asked for the model's own limit. */
  serving?: Parameters<typeof hostedOutputAllowance>[1];
}): number {
  const { modelProfile } = args;
  const base = args.offersTools
    ? Math.max(modelProfile.toolLoopMaxTokens, modelProfile.finalMaxTokens)
    : modelProfile.finalMaxTokens;
  const limit = modelProfile.outputTokenLimit;
  const desired = Math.max(
    base,
    args.thinking ? THINKING_TURN_MIN_COMPLETION_TOKENS : 0,
    hostedOutputAllowance(limit, args.serving)
  );
  return limit !== undefined && limit > 0 ? Math.min(desired, limit) : desired;
}

/** Never leave the completion budget below this — a 1-token reply is useless. */
const MIN_COMPLETION_TOKENS = 1_024; // @provenance design
/**
 * Flat slack between prompt + completion and the served window: template and
 * control tokens the estimate never sees. The estimate's own error is not flat
 * — it scales with the prompt — and rides on top as the measured undercount
 * (`getTokenEstimateUndercount`).
 */
const COMPLETION_HEADROOM_TOKENS = 2_048; // @provenance design

function completionHeadroomTokens(promptTokens: number, modelId: string | undefined): number {
  const undercount = modelId ? getTokenEstimateUndercount(modelId) : 0;
  return COMPLETION_HEADROOM_TOKENS + Math.ceil(Math.max(0, promptTokens) * undercount);
}

/**
 * How many completion tokens may actually be requested.
 *
 * The prompt half of the envelope honours the user's configured window
 * (`resolveEffectivePromptBudget`); the completion half must too, not just
 * `modelProfile.maxContextTokens` — what the architecture supports, not what
 * the server loaded. On a model whose profile says 262k while LM Studio loaded
 * 122,880, that would produce `prompt + 65,536` against a 122,880 window. The
 * server answers that with a context shift or a rejection, and both throw away
 * the KV cache — the "why is it re-prefilling every turn" symptom.
 *
 * `servedContextTokens` is the authority when known: the request must fit in the
 * window that actually exists.
 */
export function resolveCompletionBudget(args: {
  desiredMaxTokens: number;
  modelProfile: ModelRuntimeProfile;
  promptTokens: number;
  servedContextTokens?: number | undefined;
  /** Keys the learned live n_ctx so one model's 400 cannot cap another. */
  modelId?: string | undefined;
}): number {
  const { modelProfile, promptTokens, servedContextTokens, modelId } = args;
  // The provider's stated completion ceiling for this model, once it rejected one.
  const learnedOutputCap = getLearnedProviderOutputCap(modelId);
  const desiredMaxTokens =
    learnedOutputCap === undefined
      ? args.desiredMaxTokens
      : Math.min(args.desiredMaxTokens, learnedOutputCap);
  const served =
    typeof servedContextTokens === "number" && Number.isFinite(servedContextTokens)
      ? Math.floor(servedContextTokens)
      : undefined;
  // The window that actually exists: serving discovery when it answered, the
  // learned live n_ctx from a 400 when discovery over-reported (catalog 262k
  // vs a 160k server), whichever is smaller when both are known.
  const learned = getLearnedProviderContextLimit(modelId);
  const window =
    served !== undefined && learned !== undefined ? Math.min(served, learned) : (served ?? learned);
  const architectureCeiling =
    window ??
    Math.floor(
      resolvePreDiscoveryContextTokens(modelProfile) * PRE_DISCOVERY_COMPLETION_WINDOW_SHARE
    );
  let budget = Math.min(desiredMaxTokens, architectureCeiling);
  if (window && window > 0) {
    const remaining =
      window -
      Math.max(0, Math.floor(promptTokens)) -
      completionHeadroomTokens(promptTokens, modelId);
    budget = Math.min(budget, remaining);
    // Only enforce the useful-reply floor when the window still has room for it.
    if (remaining >= MIN_COMPLETION_TOKENS) {
      return Math.max(MIN_COMPLETION_TOKENS, budget);
    }
    // A prompt that fills the window gets the smallest request a provider accepts
    // (`max_tokens: 0` is a 400 of its own, not a context overflow). Below
    // `MIN_COMPLETION_TOKENS` the request must not go out as sized: assemble
    // compacts first and the provider phase stops blocked when that frees
    // nothing (`hasUsefulCompletionRoom`).
    return Math.max(1, remaining);
  }
  return Math.max(MIN_COMPLETION_TOKENS, budget);
}

/**
 * Granularity a needed window is rounded up to, so the number named to the
 * user is one they can type into a server's context setting (a power-of-two
 * multiple, as local context sizes are).
 * @provenance design
 */
const WINDOW_STEP_TOKENS = 1_024;

/**
 * Whether the fixed part of a request (system prompt, tool block, the new user
 * message — what no compaction removes) fits the window the model serves, with
 * the prompt budget and a useful reply both honoured. When it does not,
 * `neededWindowTokens` is the smallest window that would hold it.
 */
export function judgeFixedRequestFit(args: {
  floorTokens: number;
  windowTokens: number;
  promptBudgetTokens: number;
  modelId?: string | undefined;
}): { fits: true } | { fits: false; neededWindowTokens: number } {
  const { floorTokens, windowTokens, promptBudgetTokens, modelId } = args;
  const reply = MIN_COMPLETION_TOKENS + completionHeadroomTokens(floorTokens, modelId);
  if (floorTokens <= promptBudgetTokens && floorTokens + reply <= windowTokens) {
    return { fits: true };
  }
  return { fits: false, neededWindowTokens: neededWindowTokens(args) };
}

/**
 * The smallest window (rounded up to what a server setting takes) that holds
 * `floorTokens` under the same share of prompt budget to window and still
 * leaves a useful reply — the number named to a user whose model is too small.
 */
export function neededWindowTokens(args: {
  floorTokens: number;
  windowTokens: number;
  promptBudgetTokens: number;
  modelId?: string | undefined;
}): number {
  const { floorTokens, windowTokens, promptBudgetTokens, modelId } = args;
  const reply = MIN_COMPLETION_TOKENS + completionHeadroomTokens(floorTokens, modelId);
  // The prompt budget is a fixed share of the window, so it scales with it.
  const share = Math.min(1, promptBudgetTokens / Math.max(1, windowTokens));
  const needed = Math.max(Math.ceil(floorTokens / Math.max(share, 0.05)), floorTokens + reply);
  return Math.ceil(needed / WINDOW_STEP_TOKENS) * WINDOW_STEP_TOKENS;
}

/**
 * The tokens one tool result may add to the next request: what the prompt
 * budget has left after the request this turn sent, the reply it produced and
 * a useful reply to the next turn, shared between the batch's results. Window-
 * proportional limits ignore a large fixed part (system prompt, tool block);
 * this is the room that is actually left. Zero when nothing is left.
 */
export function toolResultRoomTokens(args: {
  promptBudgetTokens: number;
  promptTokens: number;
  completionTokens: number;
  resultCount: number;
  modelId?: string | undefined;
}): number {
  const used = Math.max(0, args.promptTokens) + Math.max(0, args.completionTokens);
  const reply = MIN_COMPLETION_TOKENS + completionHeadroomTokens(used, args.modelId);
  return Math.max(
    0,
    Math.floor((args.promptBudgetTokens - used - reply) / Math.max(1, args.resultCount))
  );
}

/** False when {@link resolveCompletionBudget} found no room for a useful reply. */
export function hasUsefulCompletionRoom(completionTokens: number): boolean {
  return completionTokens >= MIN_COMPLETION_TOKENS;
}

/**
 * The completion a retry may ask for after a "prompt + max_tokens > window"
 * rejection, or undefined when shrinking cannot help: the prompt the server
 * counted leaves no useful room (that one needs a compaction) or the request
 * already asked for no more than fits.
 */
export function planCompletionShrinkRetry(args: {
  breakdown: ProviderContextBreakdown;
  modelProfile: ModelRuntimeProfile;
  modelId?: string | undefined;
}): number | undefined {
  const { breakdown, modelProfile, modelId } = args;
  const budget = resolveCompletionBudget({
    desiredMaxTokens: breakdown.maxTokens,
    modelProfile,
    promptTokens: breakdown.promptTokens,
    servedContextTokens: breakdown.windowTokens,
    modelId
  });
  return hasUsefulCompletionRoom(budget) && budget < breakdown.maxTokens ? budget : undefined;
}

/**
 * The completion a retry may ask for after a provider rejected the requested
 * size as above the model's output ceiling, or undefined when no retry helps:
 * the request already asked for no more than the ceiling.
 */
export function planOutputCapRetry(args: {
  outputCapTokens: number;
  requestedMaxTokens: number;
}): number | undefined {
  const { outputCapTokens, requestedMaxTokens } = args;
  const cap = Math.floor(outputCapTokens);
  return hasUsefulCompletionRoom(cap) && cap < requestedMaxTokens ? cap : undefined;
}

function estimateToolSpecTokens(toolSpecs: ProviderToolDefinition[] | undefined): number {
  if (!toolSpecs?.length) return 0;
  return countTokensMemo(serializeToolSpecs(toolSpecs));
}

// Vision models derive image tokens from PIXELS (after their own downscaling),
// never from the base64 payload length. Pixel dimensions are not available at
// this layer (content blocks only carry the data URI), so images are charged a
// flat estimate in the same ballpark as image-payload-builder's megapixel
// formula for a typical photo. Running the base64 through the text tokenizer
// instead over-counted a 1.3MB photo as ~400k "tokens", which force-compacted
// the entire history on every image turn.
export const IMAGE_BLOCK_TOKEN_ESTIMATE = 1_500; // @provenance design
/**
 * Char stand-in for the flat image token charge so calibration stays paired.
 * @provenance derived
 */
export const IMAGE_BLOCK_CHAR_ESTIMATE = IMAGE_BLOCK_TOKEN_ESTIMATE * 4;

export function splitContentForEstimation(content: string | MessageContent[] | undefined): {
  text: string;
  imageBlocks: number;
} {
  if (typeof content === "string") return { text: content, imageBlocks: 0 };
  if (!Array.isArray(content)) return { text: "", imageBlocks: 0 };
  let text = "";
  let imageBlocks = 0;
  for (const block of content) {
    if (block.type === "text") {
      text += `${block.text}\n`;
    } else if (block.type === "image_url") {
      imageBlocks++;
    }
  }
  return { text, imageBlocks };
}

/** The text {@link estimateMessageTokens} / {@link estimatePromptChars} measure for one message. */
function messageEstimationText(message: ProviderMessage): { text: string; imageBlocks: number } {
  const { text, imageBlocks } = splitContentForEstimation(message.content);
  const toolCalls =
    "tool_calls" in message && message.tool_calls ? JSON.stringify(message.tool_calls) : "";
  const toolCallId =
    "tool_call_id" in message && message.tool_call_id ? String(message.tool_call_id) : "";
  // reasoning_content is re-sent on thinking sessions and must drive the
  // compaction gate.
  const reasoning = message.reasoning_content ?? "";
  return {
    text: `${message.role}\n${text}\n${toolCalls}\n${toolCallId}\n${reasoning}`,
    imageBlocks
  };
}

/**
 * Token estimate of one provider message — the single per-message owner for
 * the prompt-budget gate and history compaction. Counts are memoized by
 * content, so an unchanged history message is tokenized once, not once per
 * tool-loop turn. Images get the flat charge, never their base64.
 */
export function estimateMessageTokens(message: ProviderMessage): number {
  const { text, imageBlocks } = messageEstimationText(message);
  return countTokensMemo(text) + imageBlocks * IMAGE_BLOCK_TOKEN_ESTIMATE;
}

/**
 * Char size of one provider message in the domain the chars-per-token
 * calibration is learned on — the per-message owner for every char threshold
 * ({@link estimatePromptChars}). Images get the flat stand-in,
 * never their base64.
 */
export function estimateMessageChars(message: ProviderMessage): number {
  const { text, imageBlocks } = messageEstimationText(message);
  return text.length + imageBlocks * IMAGE_BLOCK_CHAR_ESTIMATE;
}

export function estimatePromptTokens(
  messages: ProviderMessage[],
  toolSpecs: ProviderToolDefinition[] | undefined
): number {
  return messages.reduce(
    (sum, message) => sum + estimateMessageTokens(message),
    estimateToolSpecTokens(toolSpecs)
  );
}

/**
 * Character count of the same text {@link estimatePromptTokens} measures.
 *
 * Feeds the chars-per-token calibration. Image *bytes* are never counted
 * (base64 must not reach a char estimator — AGENTS.md), but each image block
 * still contributes a flat char stand-in matching the flat token charge so the
 * learned ratio is not contaminated on multimodal turns.
 */
export function estimatePromptChars(
  messages: ProviderMessage[],
  toolSpecs: ProviderToolDefinition[] | undefined
): number {
  const toolSpecChars = toolSpecs?.length ? serializeToolSpecs(toolSpecs).length : 0;
  return messages.reduce((sum, message) => sum + estimateMessageChars(message), toolSpecChars);
}
