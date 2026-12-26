/**
 * The forced pre-send compaction rungs (bridge, then positional hard cut).
 */

import { estimatePromptTokens } from "../../turn/provider-limits/provider-payload-policy.js";
import { PROMPT_BUDGET_AGGRESSIVE_KEEP_RECENT_TURNS } from "../../turn/history/prompt-compaction-policy.js";
import type { ModelRole } from "../../../models/types.js";
import type { CompactionBridgeTurn } from "../../turn/history/history-manager-types.js";
import { hardCutHistory } from "./stream-turn-overflow-compaction.js";
import type { OrchestratorHost } from "./types.js";
import { spendRecovery } from "../../turn/run/recovery-engine.js";
import { RECOVERY_BUDGETS, forSubject } from "../../turn/run/recovery-budgets.js";

export type CompactBeforeSendHost = Pick<
  OrchestratorHost,
  "afterStructuralCompaction" | "history" | "recordRecovery"
>;

/**
 * The forced pre-send compaction: over the prompt budget, or fitting the
 * window with no useful completion room left. Rung one is the bridge; when the
 * request still has no room for a reply, rung two is the positional hard cut
 * the reactive path runs on a provider rejection (`hardCutHistory`), once per
 * assemble. Returns whether history may have been rewritten (`attempted`) and
 * whether a rung changed it (`rewrote`; the provider floor then no longer
 * measures the history); with neither, the provider phase stops
 * blocked on a request that has no room.
 */
export async function compactBeforeSend(
  host: CompactBeforeSendHost,
  input: {
    role: ModelRole;
    turn: number;
    contextBudget: number;
    pressureTokens: number;
    estimatedPromptTokens: number;
    bridgeTurn: CompactionBridgeTurn;
    /** Whether the history as built now leaves a useful reply; `rewrote`: a rung changed it. */
    roomLeft: (rewrote: boolean) => Promise<boolean>;
  }
): Promise<{ attempted: boolean; rewrote: boolean }> {
  const subject = `turn ${input.turn}`;
  const exceeded = input.pressureTokens > input.contextBudget;
  const recovery = spendRecovery(
    host,
    forSubject(RECOVERY_BUDGETS.compactionPreflight, input.turn),
    {
      kind: "compaction",
      subject,
      causeCode: "prompt_budget_preflight",
      cause: `post-tail pressure ${input.pressureTokens} (estimate ${input.estimatedPromptTokens}) ${
        exceeded ? `exceeded ${input.contextBudget}` : "leaves no useful completion room"
      }`,
      remedy: "force aggressive compact / retain before provider call"
    }
  );
  let attempted = recovery.allowed;
  let rewrote = false;
  if (recovery.allowed) {
    const bridged = await host.history.maybeCompactHistory(input.role, input.contextBudget, {
      force: true,
      tokenPressure: true,
      estimatedTokens: input.pressureTokens,
      keepRecentTurns: PROMPT_BUDGET_AGGRESSIVE_KEEP_RECENT_TURNS,
      fallbackRecentMessages: 10,
      bridgeTurn: input.bridgeTurn
    });
    if (bridged.compacted) {
      await host.afterStructuralCompaction(bridged.summary);
      rewrote = true;
    }
  }
  // A stopped bridge reports "not compacted"; that is no reason to cut.
  const stopped = () => input.bridgeTurn.abortSignal?.aborted === true;
  if (stopped() || (await input.roomLeft(rewrote)) || stopped()) return { attempted, rewrote };
  const cut = spendRecovery(host, forSubject(RECOVERY_BUDGETS.compactionHardCut, input.turn), {
    kind: "compaction",
    subject,
    causeCode: "prompt_budget_hard_cut",
    cause: "bridge compaction left no useful completion room",
    remedy: "retain recent messages and shrink bodies before provider call"
  });
  if (cut.allowed) {
    const tokensBefore = estimatePromptTokens(host.history.getHistory(), undefined);
    hardCutHistory(host.history, "the request left no room for a reply", 1);
    attempted = true;
    // A cut that dropped nothing leaves the provider floor the only honest measure.
    if (estimatePromptTokens(host.history.getHistory(), undefined) < tokensBefore) {
      await host.afterStructuralCompaction();
      rewrote = true;
    }
  }
  return { attempted, rewrote };
}
