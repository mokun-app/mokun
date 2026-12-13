/**
 * Finite budgets for the post-batch loop guards (identical-call repetition and
 * reasoning/tool cycles). Every non-progress retry these guards return must be
 * minted from one of these events via `retryAfterRecovery` — see
 * `complete-turn.ts` (branded retries) and `phases/outcome-brand.test.ts`.
 *
 * Shared here so the repetition guard and the loop-cycle guard spend the SAME
 * web-collection switch budget instead of each owning a boolean latch.
 */

import type { RecoveryEvent } from "../recovery-engine.js";
import type { OrchestratorHost } from "./types.js";

/** Re-reads of a file modified this session before the generic loop handling owns it. */
export const MODIFIED_READ_REPETITION_LIMIT = 3;

/** Warn-threshold repeats of one identical call; the abort threshold (`loop_global`) still bounds the class. */
export const IDENTICAL_CALL_WARN_LIMIT = 4;

/**
 * Steers after a live-state observation (poll / wait) kept returning the same
 * result; the signature ring still bounds the repeats behind them.
 * @provenance cap
 */
export const OBSERVATION_STALL_STEER_LIMIT = 4;

/** The loop → `web_fetch` collection-mode switch is offered once per submit. */
export const WEB_COLLECTION_SWITCH_LIMIT = 1;

/** Spend the once-per-submit web-collection switch; `null` when already used. */
export function spendWebCollectionSwitch(
  host: Pick<OrchestratorHost, "recordRecovery">
): RecoveryEvent | null {
  const event = host.recordRecovery(
    {
      kind: "loop_recovery",
      subject: "web collection switch",
      causeCode: "web_collection_switch",
      budgetKey: "web_collection_switch",
      cause: "browser/screenshot observation loop while web collection was possible",
      remedy: 'switch to web_fetch with {"mode":"collect"}',
      scope: "submit"
    },
    WEB_COLLECTION_SWITCH_LIMIT
  );
  return event.allowed ? event : null;
}
