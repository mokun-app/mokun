/**
 * QA/evidence cluster of applyRegularToolPostEffects: mark QA-relevant tool
 * calls, record verification evidence, track shell-touched paths (with
 * out-of-slice remediation), skill-build recovery state, and the
 * `project_map` "check" action result.
 */

import {
  isPassingGreenProgressCheck,
  recordVerificationEvidence
} from "../../evidence/verification-evidence.js";
import { markPathsAfterWrites } from "../../project-map/index.js";
import { parseShellEffects, shellEffectPaths } from "../../../tools/shell/shell-effects.js";
import {
  evaluateSkillBuildRecoveryState,
  extractShellResultExitCode,
  shellResultOutputText
} from "../../../skills/skill-build-recovery.js";
import { remediateOutOfSliceShellEffects } from "../shell-slice-remediation.js";
import { isToolError } from "../../turn/tool-call/tool-result-report.js";
import {
  type PostEffectContext,
  SHELL_TOOLS,
  shellResultExitedZero
} from "./tool-call-post-effects-context.js";
import {
  dynamicEvidenceScope,
  RECOVERY_EVIDENCE_SCOPE
} from "../../policy/recovery/recovery-evidence-scope.js";
import { parseNormalizedToolArguments } from "../../dialect/tool-arg-normalize.js";
import { hashEvidenceSubjects, hashEvidenceValue } from "../../evidence/evidence-ledger.js";

/**
 * Shell-authored writes: book them, remediate out-of-slice ones, mark the project map.
 * What git brought is not the run's work, so no check of it holds the answer.
 */
async function bookShellTouchedPaths(ctx: PostEffectContext): Promise<void> {
  const { regularCalls, results, loopCtx, workspaceRoot, sink } = ctx;

  const shellTouchedPaths: string[] = [];
  for (let i = 0; i < regularCalls.length; i++) {
    const tc = regularCalls[i]!;
    const res = results[i];
    if (!res || !SHELL_TOOLS.has(tc.function.name)) continue;
    const effects = parseShellEffects(res.content);
    if (!effects) continue;
    for (const written of [...effects.touched, ...effects.deleted]) {
      loopCtx.files.noteFileWrite(written, tc.function.name);
    }
    for (const arrived of effects.broughtByGit ?? []) loopCtx.files.noteFileArrived(arrived);
    shellTouchedPaths.push(...shellEffectPaths(effects));
    if (loopCtx.plan.slicePlanState) {
      const remediation = remediateOutOfSliceShellEffects({
        workspaceRoot,
        slicePlanState: loopCtx.plan.slicePlanState,
        effects
      });
      if (remediation.control) {
        sink.addStructuredControl("slice-scope", remediation.control, { oneShot: true });
      }
    }
  }
  if (shellTouchedPaths.length > 0) {
    // Shell-authored writes (heredoc, git apply) change the workspace
    // the same way WRITE_TOOLS do — reset the repetition rings so the next
    // identical verify is not treated as a loop.
    ctx.loopGuard?.notchWorkspaceMutation();
    loopCtx.verify.noteWorkspaceChanged();
    await markPathsAfterWrites(workspaceRoot, [...new Set(shellTouchedPaths)]);
  }
}

/** Failing tests a result reports structurally become a `fail` record on the written files. */
async function appendFailingTestCatalog(ctx: PostEffectContext): Promise<void> {
  const { results, loopCtx, workspaceRoot } = ctx;
  for (const result of results) {
    const failingTests = result.structuredEvidence?.failingTests;
    if (!failingTests?.length) continue;
    const subject = [...loopCtx.files.filesModifiedThisSession.keys()].sort();
    loopCtx.evidenceLedger.append({
      checkId: "shell_test_failure_catalog",
      checkVersion: "1",
      subject,
      outcome: "fail",
      summary: `Failing tests: ${JSON.stringify(failingTests)}`,
      failingTests: [...failingTests],
      identity: {
        subjectHashes: await hashEvidenceSubjects(workspaceRoot, subject),
        checkArgsHash: hashEvidenceValue({ tool: result.name, failingTests }),
        epoch: ctx.traceSubmitId ?? "shell-test-run"
      },
      ...(ctx.agentId ? { agentId: ctx.agentId } : {}),
      ...(ctx.parentId ? { parentId: ctx.parentId } : {})
    });
  }
}

/** A skill build / verify script opens or clears its recovery obligation. */
function trackSkillBuildRecovery(ctx: PostEffectContext): void {
  const { regularCalls, results, loopCtx, sink } = ctx;
  for (let i = 0; i < regularCalls.length; i++) {
    const tc = regularCalls[i]!;
    const res = results[i];
    if (!res || !SHELL_TOOLS.has(tc.function.name) || isToolError(res.content)) continue;
    const args = parseNormalizedToolArguments(tc.function.arguments) as { command?: unknown };
    const command = typeof args.command === "string" ? args.command : "";
    if (!command) continue;
    const exitCode = shellResultExitedZero(res) ? 0 : extractShellResultExitCode(res.content);
    const output = shellResultOutputText(res.content);
    const recovery = evaluateSkillBuildRecoveryState(command, exitCode, output);
    if (recovery.blockingOpen) {
      loopCtx.qaGateState.skillBuildRecoveryOpen = true;
      loopCtx.qaGateState.skillBuildRecoveryScript = recovery.scriptKey;
      if (recovery.summary) {
        loopCtx.qaGateState.skillBuildRecoverySummary = recovery.summary;
      }
      sink.addStructuredControl?.("skill-build-recovery", {
        kind: "advisory",
        family: "verification_follow_up",
        summary: "A skill build/verify script reported blocking issues.",
        requiredNextAction:
          "fix the source under `skill_output/` per SKILL.md, rerun the build/verify script, then continue",
        forbiddenPatterns: ["declaring done while this recovery is open"],
        allowedToolFamilies: ["repair edit", "targeted verification"],
        exitCondition: "the blocking skill build recovery is cleared",
        evidenceScope: recovery.summary
          ? dynamicEvidenceScope([recovery.summary])
          : RECOVERY_EVIDENCE_SCOPE.skillBuildVerification
      });
    } else if (
      recovery.cleared &&
      loopCtx.qaGateState.skillBuildRecoveryOpen &&
      loopCtx.qaGateState.skillBuildRecoveryScript === recovery.scriptKey
    ) {
      // Only a clean rerun of the script that opened the obligation is evidence.
      loopCtx.qaGateState.skillBuildRecoveryOpen = false;
      delete loopCtx.qaGateState.skillBuildRecoverySummary;
      delete loopCtx.qaGateState.skillBuildRecoveryScript;
      sink.retireRunControl?.("skill-build-recovery");
    }
  }
}

/** Record QA marks, evidence, shell-touched paths, and skill-build recovery state. */
export async function applyQaEvidenceAndShellEffects(ctx: PostEffectContext): Promise<void> {
  const { regularCalls, results, loopCtx, workspaceRoot, sink } = ctx;

  // Shell-authored writes are booked before the evidence below reads the ledger.
  await bookShellTouchedPaths(ctx);

  await recordVerificationEvidence({
    ledger: loopCtx.evidenceLedger,
    workspaceRoot,
    subjects: [...loopCtx.files.filesModifiedThisSession.keys()],
    results: regularCalls.map((tc, index) => {
      const openedFiles = results[index]?.openedFiles;
      return {
        name: tc.function.name,
        content: results[index]?.content ?? "",
        args: tc.function.arguments,
        ...(openedFiles ? { openedFiles } : {})
      };
    }),
    modelCall: { writeEpoch: loopCtx.files.writeEpoch() },
    ...(ctx.agentId ? { agentId: ctx.agentId } : {}),
    ...(ctx.parentId ? { parentId: ctx.parentId } : {})
  });
  await appendFailingTestCatalog(ctx);
  await loopCtx.flushEvidence();

  const greenProgress = results.some((res) => isPassingGreenProgressCheck(res.name, res.content));
  if (greenProgress) {
    loopCtx.verify.noteHarnessVerified();
    if (loopCtx.activeRecoveryMode?.requiredNextAction === "write_known_path") {
      loopCtx.clearRecoveryMode();
      sink.retireRunControl?.("recovery-mode");
    }
  }

  trackSkillBuildRecovery(ctx);
}
