/**
 * Small independent signal-tracking clusters of applyRegularToolPostEffects:
 * stack-bootstrap result flags and `workspace_verify_project` recorded onto QA state.
 */

import { leadingJsonText } from "../../../utils/json-in-text.js";
import { parseProjectVerifyResult } from "../../../tools/project-verify-result.js";
import {
  expandShellCommandSegments,
  isPackageManagerInstallSegment
} from "../../../sandbox/shell/shell-command-segments.js";
import { isScaffoldEstablished } from "../../../tools/stack-bootstrap/scaffold-guard.js";
import { shellCommandFromToolCall } from "../discovery-craft-policy.js";
import { buildVerificationBlockedRecoveryMode } from "../../policy/recovery/recovery-mode.js";
import { isToolError } from "../../turn/tool-call/tool-result-report.js";
import { resolveEffectiveShellToolName } from "../../../tools/shell/shell-task-actions.js";
import { noteSuppressedError } from "../../../utils/unknown-error.js";
import { shellResultExitedZero, type PostEffectContext } from "./tool-call-post-effects-context.js";

function noteScaffoldProgress(ctx: PostEffectContext): void {
  ctx.loopCtx.onScaffoldProgress?.();
}

function isTaskLifecycleCall(tc: PostEffectContext["regularCalls"][number]): boolean {
  const verb = resolveEffectiveShellToolName(tc.function.name, tc.function.arguments);
  return verb === "shell_wait" || verb === "shell_read";
}

function taskViewCommand(content: string): string | undefined {
  try {
    const { command } = JSON.parse(leadingJsonText(content)) as { command?: unknown };
    return typeof command === "string" ? command : undefined;
  } catch (error) {
    noteSuppressedError("tool-call-post-effects-signals.taskViewCommand", error, "probe");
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

/**
 * Record the stack-bootstrap and workspace_verify_project tool results onto QA
 * state. Every result of the batch counts, in model order: the last verify
 * decides what stays armed.
 */
export function applyBootstrapAndVerifySignals(ctx: PostEffectContext): void {
  const { results, loopCtx, sink } = ctx;

  // Compat/detection only — mutation visibility comes from TOOL_EFFECTS write
  // path (collectSuccessfulWrites). Keep legacy glyphs for restored sessions.
  const bootstrapped = results.some(
    (res) =>
      res.name === "workspace_bootstrap_stack" &&
      !isToolError(res.content) &&
      /^(?:OK:|\[✓\])|Already bootstrapped|node_modules present|bootstrapped\./i.test(res.content)
  );
  if (bootstrapped) {
    loopCtx.scaffold.markEstablished();
    noteScaffoldProgress(ctx);
  }

  for (const verifyResult of results) {
    if (verifyResult.name !== "workspace_verify_project") continue;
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
      sink.addStructuredControl("verification-partial", {
        kind: "recovery-mode",
        mode,
        evidence: parsed.summary
      });
    }
  }
}
