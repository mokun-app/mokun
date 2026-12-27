/**
 * A call stored as two rows (its start and its result) is one call: the runtime writes one row
 * per call id, so the other row is superseded. It stays stored for history, hidden as `control`.
 */
import type { StoreMessage } from "../../contracts/store-message.js";
import {
  isToolMessage,
  listUserTurnSpans,
  type TurnSpan
} from "./turn-presentation-reconstruct.js";

/** The row that says most about its call: a settled one over a cancelled over a running one. */
function settledRank(message: StoreMessage): number {
  const phase = message.presentation?.phase;
  if (phase === "running" || phase === "pending") return 0;
  return phase === "cancelled" ? 1 : 2;
}

/** Call ids the turn's model messages issued more than once: their rows are separate calls. */
function reissuedCallIds(messages: readonly StoreMessage[], span: TurnSpan): Set<string> {
  const issued = new Set<string>();
  const again = new Set<string>();
  for (let i = span.start; i < span.end; i++) {
    for (const call of messages[i]!.toolCalls ?? []) {
      (issued.has(call.id) ? again : issued).add(call.id);
    }
  }
  return again;
}

function supersedeInSpan(next: StoreMessage[], span: TurnSpan): void {
  const kept = new Map<string, number>();
  const reissued = reissuedCallIds(next, span);
  for (let i = span.start; i < span.end; i++) {
    const message = next[i]!;
    const callId = message.toolCallId;
    if (!callId || !isToolMessage(message) || message.audience === "control") continue;
    if (reissued.has(callId)) continue;
    const earlier = kept.get(callId);
    if (earlier === undefined) {
      kept.set(callId, i);
      continue;
    }
    const loser = settledRank(message) >= settledRank(next[earlier]!) ? earlier : i;
    if (loser === earlier) kept.set(callId, i);
    next[loser] = { ...next[loser]!, audience: "control" };
  }
}

export function supersedeToolRows(next: StoreMessage[]): void {
  for (const span of listUserTurnSpans(next)) supersedeInSpan(next, span);
}
