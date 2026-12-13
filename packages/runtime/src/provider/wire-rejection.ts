/**
 * Reading a provider's 400/422 body: which body field it rejected (droppable
 * or a token-limit rename). Applied by the gateway retry after
 * `remote-wire-policy.ts` built the request.
 */

import { noteSuppressedError } from "../utils/unknown-error.js";
import type { RemoteWirePolicy } from "./remote-wire-policy.js";

export const UNPROCESSABLE_DROP_FIELDS = [
  "temperature",
  "top_p",
  "presence_penalty",
  "frequency_penalty",
  "logit_bias",
  "logprobs",
  "top_logprobs",
  "stop",
  "seed",
  "top_k",
  "min_p",
  "parallel_tool_calls",
  "response_format",
  "reasoning_effort",
  "stream_options",
  "tool_choice",
  // Dialect extras aggregators may reject on a *different* lab's route.
  "thinking",
  "reasoning",
  "reasoning_split",
  "enable_thinking",
  "thinking_budget",
  "store",
  // Cache hints: an older deployment that rejects one keeps working without it.
  "prompt_cache_key",
  "prompt_cache_retention",
  "session_id",
  "cache_control"
] as const;

/** The provider's own error body of a 400/422, when it is one. */
function unprocessableBody(error: unknown): string | undefined {
  if (!(error instanceof Error)) return undefined;
  const status = (error as { status?: number }).status;
  if (status !== 400 && status !== 422) return undefined;
  return (error as { providerBody?: string }).providerBody ?? error.message;
}

/** Extract a supported parameter name from a provider 400/422 body. */
export function resolveUnprocessableDropParameter(
  error: unknown,
  policy: RemoteWirePolicy
): string | undefined {
  const body = unprocessableBody(error);
  if (!body) return undefined;
  const parameter = extractRejectedParameterName(body);
  return parameter && policy.dropParamsOnUnprocessable.includes(parameter) ? parameter : undefined;
}

const KNOWN_DROP_PARAMS = new Set<string>(UNPROCESSABLE_DROP_FIELDS);

type RejectionBody = {
  param?: unknown;
  error?: {
    param?: unknown;
    details?: { param?: unknown };
    message?: unknown;
    loc?: unknown;
  };
  message?: unknown;
  loc?: unknown;
};

function parseRejectionBody(body: string): RejectionBody | undefined {
  try {
    const parsed: unknown = JSON.parse(body);
    return typeof parsed === "object" && parsed !== null ? (parsed as RejectionBody) : undefined;
  } catch (error) {
    // not JSON — callers fall back to text patterns
    noteSuppressedError("wire-rejection.parseRejectionBody", error, "probe");
    return undefined;
  }
}

/** Every string a provider may put the rejected field or its message in. */
function rejectionTexts(parsed: RejectionBody): string[] {
  return [
    parsed.param,
    parsed.error?.param,
    parsed.error?.details?.param,
    parsed.error?.message,
    parsed.message
  ].filter((candidate): candidate is string => typeof candidate === "string");
}

/**
 * Aggregators (LiteLLM, EdenAI, Portkey) return HTTP 400 with the rejected
 * field in `error.param`, `Unsupported parameter: 'x'`, or
 * `does not support parameters: ['x', 'y']`. Pick the first droppable name.
 */
export function extractRejectedParameterName(body: string): string | undefined {
  const parsed = parseRejectionBody(body);
  if (parsed) {
    for (const candidate of rejectionTexts(parsed)) {
      const trimmed = candidate.trim();
      if (KNOWN_DROP_PARAMS.has(trimmed)) return trimmed;
      const named = namedDroppableField(candidate);
      if (named) return named;
    }
    const loc = parsed.error?.loc ?? parsed.loc;
    if (Array.isArray(loc)) {
      const last: unknown = loc[loc.length - 1];
      if (typeof last === "string" && KNOWN_DROP_PARAMS.has(last)) {
        return last;
      }
    }
  }
  return namedDroppableField(body);
}

/**
 * The only renames a provider's own text may request: the two spellings of the
 * output-token limit are one quantity, so renaming cannot change what the
 * model does. Any other "Use 'y' instead" stays provider prose.
 */
const TOKEN_LIMIT_RENAMES: Readonly<Record<string, string>> = {
  max_tokens: "max_completion_tokens",
  max_completion_tokens: "max_tokens"
};

export interface WireFieldRename {
  from: string;
  to: string;
}

const REPLACEMENT_PATTERN = /\buse\s+['"`]([a-z_]+)['"`]\s+instead/i;
const UNSUPPORTED_PARAMETER_PATTERN = /(?:unsupported|unknown) parameter:\s*['"`]([a-z_]+)['"`]/i;

/**
 * `Unsupported parameter: 'max_tokens' … Use 'max_completion_tokens' instead.`
 * (field in `error.param` or in the message) → the allowlisted rename.
 */
export function extractRejectedParameterRename(body: string): WireFieldRename | undefined {
  const parsed = parseRejectionBody(body);
  const texts = parsed ? rejectionTexts(parsed) : [body];
  const replacement = texts.map((text) => REPLACEMENT_PATTERN.exec(text)?.[1]).find(Boolean);
  if (!replacement) return undefined;
  const rejected = new Set(
    texts.flatMap((text) => [text.trim(), UNSUPPORTED_PARAMETER_PATTERN.exec(text)?.[1] ?? ""])
  );
  return Object.entries(TOKEN_LIMIT_RENAMES)
    .filter(([from, to]) => to === replacement && rejected.has(from))
    .map(([from, to]) => ({ from, to }))[0];
}

/** A 400/422 asking for the other spelling of the token limit. */
export function resolveUnprocessableRename(error: unknown): WireFieldRename | undefined {
  const body = unprocessableBody(error);
  return body ? extractRejectedParameterRename(body) : undefined;
}

function namedDroppableField(text: string): string | undefined {
  const patterns = [
    /unsupported parameter:\s*'([^']+)'/i,
    /unknown parameter:\s*'([^']+)'/i,
    /does not support parameters?:\s*\[([^\]]+)\]/i,
    /unrecognized (?:request )?argument:\s*'?([a-z_]+)'?/i,
    /extra (?:inputs?|fields?) (?:are )?not permitted[^\n]*?([a-z_]+)/i
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (!match?.[1]) continue;
    if (pattern.source.includes("\\[")) {
      const first = match[1]
        .split(",")
        .map((part) => part.trim().replace(/^['"]|['"]$/g, ""))
        .find((part) => KNOWN_DROP_PARAMS.has(part));
      if (first) return first;
      continue;
    }
    const field = match[1].trim();
    if (KNOWN_DROP_PARAMS.has(field)) return field;
  }
  return undefined;
}
