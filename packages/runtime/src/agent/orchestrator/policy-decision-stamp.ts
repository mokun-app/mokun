/**
 * Harness identity fields stamped on `policy_decision` trace rows.
 */

import type { ModelReliabilityTier } from "../../models/model-runtime-profile.js";
import type { ServingClass } from "../task-harness/task-harness-types.js";
import type { LoopTurnContext } from "./loop-turn/loop-turn-context.js";

export interface PolicyDecisionHarnessStamp {
  servingClass?: ServingClass;
  actClass?: string;
  occupancy?: string;
  modelId?: string;
  reliabilityTier?: ModelReliabilityTier;
}

export function stampPolicyDecisionHarness(
  loopCtx: Pick<LoopTurnContext, "submitModelId" | "submitReliabilityTier" | "taskHarness">
): PolicyDecisionHarnessStamp {
  return {
    servingClass: loopCtx.taskHarness.servingClass,
    actClass: loopCtx.taskHarness.actClass,
    occupancy: loopCtx.taskHarness.occupancy,
    ...(loopCtx.submitModelId ? { modelId: loopCtx.submitModelId } : {}),
    ...(loopCtx.submitReliabilityTier !== undefined
      ? { reliabilityTier: loopCtx.submitReliabilityTier }
      : {})
  };
}
