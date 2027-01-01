/**
 * Write-collection cluster of applyRegularToolPostEffects: gather the
 * successful writes from this batch, then run the immediate write-triggered
 * effects (stale-write recovery satisfaction, the write-ledger system message, and the
 * chat-artifact write ledger). Returns the write summary that
 * `tool-call-post-effects-write-verify.ts` needs for the heavier
 * verification pipeline, or `null` when nothing was written.
 */

import { leadingJsonText } from "../../../utils/json-in-text.js";
import { normalizeWorkspaceRelPath } from "../../../workspace/workspace-scan-utils.js";
import { isGreenfieldScaffoldPath } from "../../../tools/stack-bootstrap/scaffold-guard.js";
import { isMatchingRecoveryPath } from "../../policy/anchor-recovery-policy.js";
import { isHarnessScratchPath } from "../../../workspace/harness-owned-paths.js";
import {
  fingerprintAppendContent,
  parseWriteToolPaths
} from "../../turn/tool-call/tool-call-parsing.js";
import { buildWriteLedgerMessage } from "../../turn/write/write-ledger-message.js";
import {
  buildWriteChurnRecoveryMode,
  shouldClearRecoveryOnSuccessfulWrite
} from "../../policy/recovery/recovery-mode.js";
import {
  callRunsProjectCode,
  formatChurnEvidence,
  isNoopWriteResult,
  recordWriteForChurn,
  type ChurnVerdict
} from "../../turn/write/write-churn-policy.js";
import { formatToolDiagnosticEnvelope } from "../../../tools/tool-result/tool-diagnostic-envelope.js";
import { resolveHarnessBudgetLimit } from "../../policy/harness-strictness.js";
import { EMPTY_LINE_BASELINE } from "../../line-fingerprint.js";
import { isToolError } from "../../turn/tool-call/tool-result-report.js";
import { callNeverRan } from "../turn-budget-rollback.js";
import { isPartialReplaceCommit } from "../../../tools/workspace/workspace-write.js";
import { type PostEffectContext, WRITE_TOOLS } from "./tool-call-post-effects-context.js";
import { clearEditRecoveryForPath } from "../edit-recovery-policy.js";
import { RECOVERY_EVIDENCE_SCOPE } from "../../policy/recovery/recovery-evidence-scope.js";
import {
  establishBuildPhaseScaffold,
  noteModelOwnedScaffold
} from "../build-phase-scaffold-policy.js";
import { resolveObservedWritePaths, toolCallWritesFiles } from "../../../tools/tool-effects.js";
import { isUnchangedWriteResult } from "../../../tools/write-result-contract.js";
import { parseNormalizedToolArguments } from "../../dialect/tool-arg-normalize.js";
import { RECOVERY_BUDGETS, withLimit } from "../../turn/run/recovery-budgets.js";

/** One observed write; `partial` marks a replace whose later hunks did not land. */
export type SuccessfulWrite = { path: string; tool: string; partial?: true };

export interface WriteBatchSummary {
  successfulWrites: SuccessfulWrite[];
  fileCount: number;
  changedPaths: string[];
}

const NOOP_REPLACE_MESSAGE =
  "Replace succeeded with 0 additions and 0 deletions. The file is unchanged — this is not verified progress.";

function annotateNoopReplaceResult(content: string): string {
  try {
    const json = leadingJsonText(content);
    const parsed = JSON.parse(json) as Record<string, unknown>;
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
    const annotated = JSON.stringify({
      ...parsed,
      diagnostic: JSON.parse(envelopeJson) as unknown,
      follow_up_diagnostics: [followUp]
    });
    return `${annotated}${content.trimStart().slice(json.length)}`;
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
    ...withLimit(
      RECOVERY_BUDGETS.writeChurn,
      resolveHarnessBudgetLimit({
        kind: "write_churn",
        servingClass: loopCtx.taskHarness.servingClass,
        goal: loopCtx.runGoal
      })
    ),
    cause: "an edit was reverted back to a state it already had",
    remedy: "try a materially different approach"
  });
  if (!budget.allowed) return;
  const mode = buildWriteChurnRecoveryMode(
    `An earlier edit was undone. ${evidence} Whatever you try next must be materially different from what you already undid.`,
    paths,
    RECOVERY_EVIDENCE_SCOPE.writesSinceVerify
  );
  sink.addStructuredControl(
    "write-churn",
    { kind: "recovery-mode", mode },
    { oneShot: true, ttlTurns: 2 }
  );
}

/**
 * Feed this batch's calls to the churn ledger in model order: a call that ran
 * project code counts as an observation, a directed edit is checked against
 * earlier ones. Every call is booked; the last revert carries the most paths.
 */
function detectWriteChurn(ctx: PostEffectContext): ChurnVerdict {
  let verdict: ChurnVerdict = { kind: "none" };
  for (const [index, tc] of ctx.regularCalls.entries()) {
    if (callRunsProjectCode(tc.function.name, tc.function.arguments)) {
      // A refused call ran nothing, so it observed nothing.
      if (!callNeverRan(ctx.results[index])) ctx.loopCtx.files.writeChurn.observations += 1;
      continue;
    }
    if (!WRITE_TOOLS.has(tc.function.name)) continue;
    const res = ctx.results[index];
    if (writeDidNotLand(res)) continue;
    if (res && isNoopWriteResult(res.content)) continue;
    const args = parseNormalizedToolArguments(tc.function.arguments, {
      toolName: tc.function.name
    });
    if (typeof args.path !== "string") continue;
    const next = recordWriteForChurn(ctx.loopCtx.files.writeChurn, {
      path: args.path,
      ...(typeof args.old_string === "string" ? { oldString: args.old_string } : {}),
      ...(typeof args.new_string === "string" ? { newString: args.new_string } : {})
    });
    if (next.kind !== "none") verdict = next;
  }
  return verdict;
}

/** The call never reached its tool, or the tool failed without landing a part of its edits. */
function writeDidNotLand(res: PostEffectContext["results"][number] | undefined): boolean {
  if (!res) return false;
  if (callNeverRan(res) || res.unrun) return true;
  return isToolError(res.content) && !isPartialReplaceCommit(res.content);
}

/** Paths a call changed on disk; none for a failed, partial-less or no-op call. */
function landedWritePaths(
  tc: PostEffectContext["regularCalls"][number],
  res: PostEffectContext["results"][number] | undefined
): string[] | null {
  // Call-aware: selector frontdoors (web_fetch mode:"collect") write per call.
  if (!toolCallWritesFiles(tc.function.name, tc.function.arguments)) return null;
  if (writeDidNotLand(res)) return null;
  if (res && isNoopWriteResult(res.content)) return null;
  return resolveObservedWritePaths({
    toolName: tc.function.name,
    argumentsJson: tc.function.arguments,
    resultContent: res?.content ?? ""
  });
}

/**
 * Books every observed tool write into the run's file ledger. It runs before
 * the batch's evidence, workplan and slice evaluation read the ledger, so a
 * verify beside a create in one batch sees the file the create wrote.
 */
export function bookObservedToolWrites(ctx: PostEffectContext): void {
  for (const [i, tc] of ctx.regularCalls.entries()) {
    try {
      for (const p of landedWritePaths(tc, ctx.results[i]) ?? []) {
        ctx.loopCtx.files.noteFileWrite(p, tc.function.name);
      }
    } catch (error) {
      console.warn("[post-effects] write booking failed:", error);
    }
  }
}

/** A write that succeeded resolves the standing contract it was asked for. */
function clearRecoveryByWrite(ctx: PostEffectContext, completedPaths: string[]): void {
  if (shouldClearRecoveryOnSuccessfulWrite(ctx.loopCtx.activeRecoveryMode, completedPaths)) {
    ctx.loopCtx.clearRecoveryMode();
  }
}

/** A write on the guarded path repairs a stale-write obligation. */
function clearAnchorRecoveryByWrite(ctx: PostEffectContext, writtenPaths: string[]): void {
  const { qaGateState } = ctx.loopCtx;
  if (!qaGateState.anchorRecoveryRequired) return;
  // The write tool re-checks freshness itself, so a write it accepted on the
  // guarded path is the repair — no harness-side read bookkeeping required.
  if (!writtenPaths.some((p) => isMatchingRecoveryPath(p, qaGateState.anchorRecoveryPath))) return;
  qaGateState.anchorRecoveryRequired = false;
  delete qaGateState.anchorRecoveryPath;
  // Retire the dominant write-recovery control so verification_follow_ups
  // can occupy the slot on subsequent turns.
  ctx.sink.retireRunControl?.("write-recovery");
}

/**
 * A previewed call of a writing tool resolves the model's repair state as its
 * success would and starts the turn cycle over. Its paths come from its
 * arguments only, so a path-bound repair stands when the tool names its target
 * in its result alone. Nothing landed: no booking, check or workspace change.
 */
export function settlePreviewedWrites(ctx: PostEffectContext): void {
  const writes = ctx.regularCalls.filter(
    (tc, index) =>
      ctx.results[index]?.simulated && toolCallWritesFiles(tc.function.name, tc.function.arguments)
  );
  if (writes.length === 0) return;
  ctx.loopGuard?.notchPreviewedWrite(writes);
  const paths = writes.flatMap((tc) =>
    parseWriteToolPaths(tc.function.name, tc.function.arguments)
  );
  for (const p of paths) clearEditRecoveryForPath(ctx.loopCtx.editRecovery, p);
  clearRecoveryByWrite(ctx, paths);
  clearAnchorRecoveryByWrite(ctx, paths);
}

function collectSuccessfulWrites(ctx: PostEffectContext): SuccessfulWrite[] {
  const { regularCalls, results, loopCtx } = ctx;
  const successfulWrites: SuccessfulWrite[] = [];
  for (let i = 0; i < regularCalls.length; i++) {
    const tc = regularCalls[i]!;
    const res = results[i];
    // Call-aware: selector frontdoors (web_fetch mode:"collect") write per call.
    if (!toolCallWritesFiles(tc.function.name, tc.function.arguments)) continue;
    const partialCommit = Boolean(res && isPartialReplaceCommit(res.content));
    if (writeDidNotLand(res)) continue;
    try {
      // Changed nothing, whichever tool: not a write, so it never notches the
      // repetition rings below. A handler's own `unchanged` result already says so.
      if (res && isNoopWriteResult(res.content)) {
        if (!isUnchangedWriteResult(res.content)) {
          res.content = annotateNoopReplaceResult(res.content);
        }
        continue;
      }
      const paths = landedWritePaths(tc, res) ?? [];
      if (tc.function.name === "workspace_bootstrap_stack" && paths.length > 0) {
        establishBuildPhaseScaffold(
          loopCtx,
          paths.filter((p) => p.replace(/\\/g, "/") !== ".mokun/stack-bootstrap.json")
        );
      }
      const modelOwnedScaffoldPaths: string[] = [];
      for (const p of paths) {
        const rel = normalizeWorkspaceRelPath(p);
        if (!loopCtx.files.sessionFileLineBaseline.has(rel)) {
          if (
            tc.function.name === "workspace_create" ||
            tc.function.name === "workspace_bootstrap_stack"
          ) {
            loopCtx.files.sessionCreatedPaths.add(rel);
            loopCtx.files.sessionFileLineBaseline.set(rel, EMPTY_LINE_BASELINE);
          }
        }
        if (tc.function.name !== "workspace_bootstrap_stack" && isGreenfieldScaffoldPath(rel)) {
          modelOwnedScaffoldPaths.push(rel);
        }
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
            const fingerprints = loopCtx.files.appendFingerprintsByPath.get(p) ?? new Set<string>();
            fingerprints.add(fingerprint);
            loopCtx.files.appendFingerprintsByPath.set(p, fingerprints);
          }
        }
        successfulWrites.push({
          path: p,
          tool: tc.function.name,
          ...(partialCommit ? { partial: true as const } : {})
        });
      }
      if (modelOwnedScaffoldPaths.length > 0) {
        noteModelOwnedScaffold(loopCtx, modelOwnedScaffoldPaths);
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
export function collectAndAnnounceWrites(ctx: PostEffectContext): WriteBatchSummary | null {
  const { loopCtx, preferredEditFormat, isCodeMode, sink } = ctx;
  const successfulWrites = collectSuccessfulWrites(ctx);
  // Before the early return: a batch that only ran tests is still an observation.
  const churn = detectWriteChurn(ctx);
  if (successfulWrites.length === 0) return null;
  // A repeat after a write is not a repeat: the same verification command means
  // something different once the files under it changed. A write
  // that changed nothing is not in `successfulWrites`, so re-sending the same
  // deliverable stays a repeat.
  ctx.loopGuard?.notchWorkspaceMutation();
  // A partial replace did not land in full: it satisfies nothing for its own path.
  const completedPaths = successfulWrites.filter((w) => !w.partial).map((w) => w.path);
  if (completedPaths.length > 0) clearRecoveryByWrite(ctx, completedPaths);
  // After the generic clear, so a churn verdict from THIS batch survives it —
  // a write is exactly what a churning run keeps producing.
  armWriteChurnRecovery(ctx, churn);

  clearAnchorRecoveryByWrite(
    ctx,
    successfulWrites.map((w) => w.path)
  );
  sink.addSystemMessage(
    buildWriteLedgerMessage({
      writes: successfulWrites,
      isCodeMode,
      preferredEditFormat
    })
  );

  // Scratch under .mokun/tmp/ is not project source: it neither counts toward a
  // verification milestone nor makes the tree "changed since the last verify".
  const changedPaths = [...loopCtx.files.filesModifiedThisSession.keys()];
  const fileCount = changedPaths.filter((file) => !isHarnessScratchPath(file)).length;
  if (successfulWrites.some((write) => !isHarnessScratchPath(write.path))) {
    loopCtx.verify.noteAgentWrites();
  }

  return { successfulWrites, fileCount, changedPaths };
}
