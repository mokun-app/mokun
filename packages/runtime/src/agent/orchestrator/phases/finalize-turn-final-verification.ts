/**
 * The final verification tier of the completion gates: auto-verify of the
 * outstanding plan before Done. Called by `runCompletionGates` once
 * `requiresFinalVerificationTier` holds; only fact checks (`checkBlocksDone`)
 * hold Done.
 */

import { harnessCheckEvents } from "../../harness-check-progress.js";
import { readFile } from "node:fs/promises";
import {
  presentChangedFiles,
  runHarnessAutoVerification,
  type HarnessAutoVerifyReport
} from "../../harness-auto-verify.js";
import { autoVerifyFailuresResolvedPredicate } from "../../harness-auto-verify-report.js";
import { tryAdvanceSliceFromAutoVerify } from "../slice-advance.js";
import { traceAutoVerifyChecks } from "../tool-call/tool-call-post-effects-write-verify.js";
import {
  buildOutstandingVerificationPlan,
  sliceRequiresBrowserVerification
} from "../../verification-router.js";
import { checkBlocksDone, shouldRunFinalAutoVerifyForTier } from "../../change-magnitude.js";
import { formatQaGateFailureStop } from "../../qa-gate.js";
import { decodeOpenWorkNote, unverifiedOpenWorkItem } from "../../done-arbitration.js";
import { retireRecoveryRunControl, setStructuredRunControl } from "../run-controls.js";
import {
  buildStructuredVerificationControl,
  renderVerificationEnablementControl
} from "../../verification-enablement.js";
import type { TurnContext, TurnOutcome } from "./types.js";
import { retryAfterRecovery, stopWithAnswer } from "./complete-turn.js";
import { completeAbortedTurn } from "./abort-summary.js";
import { verificationOptOut } from "./completion-verification.js";
import { acceptOpenWork, unverifiedSliceWork } from "./finalize-turn-open-work.js";
import type { CompletionGateOptions } from "./finalize-turn-qa-gate.js";
import { RECOVERY_BUDGETS } from "../../turn/run/recovery-budgets.js";

type EvidenceTier = Awaited<ReturnType<TurnContext["loopCtx"]["resolveDoneGateEvidenceTier"]>>;
type OutstandingAutoChecks = Awaited<
  ReturnType<typeof buildOutstandingVerificationPlan>
>["autoChecks"];

/** What the tier derived once and its parts share. */
interface FinalTierScope {
  changedFiles: string[];
  registryToolNames: string[];
  evidenceTier: EvidenceTier;
}

/** Runs the outstanding auto-checks; an outcome when they abort, fail past budget or send the run back. */
export async function runFinalVerificationTier(
  options: CompletionGateOptions
): Promise<TurnOutcome | null> {
  const { host, tctx } = options;
  const { loopCtx } = tctx;
  host.transitionTurn("verifying", "qa_gate");
  const changedFiles = presentChangedFiles(host.workspaceRoot, [
    ...loopCtx.files.filesModifiedThisSession.keys()
  ]);
  const registryToolNames = host.registry.all().map((tool) => tool.name);
  const evidenceTier = await loopCtx.resolveDoneGateEvidenceTier(host.workspaceRoot);
  const scope: FinalTierScope = { changedFiles, registryToolNames, evidenceTier };

  // Outstanding checks the harness can run itself. Computed before the run
  // decision: a previous green final verify does not cover checks the plan
  // still lists.
  const outstandingAutoChecks = await outstandingAutoChecksFor(options, scope);
  if (!shouldRunFinalAutoVerify(tctx, evidenceTier, outstandingAutoChecks)) return null;
  return runFinalAutoVerify(options, scope, outstandingAutoChecks);
}

async function outstandingAutoChecksFor(
  options: CompletionGateOptions,
  scope: FinalTierScope
): Promise<OutstandingAutoChecks> {
  const { host, tctx } = options;
  const { loopCtx } = tctx;
  return (
    await buildOutstandingVerificationPlan({
      workspaceRoot: host.workspaceRoot,
      changedFiles: scope.changedFiles,
      registryToolNames: scope.registryToolNames,
      state: loopCtx.qaGateState,
      readFileUtf8: async (absPath) => readFile(absPath, "utf8"),
      evidenceLedger: loopCtx.evidenceLedger,
      evidenceTier: scope.evidenceTier,
      actClass: loopCtx.taskHarness.actClass,
      qualityPassRequested: loopCtx.taskHarness.qualityPassRequested,
      sliceRequiresBrowser: sliceRequiresBrowserVerification(loopCtx.plan.slicePlanState)
    })
  ).autoChecks;
}

/** The plan is already tier-filtered, so outstanding checks run at any tier. */
function shouldRunFinalAutoVerify(
  tctx: Pick<TurnContext, "loopCtx" | "modelProfile">,
  evidenceTier: EvidenceTier,
  outstandingAutoChecks: OutstandingAutoChecks
): boolean {
  const { loopCtx, modelProfile } = tctx;
  return (
    outstandingAutoChecks.length > 0 ||
    (shouldRunFinalAutoVerifyForTier(evidenceTier) &&
      (modelProfile.verification === "eager" ||
        loopCtx.verify.filesChangedSinceLastAutoVerify ||
        !loopCtx.verify.lastFinalAutoVerifyPassed))
  );
}

async function runFinalAutoVerify(
  options: CompletionGateOptions,
  scope: FinalTierScope,
  outstandingAutoChecks: OutstandingAutoChecks
): Promise<TurnOutcome | null> {
  const { host, tctx, assistantText } = options;
  const { loopCtx } = tctx;
  const { changedFiles, registryToolNames, evidenceTier } = scope;
  const autoReport = await runHarnessAutoVerification({
    workspaceRoot: host.workspaceRoot,
    changedFiles,
    state: loopCtx.qaGateState,
    milestone: "final",
    registryToolNames,
    explicitChecks: outstandingAutoChecks,
    evidenceLedger: loopCtx.evidenceLedger,
    agentId: host.id,
    sessionDelta: loopCtx.qualitySessionDelta(),
    evidenceTier,
    actClass: loopCtx.taskHarness.actClass,
    qualityPassRequested: loopCtx.taskHarness.qualityPassRequested,
    sliceRequiresBrowser: sliceRequiresBrowserVerification(loopCtx.plan.slicePlanState),
    attributionHost: host,
    baselineMemo: loopCtx.baselineMemo,
    abortSignal: tctx.abortSignal,
    onProgress: harnessCheckEvents(host)
  });
  if (autoReport.aborted) {
    // Standard abort completion: commits the deferred answer + cancel summary.
    return completeAbortedTurn(host, tctx, assistantText);
  }
  traceAutoVerifyChecks(
    {
      traceRecorder: host.traceRecorder,
      traceSubmitId: host.submitInput.traceSubmitId,
      agentId: host.id
    },
    autoReport
  );
  loopCtx.verify.noteFinalAutoVerifyRan();
  // Only fact checks hold Done (`checkBlocksDone`); heuristic findings stay
  // in the report and the evidence ledger without retrying the turn.
  const blockingFailures = autoReport.results.filter(
    (result) => !result.skipped && !result.success && checkBlocksDone(result.check)
  );
  loopCtx.verify.recordFinalAutoVerify(blockingFailures.length === 0);
  await loopCtx.flushEvidence();
  await advanceSliceFromFinalReport(options, scope, autoReport);
  if (autoReport.results.length > 0) {
    if (blockingFailures.length === 0) {
      // Lifecycle-recorded retirement (withRunControls owns the delete).
      retireRecoveryRunControl(host, "auto-verify");
    } else {
      return retryOrStopOnFailedFinalVerify(options, scope, autoReport, blockingFailures);
    }
  }
  return null;
}

async function advanceSliceFromFinalReport(
  options: CompletionGateOptions,
  scope: FinalTierScope,
  autoReport: HarnessAutoVerifyReport
): Promise<void> {
  const { host, tctx } = options;
  const { loopCtx } = tctx;
  if (!loopCtx.plan.slicePlanState || autoReport.results.length === 0) return;
  const advance = await tryAdvanceSliceFromAutoVerify({
    slicePlanState: loopCtx.plan.slicePlanState,
    ledger: loopCtx.evidenceLedger,
    workspaceRoot: host.workspaceRoot,
    workplanScope: loopCtx.workplanScope,
    changedFiles: scope.changedFiles,
    requirements: loopCtx.requirementStore,
    results: autoReport.results,
    registryToolNames: scope.registryToolNames
  });
  if (advance.systemMessage) {
    host.history.addSystemNoticeOnce(advance.systemMessage);
  }
  if (advance.advanced) {
    loopCtx.plan.setSlicePlan(advance.nextState);
  }
}

/**
 * A fact check failed at Done: another turn under the verification control, or
 * a harness stop once the budget is spent. A check that did not run is not a
 * fact the model can repair, and the harness already holds the list: the answer
 * is delivered at once with the unverified parts listed.
 */
async function retryOrStopOnFailedFinalVerify(
  options: CompletionGateOptions,
  scope: FinalTierScope,
  autoReport: HarnessAutoVerifyReport,
  blockingFailures: HarnessAutoVerifyReport["results"]
): Promise<TurnOutcome | null> {
  const { host, tctx } = options;
  const { loopCtx } = tctx;
  const control = buildStructuredVerificationControl({
    report: autoReport,
    summary: "Final auto-verification found remaining failures."
  });
  if (control.notChecked) return acceptUncheckedVerification(options, scope, blockingFailures);
  const modelFacing = renderVerificationEnablementControl(
    control,
    loopCtx.taskHarness.servingClass
  );
  const recovery = host.recordOutcomeAwareQaNudge({
    subject: "final_auto_verify",
    cause: modelFacing,
    fingerprint: control.fingerprint,
    loopCtx
  });
  if (!recovery.allowed) return stopForQaFailure(options, autoReport.message, recovery.attempt);
  // Arm only after the budget verdict allows another turn.
  loopCtx.armRecoveryMode(control.mode);
  // One dominant voice; retires once every failed check has newer passing
  // evidence from ANY producer, so a stale list cannot starve follow-ups.
  setStructuredRunControl(
    host,
    "auto-verify",
    { kind: "text", family: "recovery", summary: modelFacing },
    {
      isResolved: autoVerifyFailuresResolvedPredicate(loopCtx.evidenceLedger, blockingFailures)
    }
  );
  // A failed verification invalidates "verified progress": nothing may
  // keep treating this tree as verified (scaffold-established evidence,
  // recovery evidence scope) while `verification_blocked` is armed.
  loopCtx.verify.clearHarnessVerified();
  options.discardCurrentAssistantTurn("verification_incomplete");
  return retryAfterRecovery(recovery);
}

/** Delivers the answer with the parts that did not run listed beside the open work. */
async function acceptUncheckedVerification(
  options: CompletionGateOptions,
  scope: FinalTierScope,
  blockingFailures: HarnessAutoVerifyReport["results"]
): Promise<TurnOutcome | null> {
  const { host, tctx } = options;
  const { loopCtx } = tctx;
  const unverified = blockingFailures.flatMap((result) =>
    (result.notChecked ?? []).map((part) => unverifiedOpenWorkItem(part.check, part.reason))
  );
  const earlier = decodeOpenWorkNote(loopCtx.steering.openWorkAcceptedNote)?.items ?? [];
  // The gate before this tier may not have named the slices left unverified.
  const slices = (await unverifiedSliceWork(host.workspaceRoot, loopCtx, scope.changedFiles)).items;
  const named = new Set(earlier.map((item) => item.content));
  const items = [...earlier, ...slices.filter((item) => !named.has(item.content)), ...unverified];
  retireRecoveryRunControl(host, "auto-verify");
  const accepted = acceptOpenWork(options, items, "accept_budget_spent");
  // Held: the note rides on the delivery once final verification settles.
  return accepted.kind === "yield_passed" ? null : accepted;
}

function stopForQaFailure(
  options: CompletionGateOptions,
  details: string,
  attempts?: number
): TurnOutcome {
  const { host, tctx, assistantText } = options;
  const counted =
    typeof attempts === "number" && attempts > 0
      ? Math.floor(attempts)
      : RECOVERY_BUDGETS.qaGate.limit;
  const status = formatQaGateFailureStop(details, counted);
  // Blocked soft-stop. Every failed attempt that came back here followed a
  // text-only report the gate kept visible, so from the second attempt on the
  // user already read the model's report: the status rides beneath it alone.
  // Only a first-failure stop carries the draft (unverified) as its one copy.
  // The blocked outcome prevents a later max-turns double-fire.
  return stopWithAnswer(
    host,
    tctx,
    status,
    "qa_exhausted_status",
    verificationOptOut("harness_stop"),
    counted > 1 ? "" : assistantText
  );
}
