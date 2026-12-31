/**
 * The completion ceiling a provider states when it rejects a requested
 * `max_tokens`, learned per model.
 *
 * A cap bounds the completion only. It is never a context window, so the
 * context-overflow classifier excludes it and no compaction answers it; the
 * remedy is a retry with `max_tokens` at the cap (`planOutputCapRetry`,
 * applied by `resolveCompletionBudget`).
 */

import {
  getProviderDiagnostics,
  providerErrorText
} from "../../../provider/openai-error-mapping.js";
import { isOpenRouterEndpoint } from "../../../provider/remote-host-detect.js";
import {
  isLocalServingProviderUrl,
  isSelfHostedProviderUrl
} from "../../../models/provider-url-utils.js";

/**
 * Most a hosted turn asks for when the model may write more. It is the output
 * limit of the current Claude and GPT models; a model that allows a million
 * tokens would otherwise bill a whole runaway answer.
 * @provenance design
 */
const HOSTED_OUTPUT_CEILING_TOKENS = 128_000;

interface OutputServing {
  provider?: string | undefined;
  endpointUrl?: string | undefined;
}

/**
 * Completion tokens a hosted API may be asked for: the model's stated output
 * limit up to the ceiling. Zero (the profile's own budget stands) without a
 * stated limit, for a self-hosted server, whose catalog limit says nothing
 * about the loaded window, and for OpenRouter, which turns a request away when
 * the credit does not cover the output it asks for.
 */
export function hostedOutputAllowance(
  outputTokenLimit: number | undefined,
  serving: OutputServing | undefined
): number {
  const endpoint = serving?.endpointUrl;
  if (!outputTokenLimit || !endpoint) return 0;
  if (isSelfHostedProviderUrl(endpoint)) return 0;
  if (isLocalServingProviderUrl(endpoint, serving.provider)) return 0;
  if (isOpenRouterEndpoint(serving.provider, endpoint)) return 0;
  return Math.min(outputTokenLimit, HOSTED_OUTPUT_CEILING_TOKENS);
}

/**
 * Smallest completion ceiling taken as a measurement; below it the number is
 * noise (a count, a status code) rather than a model limit.
 * @provenance design
 */
const MIN_OUTPUT_CAP_TOKENS = 1_024;

/**
 * Explicit output-cap forms (the model's own completion ceiling, independent of
 * the window). The number is the cap, never the size that was requested.
 * Anthropic: "max_tokens: 65536 > 64000, which is the maximum allowed number of
 * output tokens for <model>"; OpenAI / Azure: "This model supports at most
 * 16384 completion tokens"; the generic "max_tokens … expected a value <= N",
 * "… must be less than or equal to N" and "valid range of max_tokens is [1, N]".
 */
const OUTPUT_CAP_PATTERNS: RegExp[] = [
  /max_(?:completion_)?tokens:\s*\d+\s*>\s*(\d+),\s*which is the maximum allowed number of output tokens/i,
  /supports at most (\d+) (?:completion|output) tokens/i,
  /max_(?:completion_)?tokens\b[^\n]*?(?:expected a value\s*<=|must be (?:less than or equal to|<=)|valid range[^\n[]*\[\s*\d+\s*,)\s*(\d+)(?!\s*[-+]\s*\d)/i
];

/** Window wording: a message that states the window is a context message, whatever else it says. */
const WINDOW_WORDING_RE = /context[_\s-]?(?:length|window|size)|n_ctx/i;

export function parseOutputCapFromText(text: string): number | undefined {
  if (WINDOW_WORDING_RE.test(text)) return undefined;
  for (const pattern of OUTPUT_CAP_PATTERNS) {
    const tokens = Number(text.match(pattern)?.[1]);
    if (Number.isFinite(tokens) && tokens >= MIN_OUTPUT_CAP_TOKENS) return Math.floor(tokens);
  }
  return undefined;
}

/** The completion ceiling a rejection states, or undefined when it names none. */
export function parseProviderOutputCapTokens(error: unknown): number | undefined {
  return parseOutputCapFromText(providerErrorText(error));
}

/** HTTP 400 that names the model's completion ceiling (and so is not window pressure). */
export function isProviderOutputCapRejection(error: unknown): boolean {
  const status = getProviderDiagnostics(error)?.status;
  return (
    (status === undefined || status === 400) && parseProviderOutputCapTokens(error) !== undefined
  );
}

/** Used when the caller has no model id — still per-key, no cross-model bleed. */
const UNKNOWN_MODEL_KEY = "";

/**
 * Learned per-model output ceilings, keyed and sticky-min like the learned
 * context limit. A ceiling is a property of the model rather than of a server
 * session, so it does not expire.
 */
const learnedOutputCapsByModel = new Map<string, number>();

/** Test hook — clears every learned output cap. */
export function resetLearnedProviderOutputCap(): void {
  learnedOutputCapsByModel.clear();
}

export function getLearnedProviderOutputCap(modelId = UNKNOWN_MODEL_KEY): number | undefined {
  return learnedOutputCapsByModel.get(modelId);
}

/** Record a provider-reported completion ceiling. Sticky-min within the model. */
export function recordProviderOutputCap(tokens: number, modelId = UNKNOWN_MODEL_KEY): void {
  if (!Number.isFinite(tokens)) return;
  const floored = Math.floor(tokens);
  if (floored < MIN_OUTPUT_CAP_TOKENS) return;
  const previous = learnedOutputCapsByModel.get(modelId);
  learnedOutputCapsByModel.set(
    modelId,
    previous === undefined ? floored : Math.min(previous, floored)
  );
}
