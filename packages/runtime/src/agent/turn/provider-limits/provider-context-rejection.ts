/**
 * Provider rejections that say "the prompt does not fit" or "this content was
 * refused": class patterns over provider error bodies, the token counts they
 * state, and the recoverable-pressure check the stream-turn retry uses.
 */

import {
  getProviderDiagnostics,
  isRecoverableProviderPayloadRejection,
  providerErrorText
} from "../../../provider/openai-error-mapping.js";
import { isProviderOutputCapRejection, parseOutputCapFromText } from "./provider-output-cap.js";
import { unknownErrorMessage } from "../../../utils/unknown-error.js";

/**
 * Provider-agnostic "prompt / history does not fit" class.
 *
 * Covers token-window overflows (llama.cpp, OpenAI, Anthropic, Gemini,
 * OpenRouter) and explicit provider history-truncation refusals. Rate-limit
 * wording ("too many requests") is intentionally excluded.
 */
const CONTEXT_OVERFLOW_RE =
  /exceeds the available context size|context[_\s-]?length(?:_exceeded)?|n_ctx|maximum context length|prompt is too long|too many tokens|input length and max_tokens exceed|exceed(?:s|ed)?(?:\s+\w+){0,6}\s+context(?:\s+(?:window|size|limit|length))?|token[_\s-]?limit[_\s-]?exceeded|payload[_\s-]?too[_\s-]?large|request[_\s-]?too[_\s-]?large|string[_\s-]?too[_\s-]?long|please reduce the length|middle-?out|context.?compression|history was truncat|message(?:s)?(?:\s+total)?(?:\s+(?:contains|exceed|count))|too many messages|maximum (?:number )?of messages|conversation (?:is )?too long|message length exceeds|input token count/i;

/**
 * Provider-agnostic content-inspection / moderation refusals (HTTP 400 with a
 * body). Distinct from context-overflow and empty-body payload pressure — the
 * remedy is shrinking retrieved tool dumps, not learning n_ctx.
 */
const CONTENT_INSPECTION_RE =
  /data.?inspection|inappropriate content|content.?filter|content.?policy|moderation|safety.?system|input.?text.?data.?may.?contain|blocked.?by.?content|sensitive.?content|content.?violat|flagged.?as.?sensitive|responsible.?ai|content.?management.?policy/i;

/** Shared retry budget with payload/overflow — same ladder, different remedy. */
export const PROVIDER_CONTENT_INSPECTION_RETRY_LIMIT = 2;

/**
 * Sum form: "… exceed the context window: 95108 + 65536 > 160000" (llama.cpp),
 * "… exceed context limit: 188240 + 21333 > 200000" (Anthropic-style) — the
 * prompt, the requested completion, the window.
 */
const CONTEXT_SUM_RE = /exceed(?:s|ed)?[^\n]*?(\d+)\s*\+\s*(\d+)\s*>\s*(\d+)/i;

/**
 * Prompt-over-window forms: the prompt the server counted, then the window.
 * Anthropic: "prompt is too long: 1000123 tokens > 1000000 maximum";
 * Gemini: "The input token count (1050000) exceeds the maximum number of tokens
 * allowed (1048576)". The completion is not part of the comparison.
 */
const CONTEXT_PROMPT_OVER_WINDOW_PATTERNS: RegExp[] = [
  /too long:\s*(\d+)\s*tokens?\s*>\s*(\d+)\s*maximum/i,
  /input token count\s*\((\d+)\)[^\n]*?maximum number of tokens allowed\s*\((\d+)\)/i
];

const CONTEXT_LIMIT_PATTERNS: RegExp[] = [
  /available context size\s*\((\d+)\s*tokens?\)/i,
  /maximum context length(?: is)?\s*(\d+)/i,
  /context (?:window|size|length)\s*(?:of\s*)?(\d+)/i,
  /n_ctx[=:\s]+(\d+)/i
];

export function isRecoverableContextOverflowRejection(error: unknown): boolean {
  const diagnostics = getProviderDiagnostics(error);
  const status = diagnostics?.status;
  const body = diagnostics?.responseBodyPreview ?? "";
  const message = unknownErrorMessage(error, "");
  const haystack = `${message}\n${body}`;
  if (!CONTEXT_OVERFLOW_RE.test(haystack)) return false;
  // An output cap is a statement about the completion, not the window.
  if (parseOutputCapFromText(haystack) !== undefined) return false;
  // Prefer HTTP 400/413 when status is known; still accept message-only matches
  // (some gateways wrap the llama.cpp body without a stable status field).
  // Gemini / some proxies also surface oversized prompts as 500/504 while the
  // body still names context/history pressure — trust the body in that case.
  if (
    status !== undefined &&
    status !== 400 &&
    status !== 413 &&
    status !== 500 &&
    status !== 504
  ) {
    return false;
  }
  return true;
}

/**
 * HTTP 400 whose body says the *content* was refused (inspection / moderation),
 * not that the prompt was too large. Provider-agnostic class patterns — never
 * a single vendor string.
 */
export function isRecoverableContentInspectionRejection(error: unknown): boolean {
  const diagnostics = getProviderDiagnostics(error);
  const status = diagnostics?.status;
  const body = diagnostics?.responseBodyPreview ?? "";
  const message = unknownErrorMessage(error, "");
  const haystack = `${message}\n${body}`;
  if (!CONTENT_INSPECTION_RE.test(haystack)) return false;
  // Overflow messages can coincidentally mention "content" — overflow owns those.
  if (CONTEXT_OVERFLOW_RE.test(haystack)) return false;
  if (status !== undefined && status !== 400) return false;
  return true;
}

/** User/system notice text that came from a content-inspection hard abort. */
export function looksLikeContentInspectionNotice(notice: string): boolean {
  return CONTENT_INSPECTION_RE.test(notice);
}

/** User/system notice from a context/history-pressure abort — Continue should shrink-retry. */
export function looksLikeContextOverflowNotice(notice: string): boolean {
  return CONTEXT_OVERFLOW_RE.test(notice) && parseOutputCapFromText(notice) === undefined;
}

/**
 * What an overflow rejection states, as the server counted it. `maxTokens` is
 * 0 when the prompt alone exceeded the window.
 */
export interface ProviderContextBreakdown {
  promptTokens: number;
  maxTokens: number;
  windowTokens: number;
}

function matchContextCounts(text: string): ProviderContextBreakdown | undefined {
  const sum = text.match(CONTEXT_SUM_RE);
  if (sum)
    return {
      promptTokens: Number(sum[1]),
      maxTokens: Number(sum[2]),
      windowTokens: Number(sum[3])
    };
  for (const pattern of CONTEXT_PROMPT_OVER_WINDOW_PATTERNS) {
    const match = text.match(pattern);
    if (!match) continue;
    const [promptTokens, windowTokens] = [Number(match[1]), Number(match[2])];
    // The prompt alone overflowed; a swapped pair is not a measurement.
    if (promptTokens > windowTokens) return { promptTokens, maxTokens: 0, windowTokens };
  }
  return undefined;
}

export function parseProviderContextBreakdown(
  error: unknown
): ProviderContextBreakdown | undefined {
  const counts = matchContextCounts(providerErrorText(error));
  if (!counts) return undefined;
  const { promptTokens, maxTokens, windowTokens } = counts;
  if (![promptTokens, maxTokens, windowTokens].every(Number.isFinite) || windowTokens < 1_024) {
    return undefined;
  }
  return { promptTokens, maxTokens, windowTokens };
}

export function parseProviderContextLimitTokens(error: unknown): number | undefined {
  const breakdown = parseProviderContextBreakdown(error);
  if (breakdown) return breakdown.windowTokens;
  const haystack = providerErrorText(error);
  for (const pattern of CONTEXT_LIMIT_PATTERNS) {
    const match = haystack.match(pattern);
    if (!match?.[1]) continue;
    const tokens = Number(match[1]);
    if (Number.isFinite(tokens) && tokens >= 1_024) return Math.floor(tokens);
  }
  return undefined;
}

/**
 * Compact-and-retry whenever the provider rejected due to serialized payload
 * pressure, a live context-window / history overflow, or a timeout that lands
 * on an already oversized outbound request.
 */
export function isRecoverableProviderContextPressure(
  error: unknown,
  _contextBudgetTokens: number
): boolean {
  if (isRecoverableContextOverflowRejection(error)) return true;
  if (isProviderOutputCapRejection(error)) return true;
  if (isRecoverableProviderPayloadRejection(error)) return true;
  return false;
}
