/**
 * Live thinking rail + streaming-reasoning wire plane.
 *
 * Two channels, one owner:
 *   1. `streamingReasoning` — the running thought's own body in the store (the
 *      call's cumulative stream minus the thoughts already finished). The patch plane
 *      ships growth as `streamingReasoningAppend` (O(Δ)), not a full resend.
 *      Full replace only on reset / non-prefix rewrite / reconnect snapshot.
 *   2. `liveReasoningRailPreview` — short, stable head for the collapsed rail
 *      step so `liveTurnDelta` does not re-ship multi-kilobyte reasoning on
 *      every tick, and a collapsed thought reads as one fixed line instead of
 *      a scrolling ticker.
 *
 * Never patch the assistant stub / messagesDelta on every thinking flush — that
 * forced historyEpoch rebuilds. Full body lands on the message at stub commit /
 * turn_ended; live expand reads the accumulated `streamingReasoning`.
 */
import { sanitizeUserVisibleAssistantText } from "./presentation/sanitize-user-visible-assistant.js";

/** Collapsed rail step budget. UI shows ≤72 chars; keep a little headroom. @provenance design */
export const MAX_LIVE_REASONING_RAIL_CHARS = 96;

/**
 * Cumulative `streamingReasoning` / `streamingText` on a snapshot. Above this
 * size a full `state` frame (connect, resync, fallback) carries only the tail,
 * so one think buffer cannot exceed the websocket frame budget. Patches diff
 * the uncapped bodies (`StreamingBodies` in state-patch.ts), so growth stays an
 * O(Δ) append at any length; only a replace ships the capped tail.
 * @provenance cap
 */
export const MAX_CUMULATIVE_STREAM_WIRE_CHARS = 48_000;

export function capCumulativeStreamWire<T extends string | null | undefined>(text: T): T {
  if (typeof text !== "string" || text.length <= MAX_CUMULATIVE_STREAM_WIRE_CHARS) return text;
  return text.slice(-MAX_CUMULATIVE_STREAM_WIRE_CHARS) as T;
}

/**
 * Compact preview for the live thinking *rail step*: the *head* of the thought.
 * Once the budget is filled the step stops changing, so every client's
 * collapsed row stays put while the full body accumulates on
 * `streamingReasoning` (the live expand reads that, not this preview).
 */
export function liveReasoningRailPreview(text: string): string {
  return liveReasoningRailPreviewFromSanitized(sanitizeUserVisibleAssistantText(text));
}

/**
 * Rail preview for text that already went through
 * `sanitizeUserVisibleAssistantText` — the live flush sanitizes the full body
 * once for `streamingReasoning`, and the rail is the head of exactly that body.
 * Re-sanitizing the whole buffer to keep ~95 chars cost O(total) per flush.
 */
export function liveReasoningRailPreviewFromSanitized(sanitized: string): string {
  const cleaned = sanitized.trim();
  if (!cleaned) return "";
  if (cleaned.length <= MAX_LIVE_REASONING_RAIL_CHARS) return cleaned;
  return `${cleaned.slice(0, MAX_LIVE_REASONING_RAIL_CHARS - 1).trimEnd()}…`;
}

export type StreamingReasoningWireDiff =
  | { kind: "none" }
  | { kind: "append"; delta: string }
  | { kind: "replace"; value: string | null };

export type StreamingTextWireDiff = StreamingReasoningWireDiff;

/** Diff cumulative live answer text for the lightweight patch plane. */
export function diffStreamingTextWire(
  previous: string | null | undefined,
  next: string | null | undefined
): StreamingTextWireDiff {
  return diffAppendOnlyWire(previous, next);
}

/**
 * Diff cumulative reasoning for the lightweight patch plane — same class of
 * mechanism as `messagesDelta` / `liveTurnDelta`: ship growth cheaply, full
 * value only when the client cannot append safely.
 */
export function diffStreamingReasoningWire(
  previous: string | null | undefined,
  next: string | null | undefined
): StreamingReasoningWireDiff {
  return diffAppendOnlyWire(previous, next);
}

function diffAppendOnlyWire(
  previous: string | null | undefined,
  next: string | null | undefined
): StreamingReasoningWireDiff {
  if (previous === next) return { kind: "none" };
  if (next == null) return { kind: "replace", value: null };
  if (typeof previous === "string" && next.startsWith(previous)) {
    const delta = next.slice(previous.length);
    if (!delta) return { kind: "none" };
    return { kind: "append", delta };
  }
  return { kind: "replace", value: next };
}
