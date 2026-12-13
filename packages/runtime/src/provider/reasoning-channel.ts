/**
 * Incoming Chat Completions thinking aliases → canonical `reasoning_content`.
 *
 * Native DeepSeek / Anthropic-compat emit `reasoning_content`. OpenRouter and
 * several aggregators emit `reasoning`, `thinking`, and/or `reasoning_details`.
 * Fold them here so stream parse, non-stream fallback, and the accumulator
 * cannot drift (AGENTS.md: one mechanism for the class).
 */

function asNonEmptyString(value: unknown): string {
  return typeof value === "string" && value.length > 0 ? value : "";
}

/** `reasoning` is usually a string; some hosts wrap `{ text }` / `{ content }`. */
function reasoningFieldText(value: unknown): string {
  if (typeof value === "string") return value.length > 0 ? value : "";
  if (!value || typeof value !== "object" || Array.isArray(value)) return "";
  const rec = value as Record<string, unknown>;
  return (
    asNonEmptyString(rec.text) || asNonEmptyString(rec.content) || asNonEmptyString(rec.summary)
  );
}

function isRedactedReasoningType(type: string): boolean {
  return type.includes("encrypted") || type.includes("redacted");
}

/** OpenRouter `reasoning_details[]` — skip encrypted/redacted entries. */
export function reasoningDetailsText(details: unknown): string {
  if (!Array.isArray(details)) return "";
  const parts: string[] = [];
  for (const item of details) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const type = typeof rec.type === "string" ? rec.type.toLowerCase() : "";
    if (isRedactedReasoningType(type)) continue;
    const text =
      asNonEmptyString(rec.text) || asNonEmptyString(rec.summary) || asNonEmptyString(rec.content);
    if (text) parts.push(text);
  }
  return parts.join("");
}

function isReasoningPartType(type: string): boolean {
  return type === "reasoning" || type === "thinking" || type === "reasoning.text";
}

function contentPartsReasoningText(content: unknown): string {
  if (!Array.isArray(content)) return "";
  const parts: string[] = [];
  for (const part of content) {
    if (!part || typeof part !== "object") continue;
    const rec = part as Record<string, unknown>;
    const type = typeof rec.type === "string" ? rec.type.toLowerCase() : "";
    if (!isReasoningPartType(type)) continue;
    const text = asNonEmptyString(rec.text) || asNonEmptyString(rec.thinking);
    if (text) parts.push(text);
  }
  return parts.join("");
}

/** Visible answer text when `content` is a string or an OpenAI-style parts array. */
export function visibleContentText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  const parts: string[] = [];
  for (const part of content) {
    if (typeof part === "string") {
      parts.push(part);
      continue;
    }
    if (!part || typeof part !== "object") continue;
    const rec = part as Record<string, unknown>;
    const type = typeof rec.type === "string" ? rec.type.toLowerCase() : "";
    if (isReasoningPartType(type)) continue;
    const text = asNonEmptyString(rec.text) || asNonEmptyString(rec.content);
    if (text) parts.push(text);
  }
  return parts.join("");
}

/**
 * Plaintext thinking from a stream delta or a completed message.
 * Same-chunk `reasoning` + `reasoning_details` often duplicate; prefer one
 * source in this order so the accumulator does not double-print tokens.
 */
export function extractReasoningText(source: unknown): string {
  if (!source || typeof source !== "object") return "";
  const obj = source as Record<string, unknown>;
  return (
    asNonEmptyString(obj.reasoning_content) ||
    reasoningFieldText(obj.reasoning) ||
    asNonEmptyString(obj.thinking) ||
    reasoningDetailsText(obj.reasoning_details) ||
    contentPartsReasoningText(obj.content)
  );
}

type ChunkChoice = {
  delta?: { reasoning_content?: string; content?: unknown; [key: string]: unknown };
  message?: unknown;
};

/**
 * Stamp `delta.reasoning_content` from whatever alias the host used so
 * first-token telemetry and StreamAccumulator share one field.
 */
export function foldChunkReasoningAliases<T extends { choices?: ChunkChoice[] }>(chunk: T): T {
  const choice = chunk.choices?.[0];
  if (!choice) return chunk;
  const text = extractReasoningText(choice.delta) || extractReasoningText(choice.message);
  if (choice.delta && Array.isArray(choice.delta.content)) {
    choice.delta.content = visibleContentText(choice.delta.content);
  }
  if (!text) return chunk;
  if (!choice.delta) {
    choice.delta = { reasoning_content: text };
  } else if (!choice.delta.reasoning_content) {
    choice.delta.reasoning_content = text;
  }
  return chunk;
}
