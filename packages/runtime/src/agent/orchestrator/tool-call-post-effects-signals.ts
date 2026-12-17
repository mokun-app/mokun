/**
 * Small independent signal-tracking clusters of applyRegularToolPostEffects:
 * stack-bootstrap result flags and `workspace_verify_project` recorded onto QA state.
 */

import { parseProjectVerifyResult } from "../../tools/project-verify-result.js";
import {
  expandShellCommandSegments,
  isPackageManagerInstallSegment
} from "../../tools/shell-command-segments.js";
import { extractShellResultExitCode } from "../../skills/skill-build-recovery.js";
import { isScaffoldEstablished } from "../../tools/stack-bootstrap/scaffold-guard.js";
import { shellCommandFromToolCall } from "./discovery-craft-policy.js";
import {
  shellCommandLooksLikeNpmViewLoop,
  type ThrashStrictnessAccumulator
} from "../thrash-strictness-accumulator.js";
import { buildVerificationBlockedRecoveryMode } from "./recovery-mode.js";
import { isToolError } from "./tool-executor.js";
import { resolveEffectiveShellToolName } from "../../tools/shell-task-actions.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { shellResultExitedZero, type PostEffectContext } from "./tool-call-post-effects-context.js";

function noteScaffoldProgress(ctx: PostEffectContext): void {
  ctx.loopCtx.onScaffoldProgress?.();
}

/** Record scaffold thrash signals onto the session accumulator. */
export function applyScaffoldThrashSignals(ctx: PostEffectContext): void {
  const acc = ctx.loopCtx.thrashAccumulator;
  if (!acc) return;
  const { regularCalls, results } = ctx;

  for (let i = 0; i < regularCalls.length; i++) {
    const tc = regularCalls[i]!;
    const content = results[i]?.content;
    if (tc.function.name !== "shell_exec" && tc.function.name !== "shell_start") continue;
    const command = shellCommandFromToolCall(tc);
    if (!command?.trim()) continue;
    if (shellCommandLooksLikeNpmViewLoop(command)) {
      acc.recordNpmViewShell();
    }
    const exitCode = extractShellResultExitCode(content ?? "");
    if (exitCode === null || exitCode === 0) continue;
    for (const segment of expandShellCommandSegments(command)) {
      if (isPackageManagerInstallSegment(segment)) {
        acc.recordFailedInstall(segment.trim().slice(0, 120));
        break;
      }
    }
  }
}

export function recordManifestRewriteThrash(
  acc: ThrashStrictnessAccumulator | undefined,
  relPath: string,
  createdThisSession: boolean
): void {
  if (!acc || createdThisSession) return;
  acc.recordManifestRewrite(relPath);
}

function isTaskLifecycleCall(tc: PostEffectContext["regularCalls"][number]): boolean {
  const verb = resolveEffectiveShellToolName(tc.function.name, tc.function.arguments);
  return verb === "shell_wait" || verb === "shell_read";
}

function taskViewCommand(content: string): string | undefined {
  try {
    const { command } = JSON.parse(content) as { command?: unknown };
    return typeof command === "string" ? command : undefined;
  } catch (error) {
    noteSuppressedError("post-effects.taskViewCommand", error, "probe");
    return undefined;
  }
}

/** Record successful package-manager installs for scaffold-established detection. */
export async function applyToolchainInstallSignals(ctx: PostEffectContext): Promise<void> {
  const { regularCalls, results, loopCtx, workspaceRoot } = ctx;
  let sawSuccessfulInstall = false;
  for (let i = 0; i < regularCalls.length && !sawSuccessfulInstall; i++) {
    const tc = regularCalls[i]!;
    const result = results[i];
    if (!result || isToolError(result.content)) continue;
    // A background install is credited when its task settles: the task view
    // the model reads (wait / read) names the command and its exit code.
    const command = isTaskLifecycleCall(tc)
      ? taskViewCommand(result.content)
      : tc.function.name === "shell_exec" || tc.function.name === "shell_start"
        ? shellCommandFromToolCall(tc)
        : undefined;
    if (!command?.trim() || !shellResultExitedZero(result)) continue;
    sawSuccessfulInstall = expandShellCommandSegments(command).some(isPackageManagerInstallSegment);
  }
  if (!sawSuccessfulInstall) return;
  loopCtx.scaffold.noteToolchainInstall();
  const established = await isScaffoldEstablished({
    workspaceRoot,
    sessionSuccessfulToolchainInstall: true,
    harnessVerifiedProgress: loopCtx.verify.harnessVerifiedProgress,
    occupancy: loopCtx.taskHarness.occupancy
  });
  if (established) {
    loopCtx.scaffold.markEstablished();
    noteScaffoldProgress(ctx);
  }
}

/** Record the stack-bootstrap and workspace_verify_project tool results onto QA state. */
export function applyBootstrapAndVerifySignals(ctx: PostEffectContext): void {
  const { results, loopCtx, sink } = ctx;

  const bootstrapResult = results.find((res) => res.name === "workspace_bootstrap_stack");
  if (bootstrapResult && !isToolError(bootstrapResult.content)) {
    // Compat/detection only — mutation visibility comes from TOOL_EFFECTS write
    // path (collectSuccessfulWrites). Keep legacy glyphs for restored sessions.
    if (
      /^(?:OK:|\[✓\])|Already bootstrapped|node_modules present|bootstrapped\./i.test(
        bootstrapResult.content
      )
    ) {
      // `greenfield_bootstrap` resolves on this evidence in LoopTurnContext —
      // the same exit a hand-written scaffold + install reaches.
      loopCtx.scaffold.markEstablished();
      noteScaffoldProgress(ctx);
    }
  }

  const verifyResult = results.find((res) => res.name === "workspace_verify_project");
  if (verifyResult) {
    loopCtx.notes.release("slice_verify");
    const parsed = parseProjectVerifyResult(verifyResult.content);
    if (parsed.success) {
      // A passing project verify resolves only the verification recovery
      // voices: the partial branch below and the final auto-verify failure
      // list. Keep every unrelated recovery contract intact.
      if (loopCtx.activeRecoveryMode?.kind === "verification_blocked") {
        loopCtx.clearRecoveryMode();
      }
      sink.retireRunControl?.("verification-partial");
      sink.retireRunControl?.("auto-verify");
    } else if (parsed.partial && parsed.failed_checks.length === 0) {
      // Parts that could not run (no browser binary, no runner) are not a
      // finding: no edit makes them appear. The Done gate delivers them as
      // "not checked"; nothing here may demand a repair.
      sink.retireRunControl?.("verification-partial");
    } else if (parsed.partial) {
      const mode = buildVerificationBlockedRecoveryMode(
        `Verification failed: ${parsed.failed_checks.join(", ")}.`
      );
      loopCtx.armRecoveryMode(mode);
      sink.addStructuredControl("verification-partial", {
        kind: "recovery-mode",
        mode,
        evidence: parsed.summary
      });
    }
  }
}
