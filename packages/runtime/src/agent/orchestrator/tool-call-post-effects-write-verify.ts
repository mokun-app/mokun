/**
 * Post-write verification pipeline for applyRegularToolPostEffects: the
 * harness auto-verify at post_write and
 * milestone checkpoints, the slice-verify nudge, and the project-map consistency check.
 * Runs only when `collectAndAnnounceWrites` found at least one write.
 *
 * This is the PostToolUse-style verify plane: evidence attaches after every
 * edit; the proportional default adds a final Done tier only for major work.
 */

import { truncate } from "../../utils/text-utils.js";
import { isHarnessScratchPath } from "../policy/path-boundary-policy.js";
import { presentChangedFiles, runHarnessAutoVerification } from "../harness-auto-verify.js";
import { nextMidTaskMilestone, sliceRequiresBrowserVerification } from "../verification-router.js";
import { formatProjectMapRequirement, latestEvidenceOutcome } from "../qa-gate.js";
import { getActiveSlice } from "../slice-orchestrator.js";
import { tryAdvanceSliceFromAutoVerify } from "./slice-advance.js";
import {
  loadProjectMap,
  markPathsAfterWrites,
  runProjectMapConsistencyCheck
} from "../project-map/index.js";
import type { PostEffectContext } from "./tool-call-post-effects-context.js";
import type { WriteBatchSummary } from "./tool-call-post-effects-writes.js";
import { HISTORY_CHANNEL } from "./harness-message-channel.js";
import { runChatHtmlRenderCheck } from "./chat-html-render-check.js";
import {
  observedToolResultsFrom,
  runWithObservedToolResults
} from "../../tools/tool-call-context.js";
import { devServersOfSession } from "../../tools/browser-pane/browser-pane-dev-origins.js";
import { runDesignPageAssetsCheck } from "../../design/design-system-page-assets.js";
import { runStarterCopyCheck } from "../../design/design-starter-copy-check.js";
import { runSelectionWriteScopeCheck } from "../../design/design-selection-write-scope.js";

/**
 * Are a design project's linked design-system files next to the page? Traced;
 * a page that links none of the system is also reported into history.
 */
function checkDesignPageAssets(
  ctx: PostEffectContext,
  writes: WriteBatchSummary["successfulWrites"]
): void {
  runDesignPageAssetsCheck({
    workspaceRoot: ctx.workspaceRoot,
    writes,
    runKey: ctx.loopCtx,
    report: (message) => ctx.sink.addSystemMessage(message, HISTORY_CHANNEL),
    onChecked: (check, subject, outcome, findings) =>
      ctx.traceRecorder?.record({
        type: "verification_check",
        ...(ctx.traceSubmitId ? { submitId: ctx.traceSubmitId } : {}),
        ...(ctx.agentId ? { agentId: ctx.agentId } : {}),
        check,
        subject,
        outcome,
        findings
      })
  });
}

/**
 * A refine request that carried a selection of a page: did the write stay inside
 * the selected elements? Traced; a change outside is also reported into history.
 */
function checkSelectionWriteScope(
  ctx: PostEffectContext,
  writes: WriteBatchSummary["successfulWrites"]
): void {
  runSelectionWriteScopeCheck({
    workspaceRoot: ctx.workspaceRoot,
    writes,
    selections: ctx.loopCtx.designSelections,
    readPreImage: ctx.preRunTree?.currentRunPreImageText?.bind(ctx.preRunTree),
    runKey: ctx.loopCtx,
    report: (message) => ctx.sink.addSystemMessage(message, HISTORY_CHANNEL),
    onChecked: (subject, outcome, findings) =>
      ctx.traceRecorder?.record({
        type: "verification_check",
        ...(ctx.traceSubmitId ? { submitId: ctx.traceSubmitId } : {}),
        ...(ctx.agentId ? { agentId: ctx.agentId } : {}),
        check: "design_selection_scope",
        subject,
        outcome,
        findings
      })
  });
}

type AutoVerifyReport = Awaited<ReturnType<typeof runHarnessAutoVerification>>;
type AutoVerifyMilestone = Parameters<typeof runHarnessAutoVerification>[0]["milestone"];
type SuccessfulWrites = WriteBatchSummary["successfulWrites"];
type RegistryToolNames = NonNullable<PostEffectContext["registryToolNames"]>;

/**
 * Chat pages get a rendered check too (report only); code mode has auto-verify.
 * They read this conversation's earlier tool results (the design medium a skill
 * entry opened, the starters it copied), which post-effects otherwise run outside of.
 */
async function checkChatPages(ctx: PostEffectContext, writes: SuccessfulWrites): Promise<void> {
  checkDesignPageAssets(ctx, writes);
  await runWithObservedToolResults(
    () => observedToolResultsFrom(ctx.history.getHistory()),
    () => {
      runStarterCopyCheck({
        workspaceRoot: ctx.workspaceRoot,
        writes,
        runKey: ctx.loopCtx,
        report: (message) => ctx.sink.addSystemMessage(message, HISTORY_CHANNEL)
      });
      return renderCheckChatPages(ctx, writes);
    }
  );
}

function renderCheckChatPages(ctx: PostEffectContext, writes: SuccessfulWrites): Promise<void> {
  return runChatHtmlRenderCheck({
    runKey: ctx.loopCtx,
    workspaceRoot: ctx.workspaceRoot,
    writes,
    report: (message) => ctx.sink.addSystemMessage(message, HISTORY_CHANNEL),
    onChecked: (subject, outcome, findings) =>
      ctx.traceRecorder?.record({
        type: "verification_check",
        ...(ctx.traceSubmitId ? { submitId: ctx.traceSubmitId } : {}),
        ...(ctx.agentId ? { agentId: ctx.agentId } : {}),
        check: "chat_html_render",
        subject,
        outcome,
        findings
      })
  });
}

/** Cancel stops the checks (and their child processes) too. */
function runAutoVerify(
  ctx: PostEffectContext,
  registryToolNames: RegistryToolNames,
  milestone: AutoVerifyMilestone
): Promise<AutoVerifyReport> {
  const { loopCtx, workspaceRoot } = ctx;
  return runHarnessAutoVerification({
    workspaceRoot,
    changedFiles: presentChangedFiles(workspaceRoot, [...loopCtx.filesModifiedThisSession.keys()]),
    state: loopCtx.qaGateState,
    milestone,
    registryToolNames,
    evidenceLedger: loopCtx.evidenceLedger,
    sessionDelta: loopCtx.qualitySessionDelta(),
    actClass: loopCtx.taskHarness.actClass,
    qualityPassRequested: loopCtx.taskHarness.qualityPassRequested,
    sliceRequiresBrowser: sliceRequiresBrowserVerification(loopCtx.plan.slicePlanState),
    attributionHost: {
      workspaceRoot,
      preRunTree: ctx.preRunTree
    },
    baselineMemo: loopCtx.baselineMemo,
    devServerUrls: devServersOfSession(workspaceRoot, loopCtx.workplanScope.sessionId).map(
      (server) => server.url
    ),
    ...(ctx.agentId ? { agentId: ctx.agentId } : {}),
    ...(ctx.parentId ? { parentId: ctx.parentId } : {}),
    ...(ctx.abortSignal ? { abortSignal: ctx.abortSignal } : {})
  });
}

/** @provenance cap — enough for a tool's first error lines, small beside a trace row. */
const VERIFY_DETAIL_CHARS = 600;

/** One trace row per auto-verify check: its failure text otherwise lives only in the model's history. */
function traceAutoVerifyChecks(ctx: PostEffectContext, report: AutoVerifyReport): void {
  for (const result of report.results) {
    // A check stopped by its deadline reports success with parts not checked: not "clean".
    const notRun = Boolean(result.skipped) || (result.notChecked?.length ?? 0) > 0;
    const failed = !result.success && !notRun;
    ctx.traceRecorder?.record({
      type: "verification_check",
      ...(ctx.traceSubmitId ? { submitId: ctx.traceSubmitId } : {}),
      ...(ctx.agentId ? { agentId: ctx.agentId } : {}),
      check: `auto_verify:${result.check}`,
      subject: ".",
      outcome: notRun ? "unavailable" : result.success ? "clean" : "findings",
      findings: result.findings.length,
      ...(failed || notRun
        ? { detail: truncate(checkDetail(result), VERIFY_DETAIL_CHARS, "") }
        : {})
    });
  }
}

function checkDetail(result: AutoVerifyReport["results"][number]): string {
  const notChecked = (result.notChecked ?? []).map((part) => `${part.check}: ${part.reason}`);
  return [result.summary, ...notChecked].join(" | ");
}

/** Announces a non-cancelled auto-verify report and advances the active slice on it. */
async function settleAutoVerifyReport(
  ctx: PostEffectContext,
  report: AutoVerifyReport,
  registryToolNames: RegistryToolNames
): Promise<void> {
  const { loopCtx, workspaceRoot, sink } = ctx;
  sink.addSystemMessage(report.message, HISTORY_CHANNEL);
  traceAutoVerifyChecks(ctx, report);
  // Empty plans (allPassed with zero results) are not a green state.
  if (report.allPassed) {
    loopCtx.verify.noteHarnessVerified();
  }
  if (loopCtx.plan.slicePlanState) {
    const advance = await tryAdvanceSliceFromAutoVerify({
      slicePlanState: loopCtx.plan.slicePlanState,
      ledger: loopCtx.evidenceLedger,
      workspaceRoot,
      workplanScope: loopCtx.workplanScope,
      changedFiles: presentChangedFiles(workspaceRoot, [
        ...loopCtx.filesModifiedThisSession.keys()
      ]),
      requirements: loopCtx.requirementStore,
      results: report.results,
      registryToolNames
    });
    if (advance.systemMessage) {
      sink.addSystemMessage(advance.systemMessage, HISTORY_CHANNEL);
    }
    if (advance.control)
      sink.addStructuredControl(advance.control.key, advance.control.state, ONE_SHOT);
    if (advance.advanced) {
      loopCtx.plan.setSlicePlan(advance.nextState);
    }
  }
}

/** Post-write auto-verify. */
async function runPostWriteAutoVerify(
  ctx: PostEffectContext,
  registryToolNames: RegistryToolNames
): Promise<void> {
  const postWriteReport = await runAutoVerify(ctx, registryToolNames, "post_write");
  // A cancelled report carries no results, so nothing is recorded.
  if (postWriteReport.results.length === 0) return;
  await settleAutoVerifyReport(ctx, postWriteReport, registryToolNames);
}

/** The mid-task milestone auto-verify (2 or 5 files written). */
async function runMilestoneAutoVerify(
  ctx: PostEffectContext,
  registryToolNames: RegistryToolNames,
  milestone: 2 | 5
): Promise<void> {
  const report = await runAutoVerify(ctx, registryToolNames, milestone);
  if (report.results.length > 0) {
    await settleAutoVerifyReport(ctx, report, registryToolNames);
  }
}

/** Slice steers are served once; the next evidence recomputes them. */
const ONE_SHOT = { oneShot: true } as const;

/** The check a slice needs before it may advance; the advisory names it. */
const SLICE_VERIFY_CHECK = "workspace_verify_project";

/** Slice plan with three or more files written and no passing project verify: nudge once. */
function nudgeSliceVerify(ctx: PostEffectContext, fileCount: number): void {
  const { loopCtx } = ctx;
  if (
    ctx.isCodeMode &&
    loopCtx.plan.slicePlanState &&
    fileCount >= 3 &&
    latestEvidenceOutcome(loopCtx.evidenceLedger, SLICE_VERIFY_CHECK)?.outcome !== "pass" &&
    !loopCtx.notes.has("slice_verify")
  ) {
    loopCtx.notes.mark("slice_verify");
    const active = getActiveSlice(loopCtx.plan.slicePlanState);
    ctx.sink.addStructuredControl(
      "slice-verify",
      {
        kind: "advisory",
        family: "verification_follow_up",
        summary:
          `Active slice **${active?.title ?? "current"}** requires project verification before advancing. ` +
          `Mokun will run \`${SLICE_VERIFY_CHECK}\` automatically at the next verification milestone or completion. ` +
          "Any cited [AUTO VERIFY] failures remain open evidence."
      },
      ONE_SHOT
    );
  }
}

/** Marks the written paths in the project map and reports consistency errors. */
async function checkProjectMapConsistency(
  ctx: PostEffectContext,
  writes: SuccessfulWrites
): Promise<void> {
  const { workspaceRoot, sink } = ctx;
  await markPathsAfterWrites(
    workspaceRoot,
    writes.map((entry) => entry.path)
  );
  const map = loadProjectMap(workspaceRoot);
  if (map) {
    const issues = await runProjectMapConsistencyCheck({
      workspaceRoot,
      map
    });
    const errors = issues.filter((issue) => issue.severity === "error");
    if (errors.length > 0) {
      const summary = errors
        .slice(0, 3)
        .map((issue) => issue.message)
        .join(" ");
      sink.addSystemMessage(formatProjectMapRequirement(summary, "continue"), HISTORY_CHANNEL);
    }
  }
}

export async function applyPostWriteVerification(
  ctx: PostEffectContext,
  { successfulWrites, fileCount }: WriteBatchSummary
): Promise<void> {
  const { loopCtx, isCodeMode, registryToolNames } = ctx;

  checkSelectionWriteScope(ctx, successfulWrites);
  // A batch that only wrote scratch under .mokun/tmp/ changed no project source.
  if (successfulWrites.every((write) => isHarnessScratchPath(write.path))) return;

  if (!isCodeMode) {
    await checkChatPages(ctx, successfulWrites);
  }

  if (isCodeMode && registryToolNames && registryToolNames.length > 0) {
    await runPostWriteAutoVerify(ctx, registryToolNames);
  }

  const milestone = nextMidTaskMilestone(fileCount, loopCtx.verificationMilestonesIssued);
  if (isCodeMode && milestone !== null && registryToolNames && registryToolNames.length > 0) {
    loopCtx.verificationMilestonesIssued.add(milestone);
    await runMilestoneAutoVerify(ctx, registryToolNames, milestone as 2 | 5);
  }

  nudgeSliceVerify(ctx, fileCount);

  if (isCodeMode && loopCtx.bootstrapRecord.projectMapEnabled) {
    await checkProjectMapConsistency(ctx, successfulWrites);
  }
}
