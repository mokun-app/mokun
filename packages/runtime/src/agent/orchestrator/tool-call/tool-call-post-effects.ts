/**
 * Post-tool-call effects for a regular (non-slice-plan-tool) tool batch.
 *
 * The actual effect logic is split by concern into sibling
 * `tool-call-post-effects-*.ts` modules (QA/evidence, workplan/slice
 * advance, edit recovery, research/verify signals, project hooks, writes +
 * post-write verification, and failure/loop-recovery). This file is the
 * thin orchestrator that runs each cluster in the original order and owns
 * the final PostToolTurnAction decision.
 */

import { applyQaEvidenceAndShellEffects } from "./tool-call-post-effects-qa-evidence.js";
import { applyBackgroundWaitEscalation } from "./tool-call-post-effects-background-wait.js";
import {
  applyShellEditHint,
  applyShellHarnessPathNote
} from "./tool-call-post-effects-shell-hint.js";
import { didOnlyRefuseAndNeverRun, rollbackDeniedBudgets } from "../turn-budget-rollback.js";
import { settleExploreBudgetAfterRefusals } from "./tool-call-pre-guards-explore-budget.js";
import {
  advanceSliceFromToolEvidence,
  applyWorkplanToolEffects
} from "./tool-call-post-effects-workplan.js";
import {
  applyEditFailureTracking,
  trackWorkspaceReadEffects
} from "./tool-call-post-effects-edit-recovery.js";
import {
  applyBootstrapAndVerifySignals,
  applyToolchainInstallSignals
} from "./tool-call-post-effects-signals.js";
import { applyBrowserVerifyRecoveryEffects } from "./tool-call-post-effects-browser-verify.js";
import { runPostToolBatchHook } from "./tool-call-post-effects-hooks.js";
import {
  bookObservedToolWrites,
  collectAndAnnounceWrites,
  settlePreviewedWrites
} from "./tool-call-post-effects-writes.js";
import { noteChangedTestDefinition } from "./tool-call-post-effects-test-definition.js";
import { applySiblingWriteNote } from "./tool-call-post-effects-sibling-writes.js";
import { applyRecoveryMoveExit } from "../recovery/recovery-mode-exit.js";
import { applyPostWriteVerification } from "./tool-call-post-effects-write-verify.js";
import { applyFailureLoopRecovery } from "./tool-call-post-effects-loop-failure.js";
import { applyDiscoveryCraftPostEffects } from "./tool-call-post-effects-discovery-craft.js";
import { applyNestedInstructionAdmits } from "./tool-call-post-effects-nested-instructions.js";
import { hashEvidenceSubjects } from "../../evidence/evidence-ledger.js";
import {
  ATTACHMENT_DERIVED_RESULT_CHECK_ID,
  ATTACHMENT_MATERIALIZED_OUTPUT_CHECK_ID,
  ATTACHMENT_SOURCE_CONSUMED_CHECK_ID,
  attachmentAnalysisCheckArgsHash,
  attachmentSourceConsumedArgsHash
} from "../../attachment-evidence-policy.js";
import { extractAttachmentAnalysisEvidence } from "../../attachment-analysis-evidence.js";
import { normalizeAttachmentEvidencePath } from "../../attachment-evidence-ledger.js";
import { readTargetPaths } from "../../turn/tool-call/tool-call-parsing.js";
import { HARNESS_STOP_PROJECT_HOOK } from "../../../display-catalog/harness-stop.js";
import { isToolError } from "../../turn/tool-call/tool-result-report.js";
import type {
  ApplyRegularToolPostEffectsOptions,
  PostEffectContext,
  PostToolTurnAction
} from "./tool-call-post-effects-context.js";

export type {
  ApplyRegularToolPostEffectsOptions,
  CompactedToolResult,
  ExecutedToolResult,
  PostToolEffectsSink,
  PostToolTurnAction
} from "./tool-call-post-effects-context.js";

/** Record QA marks, edit failures, slice advances, hooks, ledger, and failure recovery. */
export async function applyRegularToolPostEffects(
  options: ApplyRegularToolPostEffectsOptions
): Promise<PostToolTurnAction> {
  const ctx: PostEffectContext = {
    ...options,
    isCodeMode: options.loopCtx.responseMode === "code"
  };

  // Before anything reads the budgets: if the harness refused every call, the
  // model neither browsed nor acted, so the counters must stand where they did.
  // A refusal must not RESET the explore streak, or a blocked `shell_exec`
  // would buy the next search (turn-budget-rollback).
  if (
    ctx.loopCtx.explore.turnEntryBudgets &&
    didOnlyRefuseAndNeverRun(ctx.regularCalls, ctx.results)
  ) {
    rollbackDeniedBudgets(ctx.loopCtx, ctx.loopCtx.explore.turnEntryBudgets);
  }
  // …and the partial case: the whole-batch rollback above never ran, so if
  // execution refusals left only research behind, credit the explore turn
  // back (otherwise a blocked shell call buys the next search).
  settleExploreBudgetAfterRefusals(ctx.loopCtx, ctx.regularCalls, ctx.results);
  // Before any effect below can arm a new contract: the standing one resolves
  // if this batch made its required move (recovery-mode-exit.ts).
  applyRecoveryMoveExit(ctx);

  // From here, what reads the batch as a fact about the workspace sees only the
  // calls that were not previewed; budgets and progress keep the whole batch.
  const onDisk = withoutPreviews(ctx);
  settlePreviewedWrites(ctx);

  // Tool writes land in the file ledger before evidence, workplan and slice
  // evaluation of this batch read it; shell writes are booked first thing in
  // the QA/evidence cluster.
  bookObservedToolWrites(onDisk);
  await applyQaEvidenceAndShellEffects(onDisk);
  // Shell writes are booked now too; the slice advance below reads the note.
  await noteChangedTestDefinition(ctx);
  await applyBrowserVerifyRecoveryEffects(onDisk);
  applyBackgroundWaitEscalation(ctx);
  applyShellEditHint(onDisk);
  applyShellHarnessPathNote(onDisk);
  await applyWorkplanToolEffects(ctx);
  await applyEditFailureTracking(ctx);
  trackWorkspaceReadEffects(onDisk);
  await bookConsumedAttachmentSources(onDisk);
  await bookAttachmentAnalysisResults(onDisk);
  applyNestedInstructionAdmits(ctx);
  await applyToolchainInstallSignals(onDisk);
  applyBootstrapAndVerifySignals(onDisk);
  await advanceSliceFromToolEvidence(onDisk);

  // Tool execution has already mutated disk before PostToolBatch runs. Observe
  // and verify every landed write first so a later hook block (or exception)
  // cannot leave the write ledger, evidence, and verification state stale.
  const writeSummary = collectAndAnnounceWrites(onDisk);
  if (writeSummary) {
    applySiblingWriteNote(ctx, writeSummary);
    await applyPostWriteVerification(ctx, writeSummary);
  }

  const batchHook = await runPostToolBatchHook(ctx);
  if (batchHook.blocked) {
    // A hook stop is a harness stop: the phase layer tells the USER, not only
    // the model.
    return {
      kind: "stop",
      reason: "post_tool_hook",
      stopText: [
        HARNESS_STOP_PROJECT_HOOK,
        "",
        batchHook.reason ?? "The PostToolBatch hook did not give a reason."
      ].join("\n")
    };
  }

  applyDiscoveryCraftPostEffects(ctx);

  return applyFailureLoopRecovery(ctx);
}

/** The batch without its previewed calls, index-aligned as before. */
function withoutPreviews(ctx: PostEffectContext): PostEffectContext {
  if (!ctx.results.some((result) => result.simulated)) return ctx;
  const kept = ctx.regularCalls.flatMap((_, i) => (ctx.results[i]?.simulated ? [] : [i]));
  return {
    ...ctx,
    regularCalls: kept.map((i) => ctx.regularCalls[i]!),
    results: kept.map((i) => ctx.results[i]!),
    compactedResults: kept.map((i) => ctx.compactedResults[i]!)
  };
}

/** A successful `workspace_read` of the current attachment is evidence its source was consumed. */
async function bookConsumedAttachmentSources(ctx: PostEffectContext): Promise<void> {
  for (let index = 0; index < ctx.regularCalls.length; index += 1) {
    const call = ctx.regularCalls[index];
    const result = ctx.results[index];
    if (
      !call ||
      !result ||
      call.function.name !== "workspace_read" ||
      isToolError(result.content, call.function.name)
    ) {
      continue;
    }
    const named = readTargetPaths(call.function.name, call.function.arguments);
    const readPaths = new Set(
      (result.openedFiles ? named.filter((p) => result.openedFiles!.includes(p)) : named).map(
        normalizeAttachmentEvidencePath
      )
    );
    const targets = ctx.loopCtx.attachmentEvidenceTargets.filter((candidate) =>
      readPaths.has(normalizeAttachmentEvidencePath(candidate.path))
    );
    for (const target of targets) {
      if (target.kind === "image" && !result.content.includes("[MOKUN_TOOL_VISION:")) continue;
      const subjectHashes = await hashEvidenceSubjects(ctx.workspaceRoot, [target.path]);
      ctx.loopCtx.evidenceLedger.append({
        checkId: ATTACHMENT_SOURCE_CONSUMED_CHECK_ID,
        checkVersion: "1",
        subject: [target.path],
        outcome: "pass",
        summary: `workspace_read consumed the current ${target.kind} attachment`,
        identity: {
          subjectHashes,
          checkArgsHash: attachmentSourceConsumedArgsHash(target),
          epoch: ctx.traceSubmitId ?? "attachment-submit"
        },
        ...(ctx.agentId ? { agentId: ctx.agentId } : {}),
        ...(ctx.parentId ? { parentId: ctx.parentId } : {})
      });
    }
  }
}

/** A `run_analysis` of the current attachment is evidence of a derived result, and of its output file. */
async function bookAttachmentAnalysisResults(ctx: PostEffectContext): Promise<void> {
  for (const result of ctx.results) {
    for (const entry of extractAttachmentAnalysisEvidence(result.name, result.content)) {
      const subjectHashes = await hashEvidenceSubjects(ctx.workspaceRoot, [entry.path]);
      ctx.loopCtx.evidenceLedger.append({
        checkId: ATTACHMENT_DERIVED_RESULT_CHECK_ID,
        checkVersion: "1",
        subject: [entry.path],
        outcome: entry.outcome,
        summary: `run_analysis ${entry.operation} ${entry.outcome} for the current attachment`,
        ...(entry.outputFile ? { artifacts: [entry.outputFile] } : {}),
        identity: {
          subjectHashes,
          checkArgsHash: attachmentAnalysisCheckArgsHash(entry.operation),
          epoch: ctx.traceSubmitId ?? "attachment-submit"
        },
        ...(ctx.agentId ? { agentId: ctx.agentId } : {}),
        ...(ctx.parentId ? { parentId: ctx.parentId } : {})
      });
      if (entry.outputFile) {
        const materializedSubjects = [entry.path, entry.outputFile];
        const materializedHashes = await hashEvidenceSubjects(
          ctx.workspaceRoot,
          materializedSubjects
        );
        ctx.loopCtx.evidenceLedger.append({
          checkId: ATTACHMENT_MATERIALIZED_OUTPUT_CHECK_ID,
          checkVersion: "1",
          subject: materializedSubjects,
          outcome: entry.outcome,
          summary: `run_analysis materialization ${entry.outcome} for the current attachment`,
          artifacts: [entry.outputFile],
          identity: {
            subjectHashes: materializedHashes,
            checkArgsHash: attachmentAnalysisCheckArgsHash("materialize"),
            epoch: ctx.traceSubmitId ?? "attachment-submit"
          },
          ...(ctx.agentId ? { agentId: ctx.agentId } : {}),
          ...(ctx.parentId ? { parentId: ctx.parentId } : {})
        });
      }
    }
  }
}
