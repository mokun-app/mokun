/**
 * Harness identity fields stamped on `policy_decision` trace rows.
 */

import type { ModelReliabilityTier } from "../../models/model-runtime-profile.js";
import type { ServingClass } from "../task-harness-types.js";
import type { LoopTurnContext } from "./loop-turn-context.js";

export interface PolicyDecisionHarnessStamp {
  servingClass?: ServingClass;
  thrashBump?: boolean;
  actClass?: string;
  occupancy?: string;
  modelId?: string;
  reliabilityTier?: ModelReliabilityTier;
}

export function stampPolicyDecisionHarness(loopCtx: LoopTurnContext): PolicyDecisionHarnessStamp {
  return {
    servingClass: loopCtx.taskHarness.servingClass,
    thrashBump: loopCtx.thrashBumpActive,
    actClass: loopCtx.taskHarness.actClass,
    occupancy: loopCtx.taskHarness.occupancy,
    ...(loopCtx.submitModelId ? { modelId: loopCtx.submitModelId } : {}),
    ...(loopCtx.submitReliabilityTier !== undefined
      ? { reliabilityTier: loopCtx.submitReliabilityTier }
      : {})
  };
}
