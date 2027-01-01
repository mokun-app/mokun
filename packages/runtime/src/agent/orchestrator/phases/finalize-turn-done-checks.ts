/**
 * Done-attempt checks for ordinary changes.
 *
 * Under the proportional default the full final verification tier only runs
 * for `major` changes, so an ordinary 2–4-file fix would finish with no
 * project-wide check at all. This gate closes that gap narrowly, in order:
 *
 * 1. **Project compile floor** — the stack's whole-project compile/type check
 *    (`tsc --noEmit`, `cargo check`, `go vet`, …; the `stack_runnable_preflight`
 *    check). Per write batch the type signal comes from language-server
 *    post-edit diagnostics where they exist; the project-wide check runs here once per Done attempt.
 * 2. **Affected tests** — the tests the changed files can break (vitest related
 *    / jest --findRelatedTests / matching pytest files / touched Go packages,
 *    else the project's test command).
 *
 * Each pass is recorded as evidence keyed on the files' content, so an
 * unchanged tree never re-runs (and a per-batch compile pass already counts).
 * Failures go back to the model under a finite budget per check; exhaustion is
 * a harness stop that keeps the answer. Anything that cannot run fails open.
 *
 * A red affected-tests check is not a defect of the run when every changed
 * testable source is a test file: the run authored a report and broke nothing,
 * so the answer is delivered with the failure listed as residual work. The same
 * holds for tests that stay red on a tree the run left as it was after reading
 * the failure: the run ends with it on purpose (the user may have asked for
 * exactly that), and showing it again says nothing new. The compile floor
 * blocks in both cases.
 */

import {
  hashEvidenceSubjects,
  hashEvidenceValue,
  type EvidenceLedger
} from "../../evidence/evidence-ledger.js";
import { decodeOpenWorkNote } from "../../done-arbitration.js";
import { HARNESS_STOP_QA_GATE } from "../../../display-catalog/harness-stop.js";
import {
  runUserCommandDetailed,
  runWithUserCommandAbort
} from "../../../sandbox/run-user-command.js";
import { showsSandboxDenial } from "../../../sandbox/denial-signatures.js";
import { testRunDeadline, type ResolvedProjectTest } from "../../../tools/project-test-resolve.js";
import {
  isTestableSourceChange,
  resolveAffectedTestCommand,
  testCommandRoot
} from "../../../tools/project-test-affected.js";
import { collectedNoTests } from "../../../tools/project-test-python.js";
import { environmentBlockedReason } from "../../../tools/test-environment.js";
import { isTestFilePath } from "../../../workspace/workspace-scan-utils.js";
import { RECOVERY_EVIDENCE_SCOPE } from "../../policy/recovery/recovery-evidence-scope.js";
import { buildVerificationBlockedRecoveryMode } from "../../policy/recovery/recovery-mode.js";
import { setStructuredRunControl } from "../run-controls.js";
import { retryAfterRecovery, stopWithAnswer } from "./complete-turn.js";
import { verificationOptOut } from "./completion-verification.js";
import { acceptOpenWork } from "./finalize-turn-open-work.js";
import { type CheckRerun } from "../../turn/run/done-check-baseline.js";
import type { TurnOutcome } from "./types.js";
import { runProjectCompileFloor } from "./finalize-turn-compile-floor.js";
import {
  type DoneCheckFailure,
  type DoneCheckGateOptions,
  MAX_FAILURE_OUTPUT_CHARS,
  formatOwnFailures,
  noteDetailOf,
  ownFailures
} from "./finalize-turn-done-check-failures.js";
import { spendRecovery } from "../../turn/run/recovery-engine.js";
import { RECOVERY_BUDGETS } from "../../turn/run/recovery-budgets.js";

export const AFFECTED_TESTS_CHECK_ID = RECOVERY_BUDGETS.affectedTests.budgetKey;
// @provenance cap
/**
 * The full suite stands in for affected tests only while it is cheap enough to
 * run at every Done attempt. Once a run that was not cancelled took longer
 * (or timed out), later attempts skip it — the project's own CI owns slow
 * suites. The overrun is a record in the workspace's evidence ledger and
 * expires with its TTL; a cancel never counts.
 */
export const FULL_SUITE_DONE_BUDGET_MS = 90_000;
/**
 * How long a measured overrun keeps the full suite out of Done: a suite's
 * speed drifts slowly, so one day re-measures it without a run per attempt.
 * @provenance design
 */
const FULL_SUITE_OVER_BUDGET_TTL_MS = 86_400_000;
const FULL_SUITE_OVER_BUDGET_CHECK_ID = "affected_tests_full_over_budget";
export async function runDoneAttemptChecksGate(
  options: DoneCheckGateOptions
): Promise<TurnOutcome | null> {
  const { host, tctx } = options;
  const { loopCtx } = tctx;
  // `host` runs the full tier for every change, `off` runs none; `major`
  // already runs the compile floor and the project verifier in the final tier.
  if (host.finalQaGateMode !== "proportional" || host.responseMode !== "code") return null;
  if (loopCtx.resolveDoneGateEvidenceTierSync() === "major") return null;
  const changed = [...new Set(loopCtx.files.filesModifiedThisSession.keys())].sort();
  if (changed.length === 0) return null;

  const compileFailure = await runProjectCompileFloor(options, changed);
  // Fails open; the completion tier settles an aborted signal as an aborted turn.
  if (compileFailure === "aborted") return null;
  if (compileFailure) return settleFailure(options, changed, compileFailure);

  const testFailure = await runAffectedTests(options, changed);
  if (testFailure) return settleFailure(options, changed, testFailure);
  return null;
}

/** Block Done on a red check, or deliver the answer with the failure as a note (see the module note). */
function settleFailure(
  options: DoneCheckGateOptions,
  changed: string[],
  failure: DoneCheckFailure
): TurnOutcome | null {
  const delivers = failure.shownBefore === true || onlyTestSourcesChanged(changed);
  if (failure.checkId !== AFFECTED_TESTS_CHECK_ID || !delivers) {
    return blockDone(options, changed, failure);
  }
  const earlier =
    decodeOpenWorkNote(options.tctx.loopCtx.steering.openWorkAcceptedNote)?.items ?? [];
  const failing = { status: "failing", content: `${failure.noteLabel}: ${failure.noteDetail}` };
  const accepted = acceptOpenWork(options, [...earlier, failing], "accept_budget_spent");
  // Held for the final tier, which delivers the note with the answer.
  return accepted.kind === "yield_passed" ? null : accepted;
}

/** Testable sources exist and every one is a test file (docs and assets do not count either way). */
function onlyTestSourcesChanged(changed: readonly string[]): boolean {
  const sources = changed.filter(isTestableSourceChange);
  return sources.length > 0 && sources.every(isTestFilePath);
}

/**
 * The affected tests in another root (baseline or control tree). Only a run
 * that could not start is no measurement: one that failed on its environment
 * or the sandbox is what that environment does to these tests, and it is the
 * comparison that tells the live run's same failure apart from the change's.
 */
async function rerunAffectedTests(
  resolved: ResolvedProjectTest,
  root: string
): ReturnType<CheckRerun> {
  const outcome = await runUserCommandDetailed(
    resolved.command,
    resolved.args,
    testCommandRoot(root, resolved),
    testRunDeadline(resolved.label)
  );
  const result = outcome.result;
  if (!result) return null;
  return { text: `${result.stdout}\n${result.stderr}`, failed: result.code !== 0 };
}

type CommandResult = NonNullable<Awaited<ReturnType<typeof runUserCommandDetailed>>["result"]>;

function recordAffectedTestsOutcome(
  ledger: EvidenceLedger,
  run: {
    changed: string[];
    identity: Parameters<EvidenceLedger["append"]>[0]["identity"];
    resolved: ResolvedProjectTest & { scope: string };
    result: CommandResult;
    passed: boolean;
  }
): void {
  const { changed, identity, resolved, result, passed } = run;
  ledger.append({
    checkId: AFFECTED_TESTS_CHECK_ID,
    checkVersion: "1",
    subject: changed,
    outcome: passed ? "pass" : "fail",
    summary:
      result.code !== 0 && passed
        ? `${resolved.label} (${resolved.scope}) exit ${result.code}: only failures that existed before this run`
        : `${resolved.label} (${resolved.scope}) exit ${result.code}`,
    identity
  });
}

/** The red run as a done-check failure: this run's own failures first, then the output tail. */
function affectedTestsFailure(
  resolved: ResolvedProjectTest,
  exitCode: CommandResult["code"],
  output: string,
  own: Awaited<ReturnType<typeof ownFailures>>
): DoneCheckFailure {
  const tail = `${formatOwnFailures(own)}\n\n${output.slice(-MAX_FAILURE_OUTPUT_CHARS)}`;
  return {
    checkId: AFFECTED_TESTS_CHECK_ID,
    causeCode: "affected_tests_failed",
    cause: `${resolved.label} exited ${exitCode}`,
    remedy: "fix the failing tests, then finish",
    headline: "Tests affected by your changes fail.",
    stopHeading: `Tests still fail (${resolved.label}):`,
    evidence: `$ ${resolved.folder ? `cd ${resolved.folder} && ` : ""}${[resolved.command, ...resolved.args].join(" ")}\n${tail}`,
    budget: RECOVERY_BUDGETS.affectedTests,
    noteLabel: `Affected tests (${resolved.label})`,
    noteDetail: noteDetailOf(own)
  };
}

async function runAffectedTests(
  options: DoneCheckGateOptions,
  changed: string[]
): Promise<DoneCheckFailure | null> {
  const { host, tctx } = options;
  const { loopCtx } = tctx;
  let resolved;
  try {
    resolved = await resolveAffectedTestCommand(host.workspaceRoot, changed);
  } catch (error) {
    console.warn("[affected-tests] could not resolve a test command:", error);
    return null;
  }
  if ("skipped" in resolved) return null;
  const checkArgsHash = hashEvidenceValue([
    resolved.command,
    ...resolved.args,
    ...(resolved.folder ? [resolved.folder] : [])
  ]);
  if (resolved.scope === "full" && isFullSuiteOverBudget(loopCtx.evidenceLedger, checkArgsHash)) {
    return null;
  }

  const identity = {
    subjectHashes: await hashEvidenceSubjects(host.workspaceRoot, changed),
    checkArgsHash,
    epoch: "workspace"
  };
  const query = { checkIds: [AFFECTED_TESTS_CHECK_ID], subject: changed, identity };
  if (loopCtx.evidenceLedger.hasFreshPass(query)) return null;
  const shownBefore = loopCtx.evidenceLedger.hasFreshFailure(query);

  host.transitionTurn("verifying", "affected_tests");
  const started = Date.now();
  const outcome = await runWithUserCommandAbort(tctx.abortSignal, () =>
    runUserCommandDetailed(
      resolved.command,
      resolved.args,
      testCommandRoot(host.workspaceRoot, resolved),
      testRunDeadline(resolved.label)
    )
  );
  const result = outcome.result;
  if (
    resolved.scope === "full" &&
    !tctx.abortSignal?.aborted &&
    Date.now() - started > FULL_SUITE_DONE_BUDGET_MS
  ) {
    recordFullSuiteOverBudget(loopCtx.evidenceLedger, resolved.label, checkArgsHash);
  }
  // Could not run, timed out, cancelled, or found no tests: no verdict — fail open.
  if (!result || collectedNoTests(resolved.label, result.code)) return null;
  const output = `${result.stdout}\n${result.stderr}`.trim();
  // An environmental failure is not a fact about the code: not checked, fail open.
  // So is a run the OS sandbox denied something (a build copying a key fixture).
  if (result.code !== 0 && environmentBlockedReason(output)) return null;
  if (result.code !== 0 && outcome.containment && showsSandboxDenial(outcome.containment, output)) {
    return null;
  }
  const own =
    result.code === 0
      ? []
      : await ownFailures(options, changed, AFFECTED_TESTS_CHECK_ID, output, (root) =>
          rerunAffectedTests(resolved, root)
        );
  const passed = own.length === 0;
  recordAffectedTestsOutcome(loopCtx.evidenceLedger, {
    changed,
    identity,
    resolved,
    result,
    passed
  });
  if (passed) return null;

  return { ...affectedTestsFailure(resolved, result.code, output, own), shownBefore };
}

function isFullSuiteOverBudget(ledger: EvidenceLedger, checkArgsHash: string): boolean {
  const now = Date.now();
  return ledger.all().some((record) => {
    const { ttl } = record.identity;
    return (
      record.checkId === FULL_SUITE_OVER_BUDGET_CHECK_ID &&
      record.identity.checkArgsHash === checkArgsHash &&
      (ttl === undefined || record.at + ttl >= now)
    );
  });
}

function recordFullSuiteOverBudget(
  ledger: EvidenceLedger,
  label: string,
  checkArgsHash: string
): void {
  ledger.append({
    checkId: FULL_SUITE_OVER_BUDGET_CHECK_ID,
    checkVersion: "1",
    subject: [],
    outcome: "skip",
    summary: `${label} (full) ran longer than the ${FULL_SUITE_DONE_BUDGET_MS / 1000}s Done budget`,
    identity: {
      subjectHashes: {},
      checkArgsHash,
      epoch: "workspace",
      ttl: FULL_SUITE_OVER_BUDGET_TTL_MS
    }
  });
}

function blockDone(
  options: DoneCheckGateOptions,
  changed: string[],
  failure: DoneCheckFailure
): TurnOutcome {
  const { host, tctx, assistantText } = options;
  const recovery = spendRecovery(host, failure.budget, {
    kind: "verify_nudge",
    subject: failure.checkId,
    causeCode: failure.causeCode,
    cause: failure.cause,
    remedy: failure.remedy
  });
  if (!recovery.allowed) {
    // No discard: the stop text publishes the draft, so the answer appears there once.
    return stopWithAnswer(
      host,
      tctx,
      [HARNESS_STOP_QA_GATE(recovery.attempt), "", failure.stopHeading, failure.evidence].join(
        "\n"
      ),
      failure.checkId,
      verificationOptOut("harness_stop"),
      assistantText
    );
  }
  const mode = buildVerificationBlockedRecoveryMode(failure.headline, {
    subjectPaths: changed.slice(0, 12),
    evidenceScope: RECOVERY_EVIDENCE_SCOPE.outstandingVerification
  });
  setStructuredRunControl(
    host,
    failure.checkId === AFFECTED_TESTS_CHECK_ID ? "affected-tests" : "project-compile",
    { kind: "recovery-mode", mode, evidence: failure.evidence },
    { oneShot: true }
  );
  options.discardCurrentAssistantTurn(failure.causeCode);
  return retryAfterRecovery(recovery);
}
