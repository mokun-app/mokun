/**
 * The content signature of a tool call (name + canonical arguments) and the
 * same-turn duplicate drop built on it.
 */

import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

/**
 * Canonicalize a tool call into a content signature (name + key-sorted args)
 * so that two calls that differ only by id or argument key order collapse to
 * the same string.
 */
/** Name + canonical (key-sorted) arguments — equal for semantically identical calls. */
export function toolCallSignature(call: ProviderToolCall): string {
  const name = call.function.name.trim();
  const rawArgs = call.function.arguments ?? "";
  let canonicalArgs = rawArgs.trim();
  try {
    canonicalArgs = JSON.stringify(sortKeysDeep(JSON.parse(rawArgs)));
  } catch (error) {
    // Non-JSON / unparseable args — fall back to the trimmed raw string.
    noteSuppressedError("stream-accumulator.toolCallSignature", error, "probe");
  }
  return `${name}${canonicalArgs}`;
}

function sortKeysDeep(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeysDeep);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, sortKeysDeep((value as Record<string, unknown>)[key])])
    );
  }
  return value;
}

/**
 * Drop exact-duplicate tool calls within a single assistant turn. Small local
 * models routinely emit the same call twice (different ids, identical
 * name+arguments); executing both is wasteful and, for non-idempotent tools,
 * actively harmful (duplicate artifacts, double shell commands). Calls that
 * share a name but differ in arguments — legitimate parallel work such as
 * reading two files — are preserved. First occurrence wins.
 */
export function dedupeToolCallsBySignature(calls: ProviderToolCall[]): ProviderToolCall[] {
  const seen = new Set<string>();
  const unique: ProviderToolCall[] = [];
  for (const call of calls) {
    const signature = toolCallSignature(call);
    if (seen.has(signature)) continue;
    seen.add(signature);
    unique.push(call);
  }
  return unique;
}
