/**
 * Assembling native tool calls from their streamed `tool_calls` fragments.
 */

import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

/** One streamed `tool_calls` entry: every field may be absent from a given fragment. */
export type ToolCallDelta = {
  index?: number;
  id?: string;
  function?: { name?: string; arguments?: string };
};

/** The call one provider tool index currently feeds. */
export type ToolCallSlot = { call: ProviderToolCall; syntheticId: boolean };

/**
 * Merge one `tool_calls` delta. The provider's `index` names a call only
 * while it keeps one id: it is mapped to the call it opened (never used as a
 * position in `toolCalls`), and a different non-empty id arriving for an
 * occupied index starts a new call. That covers providers whose first
 * index is not 0 and providers that send every parallel call with index 0.
 */
export function appendToolCallDelta(
  toolCalls: ProviderToolCall[],
  toolSlots: Map<number, ToolCallSlot>,
  deltaToolCall: ToolCallDelta
): void {
  const providerIndex = deltaToolCall.index ?? toolCalls.length;
  const slot = deltaToolCall.index === undefined ? undefined : toolSlots.get(providerIndex);
  const deltaId = deltaToolCall.id || undefined;
  const startsNewCall =
    slot === undefined || (deltaId !== undefined && !slot.syntheticId && deltaId !== slot.call.id);
  if (startsNewCall) {
    const call: ProviderToolCall = {
      id:
        deltaId ?? `call_${providerIndex}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`,
      type: "function",
      function: {
        name: deltaToolCall.function?.name ?? "",
        arguments: deltaToolCall.function?.arguments ?? ""
      }
    };
    toolCalls.push(call);
    if (deltaToolCall.index !== undefined) {
      toolSlots.set(providerIndex, { call, syntheticId: deltaId === undefined });
    }
    return;
  }
  const existing = slot.call;
  // Only update name if provided (first chunk typically carries it).
  if (deltaToolCall.function?.name) existing.function.name = deltaToolCall.function.name;
  // Only concatenate arguments if this chunk actually carries a fragment.
  if (typeof deltaToolCall.function?.arguments === "string") {
    existing.function.arguments += deltaToolCall.function.arguments;
  }
  if (deltaId) {
    existing.id = deltaId;
    slot.syntheticId = false;
  }
}

/** Streamed bytes that already form a closed JSON object — no repair involved. */
function isCompleteJsonObject(raw: string): boolean {
  try {
    const parsed: unknown = JSON.parse(raw);
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed);
  } catch (error) {
    noteSuppressedError("stream-accumulator.isCompleteJsonObject", error, "probe");
    return false;
  }
}

/**
 * The call a cut-off stream (output limit or server runaway guard) left open.
 *
 * Servers stream a call's arguments as a growing prefix and close the JSON
 * object only when the call ends — Splash cut a `create_document`
 * after `{"title":…,"theme":{…}`: no `blocks`, no closing brace. Under a
 * length cut the last streamed call is therefore open exactly when its
 * arguments are not yet a complete JSON object, and an in-band call is open
 * when its block never terminated. A last call that closed before the cut is
 * complete. Repair is never consulted: closing a cut call's brackets is what
 * would run it with narrowed input.
 */
export function openToolCall(
  toolCalls: readonly ProviderToolCall[],
  unterminatedInbandIds: ReadonlySet<string>,
  bookedMalformed: ReadonlyMap<string, string>
): ProviderToolCall | undefined {
  const unterminated = toolCalls.find((tc) => unterminatedInbandIds.has(tc.id));
  if (unterminated) return unterminated;
  const last = toolCalls.findLast(
    (tc) => tc.function.name.trim().length > 0 || tc.function.arguments.trim().length > 0
  );
  if (!last || bookedMalformed.has(last.id)) return undefined;
  return isCompleteJsonObject(last.function.arguments) ? undefined : last;
}
