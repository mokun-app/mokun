/**
 * Final cluster of applyRegularToolPostEffects: browser-QA-only turn
 * tracking, dead-MCP infrastructure-failure detection, and the
 * consecutive-tool-failure loop recovery escalation. This cluster owns the returned PostToolTurnAction.
 */

import { isMcpInfrastructureError } from "../../../mcp/mcp-server-health.js";
import { parseMcpServerId } from "../../../tools/mcp-tool-names.js";
import { buildFailureRecoveryMode } from "../../policy/recovery/recovery-mode.js";

import { parseToolPath } from "../../turn/tool-call/tool-call-parsing.js";
import { isToolError } from "../../turn/tool-call/tool-result-report.js";
import { didOnlyRefuseAndNeverRun } from "../turn-budget-rollback.js";
import {
  MCP_DOWN_NOTICE_LIMIT,
  FAILING_BATCHES_ABSOLUTE_KEY,
  FAILING_BATCHES_TOTAL_KEY,
  REFUSED_BATCH_BUDGET_KEY,
  REFUSED_BATCH_LIMIT,
  type ExecutedToolResult,
  type PostEffectContext,
  type PostToolTurnAction
} from "./tool-call-post-effects-context.js";
import { resolveHarnessBudgetLimit } from "../../policy/harness-strictness.js";
import {
  HARNESS_STOP_GUARD_REJECTIONS,
  HARNESS_STOP_TOOL_FAILURES
} from "../../../display-catalog/harness-stop.js";
import { truncate } from "../../../utils/text-utils.js";
import type { AdvisoryRunControl } from "../phases/run-control-types.js";

/**
 * A call that failed the way the streak exists to catch: it produced an error
 * result instead of executing. A program that ran and reported (any exit
 * status) is information, so it counts as an executed call: a batch holding
 * one neither charges nor extends the streak, and `loopGuard.recordToolFailure(false)`
 * resets it like any other executed batch. A model repeating the SAME failing
 * command is caught by the identical-call guard, not here.
 */
function callFailedToExecute(
  result: Pick<ExecutedToolResult, "name" | "content" | "programResult">
): boolean {
  return result.programResult !== true && isToolError(result.content, result.name);
}

/** The batch's servers are down: stop calling them, say which integration failed. */
export function mcpUnavailableAdvisory(label: string): AdvisoryRunControl {
  return {
    kind: "advisory",
    family: "recovery",
    summary: `All tools in this batch failed because MCP server(s) ${label} are down, timed out, or circuit-open.`,
    requiredNextAction:
      "tell the user which integration failed and continue with what you already know, or ask them to reconnect MCP",
    forbiddenPatterns: [`mcp_* tool calls for ${label}`]
  };
}

/** @provenance design - enough paths to orient the model, few enough to stay short in the history. */
const FAILURE_SUBJECT_PATHS = 3;
/** @provenance design - one error line of a recovery summary; the full text is in the failed result. */
const FAILURE_ERROR_LINE_CHARS = 160;

/**
 * What the failing batch was: the distinct tool names (the router and the
 * edit-loop hint match on names, never on provider call ids), the paths those
 * calls targeted, and the first line of the last error.
 */
export function describeFailedBatch(
  calls: PostEffectContext["regularCalls"],
  results: readonly ExecutedToolResult[]
): { tools: string; paths: string[]; errorLine: string } {
  const failed = results.filter(callFailedToExecute);
  const considered = failed.length > 0 ? failed : results;
  const tools = [...new Set(considered.map((r) => r.name))].join(", ");
  const paths = new Set<string>();
  results.forEach((res, index) => {
    const call = calls[index];
    if (!call || !considered.includes(res)) return;
    const path = parseToolPath(call.function.arguments, call.function.name);
    if (path) paths.add(path);
  });
  const lastContent = considered.at(-1)?.content ?? "";
  const line = lastContent.split("\n").find((l) => l.trim().length > 0) ?? "";
  return {
    tools,
    paths: [...paths].slice(0, FAILURE_SUBJECT_PATHS),
    errorLine: truncate(line.trim(), FAILURE_ERROR_LINE_CHARS)
  };
}

/**
 * Detects an all-failed batch. Dead MCP servers are infrastructure — a bounded
 * number of times this tells the model the server is down instead of charging
 * the failure streak. Escalates repeated ordinary failures through loop
 * recovery, warning first and ending as a `blocked` soft-stop once the shared
 * recovery budget is exhausted. Every non-progress continuation returned here
 * has already spent a finite budget (`retry`); nothing here throws to end a run.
 */
/**
 * The submit-wide ceiling on ordinary failing batches: the consecutive streak
 * is adjacency-based ([fail, fail, success] resets it forever), so this counts
 * every failing batch across the submit on its own key instead — bounding the
 * class without burning loop_global's router attempts. A batch that made
 * workspace progress refunds that window, so the same attempt also charges an
 * absolute budget nothing refunds. Returns the stop when either is spent, else
 * null.
 */
function failingBatchesBudget(ctx: PostEffectContext) {
  return {
    servingClass: ctx.loopCtx.taskHarness.servingClass,
    goal: ctx.loopCtx.runGoal,
    actClass: ctx.loopCtx.taskHarness.actClass
  };
}

/**
 * Whether the batch continues an unbroken run of programs that reported
 * failure long enough (the `failing_batches` window) to count as a failing
 * batch after all. Below the window a red run is information and stays
 * invisible; from it on the batch goes through the same streak, ceiling and
 * recovery machinery as a call that did not execute.
 */
function programFailureRunExhausted(ctx: PostEffectContext): boolean {
  const { results, loopGuard } = ctx;
  const failedPrograms = results.filter((r) => r.programFailed === true).length;
  const anySucceeded = results.some((r) => !callFailedToExecute(r) && r.programFailed !== true);
  const outcome = anySucceeded
    ? "succeeded"
    : failedPrograms === results.length && failedPrograms > 0
      ? "failed"
      : "unchanged";
  const run = loopGuard.recordProgramFailureBatch(outcome);
  return (
    outcome === "failed" &&
    run >= resolveHarnessBudgetLimit({ kind: "failing_batches", ...failingBatchesBudget(ctx) })
  );
}

function failingBatchesCeilingStop(ctx: PostEffectContext): PostToolTurnAction | null {
  const budget = failingBatchesBudget(ctx);
  const limit = resolveHarnessBudgetLimit({ kind: "failing_batches", ...budget });
  const total = ctx.requestLoopRecovery({
    subject: "failing tool batches this submit",
    cause: "tool batches failed across the whole submit, including reset streaks",
    remedy: "change strategy for real: the current approach is not executing",
    budgetKey: FAILING_BATCHES_TOTAL_KEY,
    causeCode: "failing_batches_total",
    countOnly: true,
    limit,
    ceiling: {
      budgetKey: FAILING_BATCHES_ABSOLUTE_KEY,
      limit: resolveHarnessBudgetLimit({ kind: "failing_batches_total", ...budget })
    }
  });
  if (total.allowed) return null;
  return {
    kind: "stop",
    reason: "tool_failures_exhausted",
    // Same localized stop family as the streak exhaustion; the ceiling's
    // numbers fill the same slots (a dedicated line would need a new
    // cataloged stop across every GUI language).
    stopText: HARNESS_STOP_TOOL_FAILURES(total.limit, total.attempt - 1)
  };
}

/**
 * A harness-refused batch never ran — it neither charges NOR resets the
 * consecutive-failure streak (a reset would let alternating fail/refuse
 * batches run forever). It is still a non-progress turn, so it spends the
 * same finite budget as a batch rejected by the pre-guards. Null when the
 * batch was not refused as a whole.
 */
function refusedBatchAction(ctx: PostEffectContext): PostToolTurnAction | null {
  const { regularCalls, results, requestLoopRecovery } = ctx;
  if (!didOnlyRefuseAndNeverRun(regularCalls, results)) return null;
  const refused = requestLoopRecovery({
    subject: regularCalls.map((tc) => tc.function.name).join(", "),
    cause: "every tool call in the batch was refused at execution",
    remedy: "follow the refusal and choose an allowed call",
    budgetKey: REFUSED_BATCH_BUDGET_KEY,
    causeCode: "execution_refused_batch",
    limit: REFUSED_BATCH_LIMIT
  });
  if (!refused.allowed) {
    return {
      kind: "stop",
      reason: "refused_batches_exhausted",
      stopText: HARNESS_STOP_GUARD_REJECTIONS(REFUSED_BATCH_LIMIT)
    };
  }
  return { kind: "retry", event: refused };
}

/**
 * Every call of a failed batch hit a dead MCP server: tell the model, within a
 * finite budget per server set. Null when the batch is an ordinary failure.
 */
function unavailableMcpAction(ctx: PostEffectContext): PostToolTurnAction | null {
  const { regularCalls, results, loopGuard, requestLoopRecovery, sink } = ctx;
  const infraFailures = regularCalls.filter((tc, index) => {
    const res = results[index];
    return res ? isMcpInfrastructureError(res, tc.function.name) : false;
  });
  if (infraFailures.length === regularCalls.length) {
    const serverIds = [
      ...new Set(
        infraFailures
          .map((tc) => parseMcpServerId(tc.function.name))
          .filter((id): id is string => Boolean(id))
      )
    ].sort();
    const label = serverIds.length > 0 ? serverIds.join(", ") : "MCP";
    const mcpNotice = requestLoopRecovery({
      subject: label,
      cause: "every tool in the batch failed because its MCP server is unavailable",
      remedy: "stop calling that server's tools and report the failed integration",
      // Per server set: one dead server spending the budget must not mute
      // the notice for a different server that goes down later.
      budgetKey: `mcp_infrastructure_down:${label}`,
      causeCode: "mcp_infrastructure_down",
      limit: MCP_DOWN_NOTICE_LIMIT
    });
    // Budget spent: a model that keeps calling a dead server is an ordinary
    // failure streak from here on (loop_global owns the end of the run).
    if (mcpNotice.allowed) {
      sink.addStructuredControl("mcp-unavailable", mcpUnavailableAdvisory(label), {
        oneShot: true
      });
      loopGuard.reset();
      return { kind: "retry", event: mcpNotice };
    }
  }
  return null;
}

export async function applyFailureLoopRecovery(
  ctx: PostEffectContext
): Promise<PostToolTurnAction> {
  const { regularCalls, results, role, loopGuard, requestLoopRecovery, runLoopRecovery, sink } =
    ctx;

  const refusedBatch = refusedBatchAction(ctx);
  if (refusedBatch) return refusedBatch;

  const allFailed =
    (regularCalls.length > 0 && results.every(callFailedToExecute)) ||
    programFailureRunExhausted(ctx);
  if (allFailed) {
    const mcpDown = unavailableMcpAction(ctx);
    if (mcpDown) return mcpDown;
  }
  const failureStatus = loopGuard.recordToolFailure(allFailed);
  const ceilingStop = allFailed ? failingBatchesCeilingStop(ctx) : null;
  if (ceilingStop) return ceilingStop;
  if (failureStatus.shouldAbort) {
    const failedBatch = describeFailedBatch(regularCalls, results);
    const stuckTool = failedBatch.tools;
    const recoveryBudget = requestLoopRecovery({
      subject: stuckTool || "consecutive tool failures",
      cause: "the agent produced consecutive failing tool batches",
      remedy: "ask the recovery router for a different tool or argument strategy"
    });
    if (!recoveryBudget.allowed) {
      return {
        kind: "stop",
        reason: "tool_failures_exhausted",
        stopText: HARNESS_STOP_TOOL_FAILURES(
          loopGuard.getConsecutiveFailures(),
          Math.max(0, recoveryBudget.attempt - 1)
        )
      };
    }
    const recovery = await runLoopRecovery(
      stuckTool || "consecutive tool failures",
      "The agent had consecutive tool failures and needs a different approach before retrying.",
      role
    );
    const where = failedBatch.paths.length > 0 ? ` on ${failedBatch.paths.join(", ")}` : "";
    const lastError = failedBatch.errorLine ? ` Last error: ${failedBatch.errorLine}` : "";
    const mode = buildFailureRecoveryMode(
      `The last ${loopGuard.getConsecutiveFailures()} tool batches failed (${stuckTool}${where}) and the router already diagnosed a different path.${lastError}`,
      { subjectPaths: failedBatch.paths }
    );
    sink.addStructuredControl("failure-recovery", {
      kind: "recovery-mode",
      mode,
      evidence: `router diagnosis — ${recovery}`
    });

    loopGuard.reset({ keepProgramRun: true });
    return { kind: "retry", event: recoveryBudget };
  }
  return "none";
}
