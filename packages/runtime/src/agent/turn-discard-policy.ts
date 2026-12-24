/**
 * What a retracted turn does to the user's view.
 *
 * A discard is not an abandonment: every non-silent `turn_discarded` is followed
 * by a retry of the same turn. The tool calls already on the rail really ran —
 * files were written — so the rail is history, not a draft, and the retry
 * appends below it.
 *
 * Failure class this prevents: the bridge inferred both retention and disclosure
 * from `lastTurnEndedCommittedAssistant`. When the QA gate retracted a
 * *completed* final answer, that branch cleared the rail, dropped the answer,
 * and — because the gate call sites pass an audit code rather than user-facing
 * prose — said nothing at all. On a one-message submit the rail IS the whole
 * screen, so the user watched 19 minutes of finished work vanish with no
 * explanation and the model start over from the original prompt. Deciding the
 * notice here means a new gate cannot reintroduce the silence by forgetting to
 * pass a `reason`.
 *
 * Answer-commit plane (see `answer-commit-policy.ts`): when the answer was
 * never client-committed (deferred `turn_ended`), soft-continue codes must not
 * claim a withdrawal. Visible banners are reserved for true invalidation after
 * a commit, or for hard stream failures the user already saw streaming.
 */

import type { DisplayPhrase } from "../contracts/presentation-types.js";
import type { NoticeArgsByKind, TransportRetryDiscard } from "./store/agent-store-types.js";
import {
  isSoftContinueDiscardCode,
  isVisibleWithdrawCode
} from "./orchestrator/answer-commit-policy.js";

export interface TurnDiscardSignal {
  /** User-facing prose from the call site, when it owns the wording. */
  reason?: string | undefined;
  /** `reason` as a catalog phrase (each client's UI language). */
  copy?: DisplayPhrase | undefined;
  /** Structured transport-retry line; owns the wording like `reason` does. */
  transport?: TransportRetryDiscard | undefined;
  /** Audit code identifying the gate that retracted the turn. */
  code?: string | undefined;
  /** True when an in-flight tool row was failed in place and speaks for itself. */
  hasFailedToolRow: boolean;
  /**
   * The same answer is re-committed in this frame (the retract exists only so
   * the client can re-emit it with a note attached).
   *
   * Nothing was withdrawn, so announcing a withdrawal is simply false — the D1
   * acceptance path, whose contract is "the answer is delivered", inherited the
   * blanket notice from D6 and told the user its answer had been retracted one
   * frame before showing it.
   */
  recommitted?: boolean | undefined;
  /**
   * True when `turn_ended` already committed an assistant message this turn.
   * False on the deferred-commit path (gates run before client commit).
   */
  hadCommittedAnswer?: boolean | undefined;
}

/**
 * The `turn_discarded` notice for one visible discard (its text comes from the
 * display catalog); `null` when a failed tool row already carries the signal,
 * or when soft-continue cleared an uncommitted draft.
 */
export function resolveTurnDiscardNotice(
  signal: TurnDiscardSignal
): NoticeArgsByKind["turn_discarded"] | null {
  if (signal.recommitted) return null;
  if (signal.hasFailedToolRow) return null;

  const code = signal.code?.trim();
  const hadCommitted = signal.hadCommittedAnswer === true;

  // Deferred-commit soft recoveries: draft was only streaming — no banner.
  if (!hadCommitted && isSoftContinueDiscardCode(code)) {
    return null;
  }
  // Uncommitted + no code (legacy discard_retry without audit): stay quiet;
  // streaming clear is enough. Never claim we withdrew a "completed" answer.
  if (!hadCommitted && !code) {
    return null;
  }

  if (signal.transport) return signal.transport;
  const reason = signal.reason?.trim();
  if (reason) return { variant: "reason", reason, ...(signal.copy ? { copy: signal.copy } : {}) };

  if (!hadCommitted) {
    // Hard invalidation before commit (empty/XML) — short continue note.
    if (code && isVisibleWithdrawCode(code)) return { variant: "retrying", code };
    return null;
  }

  // Committed answer retracted — always explain, prefer code when present.
  return code ? { variant: "withdrew", code } : { variant: "withdrew" };
}
