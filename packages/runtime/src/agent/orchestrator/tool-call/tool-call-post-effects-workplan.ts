/**
 * Workplan/slice cluster of applyRegularToolPostEffects: apply `workplan` /
 * `slice_plan` tool results and advance the active slice from fresh evidence.
 */

import { presentChangedFiles } from "../../harness-auto-verify.js";
import { applyWorkplanToolResult, updateActiveEpochSliceState } from "../../workplan/tool.js";
import { formatWorkplanPrompt } from "../../workplan/render.js";
import { projectWorkplanStepStatuses } from "../../workplan/progress-projection.js";
import { evaluatePlanCompletion, planCompleteAdvisory } from "../../plan-completion.js";
import { testDefinitionPending } from "../../../tools/project-test-definition.js";
import { reportsUnrunTestsOnly, tryAdvanceSliceFromEvidence } from "../slice-advance.js";
import { isToolError } from "../../turn/tool-call/tool-result-report.js";
import type { PostEffectContext } from "./tool-call-post-effects-context.js";

const WORKPLAN_UPDATED = "Workplan updated via `workplan`. Continue with the active slice only.";

/** Apply `workplan`/`slice_plan` tool results and advance the epoch state. */
export async function applyWorkplanToolEffects(ctx: PostEffectContext): Promise<void> {
  const { regularCalls, results, loopCtx, history, workspaceRoot } = ctx;

  for (let i = 0; i < regularCalls.length; i++) {
    const tc = regularCalls[i]!;
    const res = results[i];
    if (
      !res ||
      (tc.function.name !== "workplan" && tc.function.name !== "slice_plan") ||
      isToolError(res.content)
    ) {
      continue;
    }
    loopCtx.plan.noteToolCalled();
    const nextState = applyWorkplanToolResult(loopCtx.plan.slicePlanState, res.content);
    if (nextState) {
      loopCtx.plan.setSlicePlan(nextState);
      const epoch = await updateActiveEpochSliceState(loopCtx.workplanScope, nextState);
      loopCtx.plan.setEpoch(epoch);
      const completion = await evaluatePlanCompletion({
        workspaceRoot,
        changedFiles: presentChangedFiles(workspaceRoot, [
          ...loopCtx.files.filesModifiedThisSession.keys()
        ]),
        evidenceLedger: loopCtx.evidenceLedger,
        slicePlanState: nextState,
        requirementStore: loopCtx.requirementStore,
        ...(ctx.registryToolNames ? { registryToolNames: ctx.registryToolNames } : {})
      });
      if (completion.complete) {
        ctx.sink.addStructuredControl("plan-complete", planCompleteAdvisory(completion), {
          oneShot: true
        });
      }
      const projected = projectWorkplanStepStatuses({
        epoch,
        workspaceRoot,
        filesModifiedThisSession: loopCtx.files.filesModifiedThisSession.keys()
      });
      history.addMessage({
        role: "system",
        content: completion.complete
          ? formatWorkplanPrompt(epoch, { projectedStatuses: projected })
          : `${formatWorkplanPrompt(epoch, { projectedStatuses: projected })}\n\n${WORKPLAN_UPDATED}`
      });
    }
  }
}

/**
 * Advance when required slice evidence is fresh (smoke/integration/verify/
 * browser) — not only after workspace_verify_project.
 */
export async function advanceSliceFromToolEvidence(ctx: PostEffectContext): Promise<void> {
  const { regularCalls, results, loopCtx, history, workspaceRoot, registryToolNames } = ctx;

  if (loopCtx.plan.slicePlanState) {
    for (let i = 0; i < regularCalls.length; i++) {
      const tc = regularCalls[i]!;
      const res = results[i];
      // A verdict that is partial only for unrun tests reads as a failure here,
      // yet it is evidence a slice may move on.
      if (!res || (isToolError(res.content) && !reportsUnrunTestsOnly(res.content))) continue;
      // A verify beside the write in one batch was judged before the write was noted.
      if (
        reportsUnrunTestsOnly(res.content) &&
        testDefinitionPending(loopCtx.evidenceLedger.all(), workspaceRoot)
      )
        continue;
      const advance = await tryAdvanceSliceFromEvidence({
        slicePlanState: loopCtx.plan.slicePlanState,
        ledger: loopCtx.evidenceLedger,
        workspaceRoot,
        workplanScope: loopCtx.workplanScope,
        changedFiles: [...loopCtx.files.filesModifiedThisSession.keys()],
        requirements: loopCtx.requirementStore,
        triggerToolName: tc.function.name,
        triggerContent: res.content,
        ...(registryToolNames ? { registryToolNames } : {})
      });
      if (advance.systemMessage) {
        history.addSystemNoticeOnce(advance.systemMessage);
      }
      if (advance.control) {
        ctx.sink.addStructuredControl(advance.control.key, advance.control.state, {
          oneShot: true
        });
      }
      if (advance.advanced) {
        loopCtx.plan.setSlicePlan(advance.nextState);
        break;
      }
    }
  }
}
