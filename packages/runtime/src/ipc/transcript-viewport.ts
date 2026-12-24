/**
 * Transcript viewport — how many light-projected messages ride a full `state`
 * snapshot. The AgentStore keeps full fidelity; only the wire window is bounded.
 * Clients call `fetchOlderMessages` to prepend history on demand.
 *
 * The count cap is not a byte cap. A rail-heavy tail still has to stay inside
 * `WIRE_VIEWPORT_BYTE_BUDGET`, so callers pass `byteBudget`.
 */
import type { StoreMessage } from "../agent/store/agent-store-types.js";
import { IPC_WEBSOCKET_MESSAGE_BYTE_BUDGET } from "./turn-fidelity-plane.js";

/** Recent messages on open/full snapshot. Older rows load via IPC. */
export const WIRE_MESSAGE_VIEWPORT = 120; // @provenance design
export const WIRE_OLDER_MESSAGES_PAGE = 80; // @provenance design page size of one history fetch

export interface TranscriptViewport {
  messages: StoreMessage[];
  /** True when the store/session has messages older than this window. */
  olderAvailable: boolean;
}

const messageWireBytes = new WeakMap<object, number>();

function messageBytes(message: object): number {
  const cached = messageWireBytes.get(message);
  if (cached !== undefined) return cached;
  const bytes = Buffer.byteLength(JSON.stringify(message));
  messageWireBytes.set(message, bytes);
  return bytes;
}

/** JSON array size of `messages[start..]` without stringifying the whole window. */
function suffixWireBytes(messages: readonly object[], start: number): number {
  let total = 2;
  for (let index = start; index < messages.length; index += 1) {
    if (index > start) total += 1;
    total += messageBytes(messages[index]!);
  }
  return total;
}

export function applyTranscriptViewport(
  messages: StoreMessage[],
  limit = WIRE_MESSAGE_VIEWPORT,
  byteBudget?: number
): TranscriptViewport {
  const countLimited = messages.length <= limit ? messages : messages.slice(-limit);
  const olderFromCount = messages.length > limit;
  if (byteBudget === undefined || byteBudget <= 0 || countLimited.length <= 1) {
    return { messages: countLimited, olderAvailable: olderFromCount };
  }
  if (suffixWireBytes(countLimited, 0) <= byteBudget) {
    return { messages: countLimited, olderAvailable: olderFromCount };
  }

  // Largest suffix that fits. The newest row is kept even when it alone is over.
  let low = 0;
  let high = countLimited.length - 1;
  let fitStart = high;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (suffixWireBytes(countLimited, mid) <= byteBudget) {
      fitStart = mid;
      high = mid - 1;
    } else {
      low = mid + 1;
    }
  }
  return {
    messages: countLimited.slice(fitStart),
    olderAvailable: olderFromCount || fitStart > 0
  };
}

/**
 * Last-resort guard against the clients' receive cap: a `state` frame over
 * `IPC_WEBSOCKET_MESSAGE_BYTE_BUDGET` drops the connection. Rows are bounded by
 * construction, so this only acts on a regression; it halves the transcript
 * until the frame fits and marks `transcriptOlderAvailable` so clients page
 * history back on demand. The newest row always ships — a single row over the
 * budget is warned about, never replaced by an empty window. The frame's
 * non-transcript payload is never cut. Returns the original snapshot (and its
 * serialization) when it already fits.
 */
export function fitStateFrameToSocketBudget<
  T extends { messages: unknown[]; transcriptOlderAvailable: boolean }
>(
  snapshot: T,
  serialize: (snapshot: T) => string,
  byteBudget: number = IPC_WEBSOCKET_MESSAGE_BYTE_BUDGET
): { snapshot: T; json: string } {
  let json = serialize(snapshot);
  if (Buffer.byteLength(json, "utf8") <= byteBudget) {
    return { snapshot, json };
  }
  let candidate = snapshot;
  let messages = snapshot.messages;
  while (messages.length > 1) {
    messages = messages.slice(messages.length - Math.max(1, messages.length >> 1));
    candidate = { ...snapshot, messages, transcriptOlderAvailable: true };
    json = serialize(candidate);
    if (Buffer.byteLength(json, "utf8") <= byteBudget) {
      return { snapshot: candidate, json };
    }
  }
  warnFrameOverBudget(Buffer.byteLength(json, "utf8"), byteBudget);
  return { snapshot: candidate, json };
}

const OVER_BUDGET_WARN_INTERVAL_MS = 30_000; // @provenance design throttles the over-budget warning
let lastOverBudgetWarnAt = 0;

/** Even the newest row alone is over the budget: it still ships, so say so (rate-limited — it repeats per tick). */
function warnFrameOverBudget(bytes: number, byteBudget: number): void {
  if (bytes <= byteBudget) return;
  const now = Date.now();
  if (now - lastOverBudgetWarnAt < OVER_BUDGET_WARN_INTERVAL_MS) return;
  lastOverBudgetWarnAt = now;
  console.warn(
    `[ipc] state frame is ${bytes} bytes with a single transcript row, over the ${byteBudget}-byte socket budget; clients may drop the connection`
  );
}

const monotonicOrderCache = new WeakMap<object, boolean>();

function hasMonotonicOrder<T extends { order: number }>(messages: T[]): boolean {
  const cached = monotonicOrderCache.get(messages);
  if (cached !== undefined) return cached;
  let monotonic = true;
  for (let index = 1; index < messages.length; index += 1) {
    if (messages[index]!.order < messages[index - 1]!.order) {
      monotonic = false;
      break;
    }
  }
  monotonicOrderCache.set(messages, monotonic);
  return monotonic;
}

/** Select the wire page before projecting heavy message bodies. */
export function selectOlderMessagePage<T extends { order: number }>(
  messages: T[],
  beforeOrder: number,
  limit = WIRE_OLDER_MESSAGES_PAGE
): { messages: T[]; olderAvailable: boolean } {
  const capacity = Math.max(1, Math.trunc(limit));
  if (hasMonotonicOrder(messages)) {
    let low = 0;
    let high = messages.length;
    while (low < high) {
      const middle = low + Math.floor((high - low) / 2);
      if (messages[middle]!.order < beforeOrder) low = middle + 1;
      else high = middle;
    }
    const end = low;
    const start = Math.max(0, end - capacity);
    const page = messages.slice(start, end);
    const oldestInPage = page[0]?.order;
    return {
      messages: page,
      olderAvailable:
        typeof oldestInPage === "number" && start > 0 && messages[start - 1]!.order < oldestInPage
    };
  }

  const ring: T[] = new Array<T>(capacity);
  let eligibleCount = 0;
  let minimumOrder = Number.POSITIVE_INFINITY;
  for (const message of messages) {
    if (message.order >= beforeOrder) continue;
    ring[eligibleCount % capacity] = message;
    eligibleCount += 1;
    minimumOrder = Math.min(minimumOrder, message.order);
  }
  const keptCount = Math.min(eligibleCount, capacity);
  const start = eligibleCount > capacity ? eligibleCount % capacity : 0;
  const page: T[] = [];
  for (let index = 0; index < keptCount; index += 1) {
    page.push(ring[(start + index) % capacity]!);
  }
  const oldestInPage = page[0]?.order;
  return {
    messages: page,
    olderAvailable: typeof oldestInPage === "number" && minimumOrder < oldestInPage
  };
}
