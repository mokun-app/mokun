import {
  outcomeFromVerificationResult,
  preexistingFailureResult,
  recordVerificationEvidence
} from "../../evidence/verification-evidence.js";
import { hasFreshVerificationSatisfied } from "../../evidence/verification-freshness.js";
import { QA_CODE_FILE_RE } from "../../qa-gate.js";
import { runWithUserCommandAbort } from "../../../sandbox/run-user-command.js";
import {
  detectWorkspaceManifest,
  workspaceRunnablePreflight
} from "../../../tools/runnable-preflight.js";
import { checkResultText } from "../../turn/run/done-check-baseline.js";
import {
  type DoneCheckFailure,
  type DoneCheckGateOptions,
  formatOwnFailures,
  noteDetailOf,
  ownFailures
} from "./finalize-turn-done-check-failures.js";
import { RECOVERY_BUDGETS } from "../../turn/run/recovery-budgets.js";

export const PROJECT_COMPILE_CHECK_ID = RECOVERY_BUDGETS.projectCompile.budgetKey;

export async function runProjectCompileFloor(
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
    budget: RECOVERY_BUDGETS.projectCompile,
    noteLabel: "Project compile/type check",
    noteDetail: noteDetailOf(own)
  };
}
