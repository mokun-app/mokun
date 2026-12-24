/**
 * Append-only guard over the history region of a request view.
 *
 * Owns two decisions that `HistoryManager.buildRequestMessages` should not have
 * to carry inline: which rewrites are *sanctioned* (and therefore must pass
 * through), and which are unsanctioned churn (and therefore get pinned back to
 * the bytes the provider already saw).
 *
 * Composes with `resolveOptimizationCheckpoint` (monotonic stubs + served-prefix
 * freeze). Aging may stub only the still-unfrozen tail; this guard is the
 * belt-and-suspenders pin so a buggy recompute cannot silently rewrite the
 * served region. Optimization epochs must NOT reset the pin log — that would
 * treat every epoch as a sanctioned mid-prefix rewrite and let un-prunes through.
 * Only structural identity changes reset: compaction/retention/restore and
 * attachment identity.
 *
 * Pairing stand-down: an index pin that restores a previously-sent `tool` over
 * a later assistant `tool_calls` slot leaves the new tool result without an
 * owner — the provider layout check then fail-closes the run
 * (`orphan_tool_result`). If the pin would introduce a pairing violation the incoming (already
 * sanitized) history does not have, stand down: one re-prefill beats a dead
 * run. Pairing is owned by `collectToolPairingIssues` — do not fork a second
 * walk here.
 */

import type { ProviderMessage } from "../../../provider/openai-compatible-gateway.js";
import { hasToolPairingViolation } from "../../../provider/openai-request-validate.js";
import { PrefixStabilityLog, type PrefixDivergence } from "../prefix-stability-log.js";

/** Everything whose change legitimately rewrites already-sent history. */
export interface PrefixGuardInputs {
  /** Bumped by compaction, retention, and session restore. */
  structureVersion: number;
  /** Identity of the images currently merged into history, including aging rewrites of served ones. */
  attachmentKey: string;
}

export interface PrefixGuardResult {
  messages: ProviderMessage[];
  divergence: PrefixDivergence | undefined;
}

export class HistoryPrefixGuard {
  private readonly log = new PrefixStabilityLog();

  /**
   * Returns the history slice to send. Any message below the already-sent
   * boundary that changed for an unsanctioned reason — an extension re-render,
   * a re-injected attachment, a steering re-wrap — is restored, and the
   * divergence is reported rather than hidden.
   */
  apply(history: readonly ProviderMessage[], inputs: PrefixGuardInputs): PrefixGuardResult {
    // An optimization epoch is not part of the version: it never authorizes rewriting served messages.
    const version = [inputs.structureVersion, inputs.attachmentKey].join("|");

    const pinned = this.log.pin(history, version);
    if (
      pinned.divergence &&
      hasToolPairingViolation(pinned.messages) &&
      !hasToolPairingViolation(history)
    ) {
      this.log.reset(version);
      const messages = [...history];
      this.log.recordSent(messages, version);
      return { messages, divergence: pinned.divergence };
    }
    this.log.recordSent(pinned.messages, version);
    return pinned;
  }
}
