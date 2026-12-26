import { formatVerificationFixRequirement, type QaGateState } from "../../qa-gate.js";
import { checkBlocksDone } from "../../change-magnitude.js";
import type { EvidenceLedger } from "../../evidence/evidence-ledger.js";
import { openFailedChecks } from "../../evidence/verification-evidence.js";
import { fingerprintBlockerTexts } from "../../verification-enablement.js";
import { setStructuredRunControl, type RunControlHost } from "../run-controls.js";
import type { TurnContext, TurnOutcome } from "./types.js";
import { retryAfterRecovery } from "./complete-turn.js";
import type { FinalizePhaseHost } from "./phase-hosts.js";

export interface RecoveryObligationGateOptions {
  host: RunControlHost & Pick<FinalizePhaseHost, "finalQaGateMode" | "recordOutcomeAwareQaNudge">;
  tctx: TurnContext;
  discardCurrentAssistantTurn: (auditCode?: string) => void;
}

/**
 * Done while a recovery obligation is still open — a blocked write whose
 * file was never re-read, a failing skill build — is refused once per blocker family in
 * BOTH response modes and every evidence tier. The obligation is a fact of
 * the run (qaGateState), never a reading of the user's wording.
 *
 * Heuristic quality gate → fails OPEN: an exhausted outcome-aware budget
 * delivers the answer.
 */
export function runRecoveryObligationGate(
  options: RecoveryObligationGateOptions
): TurnOutcome | null {
  const { host, tctx, discardCurrentAssistantTurn } = options;
  const { loopCtx } = tctx;
  if (host.finalQaGateMode === "off") return null;

  const blockers = collectRecoveryObligationBlockers(
    loopCtx.qaGateState,
    loopCtx.evidenceLedger,
    loopCtx.files.writeEpoch()
  );
  if (blockers.length === 0) return null;

  const evidence = blockers.join("\n\n");
  const recovery = host.recordOutcomeAwareQaNudge({
    subject: "recovery_obligation",
    cause: evidence,
    fingerprint: fingerprintBlockerTexts("recovery_obligation", blockers),
    loopCtx
  });
  if (!recovery.allowed) return null;

  setStructuredRunControl(
    host,
    "recovery-obligation",
    {
      kind: "advisory",
      family: "recovery",
      summary: `Completion is deferred: a recovery obligation from this run is still open.\n\n${evidence}`,
      requiredNextAction: "resolve the open recovery obligation, then answer",
      exitCondition: "no write, skill build or failed-check recovery remains open"
    },
    {
      oneShot: true,
      isResolved: () =>
        collectRecoveryObligationBlockers(
          loopCtx.qaGateState,
          loopCtx.evidenceLedger,
          loopCtx.files.writeEpoch()
        ).length === 0
    }
  );
  discardCurrentAssistantTurn("recovery_obligation_open");
  return retryAfterRecovery(recovery);
}

/**
 * Open recovery obligations are FACTS of the run, not a change-magnitude tier:
 * a write the read-before-write guard blocked and nobody re-read, or a skill
 * build/verify script that reported blocking issues, a check the model ran
 * that is still red on an unchanged tree. Read only by the recovery-obligation
 * gate above (every tier, both response modes).
 */
export function collectRecoveryObligationBlockers(
  state: QaGateState,
  ledger: EvidenceLedger,
  currentWriteEpoch: number
): string[] {
  const blockers: string[] = [];
  if (state.anchorRecoveryRequired) {
    blockers.push(
      formatVerificationFixRequirement(
        "WRITE RECOVERY",
        `A write to \`${state.anchorRecoveryPath ?? "the guarded file"}\` was blocked by the read-before-write safety guard.`,
        {
          followUp:
            "Before finishing, run `workspace_read` on the target file, then re-apply the edit or leave the file as it is."
        }
      )
    );
  }
  if (state.skillBuildRecoveryOpen) {
    blockers.push(
      formatVerificationFixRequirement(
        "SKILL BUILD RECOVERY",
        "A skill build or verify script reported blocking issues.",
        {
          followUp:
            "Fix the source under `skill_output/` per the active SKILL.md, re-run the script, then continue." +
            (state.skillBuildRecoverySummary ? `\n\n${state.skillBuildRecoverySummary}` : "")
        }
      )
    );
  }
  for (const failed of openFailedChecks(ledger, currentWriteEpoch, countsAsFactCheck)) {
    blockers.push(
      formatVerificationFixRequirement(
        "FAILED CHECK",
        `Your last \`${failed.checkId}\` failed and nothing was written since: ${failed.summary}`,
        {
          followUp:
            "Fix the cause and run the check again, or say plainly in your answer that it still fails and why."
        }
      )
    );
  }
  return blockers;
}

/**
 * A browser verify asserts what the model chose to check; the other checks that
 * count are the tree facts that hold Done anyway (`checkBlocksDone`) — quality,
 * perf, contract and harness-authored behavioral checks stay heuristics. A skip
 * (infrastructure, verify-loop cap) or a partial (pre-existing failures) of the
 * same check on the same target answers a red run like a pass.
 */
function countsAsFactCheck(checkId: string): boolean {
  return checkId === "workspace_browser_verify" || checkBlocksDone(checkId);
}
