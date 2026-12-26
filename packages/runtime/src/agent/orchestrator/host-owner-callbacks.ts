import type { AgentOrchestratorConfig } from "./types.js";

type OwnerCallbackName =
  | "getApprovalMode"
  | "getLiveProviderContext"
  | "getModelReliabilityTierOverride"
  | "getSkillWorkspacePolicy"
  | "getTalkMode"
  | "hasSteerMessages"
  | "onTaskHarnessContext"
  | "runStopHook"
  | "takeSteerMessages";

/**
 * What the orchestrator asks its owner while a run is in flight: the callbacks
 * handed over at construction and never replaced afterwards. A callback the
 * owner did not give is undefined.
 */
export type OwnerCallbacks = {
  readonly [Name in OwnerCallbackName]: AgentOrchestratorConfig[Name] | undefined;
};

/** The owner's callbacks as they are at construction; a later change of `config` does not reach a run. */
export function ownerCallbacksOf(config: AgentOrchestratorConfig): OwnerCallbacks {
  return Object.freeze({
    getApprovalMode: config.getApprovalMode,
    getLiveProviderContext: config.getLiveProviderContext,
    getModelReliabilityTierOverride: config.getModelReliabilityTierOverride,
    getSkillWorkspacePolicy: config.getSkillWorkspacePolicy,
    getTalkMode: config.getTalkMode,
    hasSteerMessages: config.hasSteerMessages,
    onTaskHarnessContext: config.onTaskHarnessContext,
    runStopHook: config.runStopHook,
    takeSteerMessages: config.takeSteerMessages
  });
}

/** A host seen through the owner callbacks a consumer calls. */
export interface OwnerCallbacksHost<Name extends keyof OwnerCallbacks> {
  readonly owner: Pick<OwnerCallbacks, Name>;
}
