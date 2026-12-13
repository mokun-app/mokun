/**
 * Write-collection cluster of applyRegularToolPostEffects: gather the
 * successful writes from this batch, then run the immediate write-triggered
 * effects (orphan stylesheet cleanup, stale-write recovery satisfaction,
 * the write-ledger system message, and the
 * chat-artifact write ledger). Returns the write summary that
 * `tool-call-post-effects-write-verify.ts` needs for the heavier
 * verification pipeline, or `null` when nothing was written.
 */

import { normalizeWorkspaceRelPath } from "../../tools/workspace-scan-utils.js";
import { removeOrphanBootstrapStylesheetIfStub } from "../../tools/stack-bootstrap/scaffold-fingerprint.js";
import { isGreenfieldScaffoldPath } from "../../tools/stack-bootstrap/scaffold-guard.js";
import { isMatchingRecoveryPath } from "./anchor-recovery-policy.js";
import { isHarnessScratchPath } from "../policy/path-boundary-policy.js";
import { fingerprintAppendContent } from "./tool-call-parsing.js";
import { buildWriteLedgerMessage } from "./write-ledger-message.js";
import {
  buildWriteChurnRecoveryMode,
  shouldClearRecoveryOnSuccessfulWrite
} from "./recovery-mode.js";
import {
  callRunsProjectCode,
  formatChurnEvidence,
  isNoopWriteResult,
  recordWriteForChurn,
  type ChurnVerdict
} from "./write-churn-policy.js";
import { formatToolDiagnosticEnvelope } from "../tool-diagnostic-envelope.js";
import { resolveHarnessBudgetLimit } from "../harness-strictness.js";
import { EMPTY_LINE_BASELINE } from "../line-fingerprint.js";
import { isToolError } from "./tool-executor.js";
import { isPartialReplaceCommit } from "../../tools/workspace-write.js";
import { type PostEffectContext, WRITE_TOOLS } from "./tool-call-post-effects-context.js";
import { clearEditRecoveryForPath } from "./edit-recovery-policy.js";
import { HISTORY_CHANNEL } from "./harness-message-channel.js";
import { RECOVERY_EVIDENCE_SCOPE } from "./recovery-evidence-scope.js";
import { establishBuildPhaseScaffold } from "./build-phase-scaffold-policy.js";
import { recordManifestRewriteThrash } from "./tool-call-post-effects-signals.js";
import {
  isUnchangedWriteResult,
  resolveObservedWritePaths,
  toolCallWritesFiles
} from "../../tools/tool-effects.js";
import { parseNormalizedToolArguments } from "../../tools/tool-arg-normalize.js";

export interface WriteBatchSummary {
  successfulWrites: Array<{ path: string; tool: string }>;
  fileCount: number;
  changedPaths: string[];
}

const NOOP_REPLACE_MESSAGE =
  "Replace succeeded with 0 additions and 0 deletions. The file is unchanged — this is not verified progress.";

function annotateNoopReplaceResult(content: string): string {
  try {
    const parsed = JSON.parse(content) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object") return content;
    const path = typeof parsed.path === "string" ? parsed.path : undefined;
    const envelopeJson = formatToolDiagnosticEnvelope({
      kind: "diagnostic",
      class: "noop_replace",
      severity: "warning",
      message: NOOP_REPLACE_MESSAGE,
      nextAction: "change_replacement_values",
      doNotRepeat: true,
      ...(path ? { evidence: { path } } : {})
    });
    const followUp: { message: string; nextAction: string; path?: string } = {
      message: NOOP_REPLACE_MESSAGE,
      nextAction: "change_replacement_values"
    };
    if (path) followUp.path = path;
    return JSON.stringify({
      ...parsed,
      diagnostic: JSON.parse(envelopeJson) as unknown,
      follow_up_diagnostics: [followUp]
    });
  } catch {
    return content;
  }
}

/**
 * A revert is one strategy steer, never a stop: undoing a change to try another
 * fix is ordinary debugging, and only a fact (a check, a blocker) ends a run.
 * The budget keeps the steer to one per episode.
 */
function armWriteChurnRecovery(ctx: PostEffectContext, verdict: ChurnVerdict): void {
  if (verdict.kind === "none") return;
  const { loopCtx, requestLoopRecovery, sink } = ctx;
  const evidence = formatChurnEvidence(verdict);
  const paths = verdict.revertedPaths;
  // Churn owns its budget: booking it on loop_global made telemetry report
  // write churn as consecutive_tool_failures.
  const budget = requestLoopRecovery({
    subject: paths[0] ?? "workspace writes",
    causeCode: "write_churn",
    budgetKey: "write_churn",
    limit: resolveHarnessBudgetLimit({
      kind: "write_churn",
      servingClass: loopCtx.taskHarness.servingClass,
      goal: loopCtx.runGoal
    }),
    cause: "an edit was reverted back to a state it already had",
    remedy: "try a materially different approach"
  });
  if (!budget.allowed) return;
  const mode = buildWriteChurnRecoveryMode(
    `An earlier edit was undone. ${evidence} Whatever you try next must be materially different from what you already undid.`,
    paths,
    RECOVERY_EVIDENCE_SCOPE.writesSinceVerify
  );
  loopCtx.armRecoveryMode(mode);
  sink.addStructuredControl(
    "write-churn",
    { kind: "recovery-mode", mode },
    { oneShot: true, ttlTurns: 2 }
  );
}

/**
 * Feed this batch's calls to the churn ledger in model order: a call that ran
 * project code counts as an observation, a directed edit is checked against
 * earlier ones; strongest verdict wins.
 */
function detectWriteChurn(ctx: PostEffectContext): ChurnVerdict {
  let verdict: ChurnVerdict = { kind: "none" };
  for (const [index, tc] of ctx.regularCalls.entries()) {
    if (callRunsProjectCode(tc.function.name, tc.function.arguments)) {
      ctx.loopCtx.writeChurn.observations += 1;
      continue;
    }
    if (!WRITE_TOOLS.has(tc.function.name)) continue;
    const res = ctx.results[index];
    if (res && isToolError(res.content) && !isPartialReplaceCommit(res.content)) continue;
    if (res && isNoopWriteResult(res.content)) continue;
    const args = parseNormalizedToolArguments(tc.function.arguments, {
      toolName: tc.function.name
    });
    if (typeof args.path !== "string") continue;
    const next = recordWriteForChurn(ctx.loopCtx.writeChurn, {
      path: args.path,
      ...(typeof args.old_string === "string" ? { oldString: args.old_string } : {}),
      ...(typeof args.new_string === "string" ? { newString: args.new_string } : {})
    });
    if (next.kind === "revert") return next;
    if (next.kind !== "none") verdict = next;
  }
  return verdict;
}

function collectSuccessfulWrites(ctx: PostEffectContext): Array<{ path: string; tool: string }> {
  const { regularCalls, results, loopCtx } = ctx;
  const successfulWrites: Array<{ path: string; tool: string }> = [];
  for (let i = 0; i < regularCalls.length; i++) {
    const tc = regularCalls[i]!;
    const res = results[i];
    // Call-aware: selector frontdoors (web_fetch mode:"collect") write per call.
    if (!toolCallWritesFiles(tc.function.name, tc.function.arguments)) continue;
    const partialCommit = Boolean(res && isPartialReplaceCommit(res.content));
    if (res && isToolError(res.content) && !partialCommit) continue;
    try {
      // Changed nothing, whichever tool: not a write, so it never notches the
      // repetition rings below. A handler's own `unchanged` result already says so.
      if (res && isNoopWriteResult(res.content)) {
        if (!isUnchangedWriteResult(res.content)) {
          res.content = annotateNoopReplaceResult(res.content);
        }
        continue;
      }
      const paths = resolveObservedWritePaths({
        toolName: tc.function.name,
        argumentsJson: tc.function.arguments,
        resultContent: res?.content ?? ""
      });
      if (tc.function.name === "workspace_bootstrap_stack" && paths.length > 0) {
        establishBuildPhaseScaffold(
          loopCtx,
          paths.filter((p) => p.replace(/\\/g, "/") !== ".mokun/stack-bootstrap.json")
        );
      }
      const modelOwnedScaffoldPaths: string[] = [];
      for (const p of paths) {
        const rel = normalizeWorkspaceRelPath(p);
        const createdThisSession =
          loopCtx.sessionCreatedPaths.has(rel) ||
          tc.function.name === "workspace_create" ||
          tc.function.name === "workspace_bootstrap_stack";
        loopCtx.noteFileWrite(p, tc.function.name);
        if (!loopCtx.sessionFileLineBaseline.has(rel)) {
          if (
            tc.function.name === "workspace_create" ||
            tc.function.name === "workspace_bootstrap_stack"
          ) {
            loopCtx.sessionCreatedPaths.add(rel);
            loopCtx.sessionFileLineBaseline.set(rel, EMPTY_LINE_BASELINE);
          }
        }
        if (tc.function.name !== "workspace_bootstrap_stack" && isGreenfieldScaffoldPath(rel)) {
          modelOwnedScaffoldPaths.push(rel);
          recordManifestRewriteThrash(loopCtx.thrashAccumulator, rel, createdThisSession);
        }
        loopCtx.modifiedPathReadCounts.set(p, 0);
        loopCtx.pathReadCountSinceWrite.set(p, 0);
        loopCtx.pathReadWindows.delete(p);
        // Prefix-commit still missed a later hunk — do not treat that as
        // proof the path is editable again.
        if (!partialCommit) {
          clearEditRecoveryForPath(loopCtx.editRecovery, p);
        }
        if (tc.function.name === "workspace_append") {
          const args = parseNormalizedToolArguments(tc.function.arguments, {
            toolName: tc.function.name
          });
          const fingerprint = fingerprintAppendContent(
            typeof args.content === "string" ? args.content : undefined
          );
          if (fingerprint) {
            const fingerprints = loopCtx.appendFingerprintsByPath.get(p) ?? new Set<string>();
            fingerprints.add(fingerprint);
            loopCtx.appendFingerprintsByPath.set(p, fingerprints);
          }
        }
        successfulWrites.push({ path: p, tool: tc.function.name });
      }
      if (modelOwnedScaffoldPaths.length > 0) {
        establishBuildPhaseScaffold(loopCtx, modelOwnedScaffoldPaths);
      }
    } catch (error) {
      console.warn("[post-effects] write accounting failed:", error);
    }
  }
  return successfulWrites;
}

/**
 * Collects this batch's successful writes and applies the immediate
 * write-triggered effects. Returns the write summary for the follow-up
 * verification pipeline, or `null` when nothing was written this batch.
 */
export async function collectAndAnnounceWrites(
  ctx: PostEffectContext
): Promise<WriteBatchSummary | null> {
  const { loopCtx, workspaceRoot, preferredEditFormat, isCodeMode, sink } = ctx;
  const successfulWrites = collectSuccessfulWrites(ctx);
  // Before the early return: a batch that only ran tests is still an observation.
  const churn = detectWriteChurn(ctx);
  if (successfulWrites.length === 0) return null;
  // A repeat after a write is not a repeat: the same verification command means
  // something different once the files under it changed. A write
  // that changed nothing is not in `successfulWrites`, so re-sending the same
  // deliverable stays a repeat.
  ctx.loopGuard?.notchWorkspaceMutation();
  if (
    shouldClearRecoveryOnSuccessfulWrite(loopCtx.activeRecoveryMode) &&
    !ctx.results.some((row) => isPartialReplaceCommit(row.content))
  ) {
    loopCtx.clearRecoveryMode();
  }
  // After the generic clear, so a churn verdict from THIS batch survives it —
  // a write is exactly what a churning run keeps producing.
  armWriteChurnRecovery(ctx, churn);

  const wroteMainCss = successfulWrites.some(
    (entry) => entry.path.replace(/\\/g, "/") === "css/main.css"
  );
  if (wroteMainCss) {
    const removed = await removeOrphanBootstrapStylesheetIfStub(workspaceRoot);
    if (removed) {
      loopCtx.noteFileWrite(removed, "scaffold_orphan_cleanup");
      sink.addSystemMessage(
        `[SCAFFOLD] Removed orphan bootstrap stylesheet \`${removed}\` after \`css/main.css\` was written. ` +
          `Keep a single CSS entry — update \`index.html\` if it still links the stub path.`,
        HISTORY_CHANNEL
      );
    }
  }
  if (loopCtx.qaGateState.anchorRecoveryRequired) {
    // The write tool re-checks freshness itself, so a write it accepted on the
    // guarded path is the repair — no harness-side read bookkeeping required.
    const recoveryWrite = successfulWrites.find((entry) =>
      isMatchingRecoveryPath(entry.path, loopCtx.qaGateState.anchorRecoveryPath)
    );
    if (recoveryWrite) {
      loopCtx.qaGateState.anchorRecoveryRequired = false;
      delete loopCtx.qaGateState.anchorRecoveryPath;
      // Retire the dominant write-recovery control so verification_follow_ups
      // can occupy the slot on subsequent turns.
      sink.retireRunControl?.("write-recovery");
    }
  }
  sink.addSystemMessage(
    buildWriteLedgerMessage({
      writes: successfulWrites,
      isCodeMode,
      preferredEditFormat
    }),
    HISTORY_CHANNEL
  );

  // Scratch under .mokun/tmp/ is not project source: it neither counts toward a
  // verification milestone nor makes the tree "changed since the last verify".
  const changedPaths = [...loopCtx.filesModifiedThisSession.keys()];
  const fileCount = changedPaths.filter((file) => !isHarnessScratchPath(file)).length;
  if (successfulWrites.some((write) => !isHarnessScratchPath(write.path))) {
    loopCtx.verify.noteAgentWrites();
  }

  return { successfulWrites, fileCount, changedPaths };
}
