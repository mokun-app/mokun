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
 * so the answer is delivered with the failure listed as residual work. The
 * compile floor still blocks there (a test file that does not compile is broken).
 */

import {
  hashEvidenceSubjects,
  hashEvidenceValue,
  type EvidenceLedger
} from "../../evidence/evidence-ledger.js";
import {
  hasFreshVerificationSatisfied,
  outcomeFromVerificationResult,
  preexistingFailureResult,
  recordVerificationEvidence
} from "../../evidence/verification-evidence.js";
import { decodeOpenWorkNote } from "../../done-arbitration.js";
import { HARNESS_STOP_QA_GATE } from "../../../display-catalog/harness-stop.js";
import { QA_CODE_FILE_RE } from "../../qa-gate.js";
import {
  runUserCommandDetailed,
  runWithUserCommandAbort
} from "../../../platform/run-user-command.js";
import { showsSandboxDenial } from "../../../tools/shell-sandbox/denial-signatures.js";
import {
  isTestableSourceChange,
  collectedNoTests,
  resolveAffectedTestCommand,
  testRunDeadline,
  type ResolvedProjectTest
} from "../../../tools/project-test-resolve.js";
import { environmentBlockedReason } from "../../../tools/test-environment.js";
import { isTestFilePath } from "../../../tools/workspace/workspace-scan-utils.js";
import { truncate } from "../../../utils/text-utils.js";
import {
  detectWorkspaceManifest,
  workspaceRunnablePreflight
} from "../../../tools/runnable-preflight.js";
import { RECOVERY_EVIDENCE_SCOPE } from "../../policy/recovery/recovery-evidence-scope.js";
import { buildVerificationBlockedRecoveryMode } from "../../policy/recovery/recovery-mode.js";
import { setStructuredRunControl, type RunControlHost } from "../run-controls.js";
import { retryAfterRecovery, stopWithAnswer } from "./complete-turn.js";
import type { CompletionGateHost } from "./finalize-turn-qa-gate.js";
import { verificationOptOut } from "./completion-verification.js";
import { acceptOpenWork } from "./finalize-turn-open-work.js";
import { attributeFailure, checkResultText, type CheckRerun } from "./done-check-baseline.js";
import type { OrchestratorHost, TurnContext, TurnOutcome } from "./types.js";

export const AFFECTED_TESTS_CHECK_ID = "affected_tests";
export const PROJECT_COMPILE_CHECK_ID = "stack_runnable_preflight";
export const AFFECTED_TESTS_RETRY_LIMIT = 3; // @provenance cap
export const PROJECT_COMPILE_RETRY_LIMIT = 3; // @provenance cap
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
const MAX_FAILURE_OUTPUT_CHARS = 2_400;
/**
 * Failure lines a delivered note quotes: enough to name the red check, short
 * enough to stay one list item.
 * @provenance design
 */
const NOTE_FAILURE_LINES = 3;
/**
 * Characters of those lines in the note.
 * @provenance cap
 */
const NOTE_FAILURE_CHARS = 240;

export type DoneCheckHost = RunControlHost &
  CompletionGateHost &
  Parameters<typeof stopWithAnswer>[0] &
  Pick<
    OrchestratorHost,
    "finalQaGateMode" | "preRunTree" | "recordRecovery" | "responseMode" | "workspaceRoot"
  >;

interface DoneCheckGateOptions {
  host: DoneCheckHost;
  tctx: TurnContext;
  discardCurrentAssistantTurn: (auditCode?: string) => boolean;
  assistantText: string;
}

interface DoneCheckFailure {
  checkId: string;
  causeCode: string;
  cause: string;
  remedy: string;
  headline: string;
  stopHeading: string;
  evidence: string;
  limit: number;
  /** What a delivered note calls the check, and the first failure lines it quotes. */
  noteLabel: string;
  noteDetail: string;
}

export async function runDoneAttemptChecksGate(
  options: DoneCheckGateOptions
): Promise<TurnOutcome | null> {
  const { host, tctx } = options;
  const { loopCtx } = tctx;
  // `host` runs the full tier for every change, `off` runs none; `major`
  // already runs the compile floor and the project verifier in the final tier.
  if (host.finalQaGateMode !== "proportional" || host.responseMode !== "code") return null;
  if (loopCtx.resolveDoneGateEvidenceTierSync() === "major") return null;
  const changed = [...new Set(loopCtx.filesModifiedThisSession.keys())].sort();
  if (changed.length === 0) return null;

  const compileFailure = await runProjectCompileFloor(options, changed);
  // Fails open; the completion tier settles an aborted signal as an aborted turn.
  if (compileFailure === "aborted") return null;
  if (compileFailure) return settleFailure(options, changed, compileFailure);

  const testFailure = await runAffectedTests(options, changed);
  if (testFailure) return settleFailure(options, changed, testFailure);
  return null;
}

/** Block Done on a red check unless the run only authored tests, then deliver it with a note. */
function settleFailure(
  options: DoneCheckGateOptions,
  changed: string[],
  failure: DoneCheckFailure
): TurnOutcome | null {
  if (failure.checkId !== AFFECTED_TESTS_CHECK_ID || !onlyTestSourcesChanged(changed)) {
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

/** The first failure lines as one list-item line. */
function noteDetailOf(own: readonly string[]): string {
  const lines = own.flatMap((entry) => entry.split("\n")).filter((line) => line.trim() !== "");
  return truncate(lines.slice(0, NOTE_FAILURE_LINES).join(" | "), NOTE_FAILURE_CHARS);
}

async function runProjectCompileFloor(
  options: DoneCheckGateOptions,
  changed: string[]
): Promise<DoneCheckFailure | "aborted" | null> {
  const { host, tctx } = options;
  const { evidenceLedger } = tctx.loopCtx;
  if (!changed.some((filePath) => QA_CODE_FILE_RE.test(filePath))) return null;
  if (detectWorkspaceManifest(host.workspaceRoot) === null) return null;
  const evidenceArgs = {
    ledger: evidenceLedger,
    workspaceRoot: host.workspaceRoot,
    checkId: PROJECT_COMPILE_CHECK_ID,
    subjects: changed
  };
  if (await hasFreshVerificationSatisfied(evidenceArgs)) return null;

  host.transitionTurn("verifying", "project_compile");
  let raw: string;
  try {
    raw = await runWithUserCommandAbort(tctx.abortSignal, () =>
      workspaceRunnablePreflight(host.workspaceRoot, false)
    );
  } catch (error) {
    console.warn("[done-checks] project compile check could not run:", error);
    return null;
  }
  if (tctx.abortSignal?.aborted) return "aborted";
  let own: string[] = [];
  if (outcomeFromVerificationResult(raw).outcome === "fail") {
    own = await ownFailures(
      options,
      changed,
      PROJECT_COMPILE_CHECK_ID,
      checkResultText(raw),
      async (root) => {
        const baseline = await workspaceRunnablePreflight(root, false);
        return {
          text: checkResultText(baseline),
          failed: outcomeFromVerificationResult(baseline).outcome === "fail"
        };
      }
    );
    if (own.length === 0) {
      // Only failures the project already had: recorded as satisfied for this
      // content so the unchanged tree is not re-checked at the next attempt.
      raw = preexistingFailureResult(
        "Compile/type check: only failures that existed before this run."
      );
    }
  }
  await recordVerificationEvidence({
    ledger: evidenceLedger,
    workspaceRoot: host.workspaceRoot,
    subjects: changed,
    results: [{ name: PROJECT_COMPILE_CHECK_ID, content: raw }]
  });
  if (own.length === 0) return null;
  const evidence = formatOwnFailures(own);
  return {
    checkId: PROJECT_COMPILE_CHECK_ID,
    causeCode: "project_compile_failed",
    cause: "project compile/type check failed",
    remedy: "fix the compile/type errors, then finish",
    headline: "The project no longer compiles / type-checks after your changes.",
    stopHeading: "Project compile/type check still fails:",
    evidence,
    limit: PROJECT_COMPILE_RETRY_LIMIT,
    noteLabel: "Project compile/type check",
    noteDetail: noteDetailOf(own)
  };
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
    root,
    testRunDeadline(resolved.label)
  );
  const result = outcome.result;
  if (!result) return null;
  return { text: `${result.stdout}\n${result.stderr}`, failed: result.code !== 0 };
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
  const checkArgsHash = hashEvidenceValue([resolved.command, ...resolved.args]);
  if (resolved.scope === "full" && isFullSuiteOverBudget(loopCtx.evidenceLedger, checkArgsHash)) {
    return null;
  }

  const identity = {
    subjectHashes: await hashEvidenceSubjects(host.workspaceRoot, changed),
    checkArgsHash,
    epoch: "workspace"
  };
  if (
    loopCtx.evidenceLedger.hasFreshPass({
      checkIds: [AFFECTED_TESTS_CHECK_ID],
      subject: changed,
      identity
    })
  ) {
    return null;
  }

  host.transitionTurn("verifying", "affected_tests");
  const started = Date.now();
  const outcome = await runWithUserCommandAbort(tctx.abortSignal, () =>
    runUserCommandDetailed(
      resolved.command,
      resolved.args,
      host.workspaceRoot,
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
  loopCtx.evidenceLedger.append({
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
  if (passed) return null;

  const tail = `${formatOwnFailures(own)}\n\n${output.slice(-MAX_FAILURE_OUTPUT_CHARS)}`;
  return {
    checkId: AFFECTED_TESTS_CHECK_ID,
    causeCode: "affected_tests_failed",
    cause: `${resolved.label} exited ${result.code}`,
    remedy: "fix the failing tests, then finish",
    headline: "Tests affected by your changes fail.",
    stopHeading: `Tests still fail (${resolved.label}):`,
    evidence: `$ ${[resolved.command, ...resolved.args].join(" ")}\n${tail}`,
    limit: AFFECTED_TESTS_RETRY_LIMIT,
    noteLabel: `Affected tests (${resolved.label})`,
    noteDetail: noteDetailOf(own)
  };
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

/**
 * The failure lines this run caused. Pre-existing ones are reported to the
 * user once (execution signal) and never block.
 */
async function ownFailures(
  options: DoneCheckGateOptions,
  changed: string[],
  checkId: string,
  postText: string,
  rerun: CheckRerun
): Promise<string[]> {
  const { host } = options;
  host.transitionTurn("verifying", `${checkId}_baseline`);
  let attribution;
  try {
    attribution = await attributeFailure({
      workspaceRoot: host.workspaceRoot,
      source: host.preRunTree,
      changedFiles: changed,
      postText,
      rerun
    });
  } catch (error) {
    console.warn(`[done-checks] could not attribute ${checkId} failures:`, error);
    return [postText.trim() || `${checkId} failed`];
  }
  return attribution.own;
}

function formatOwnFailures(own: readonly string[]): string {
  const shown = own.slice(0, 40).join("\n");
  return `Failures introduced by this run (${own.length}; pre-existing ones are not listed):\n${shown}`.slice(
    0,
    MAX_FAILURE_OUTPUT_CHARS
  );
}

function blockDone(
  options: DoneCheckGateOptions,
  changed: string[],
  failure: DoneCheckFailure
): TurnOutcome {
  const { host, tctx, assistantText } = options;
  const recovery = host.recordRecovery(
    {
      kind: "verify_nudge",
      subject: failure.checkId,
      causeCode: failure.causeCode,
      budgetKey: failure.checkId,
      cause: failure.cause,
      remedy: failure.remedy,
      scope: "submit"
    },
    failure.limit
  );
  if (!recovery.allowed) {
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
