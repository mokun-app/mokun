import { ARTIFACT_FRONTDOOR, handlerForSelector, resolveFrontdoorName } from "../tool-selectors.js";
import { ARTIFACT_ACTION_HANDLERS } from "../definitions/artifact-action-handlers.js";

export { ARTIFACT_ACTION_HANDLERS, ARTIFACT_FRONTDOOR };

/** Resolve a canonical action to its handler name. */
export function resolveArtifactHandlerName(action: unknown): string | undefined {
  return handlerForSelector(ARTIFACT_ACTION_HANDLERS, action);
}

/**
 * The handler a call actually runs: `artifact` resolves through its `action`;
 * every other name is its own handler. Name-keyed artifact checks (labels,
 * presentation, evidence, write gates) go through this so the frontdoor and
 * the legacy names are classified identically.
 */
export function resolveEffectiveArtifactToolName(name: string, args: unknown): string {
  return resolveFrontdoorName(ARTIFACT_FRONTDOOR, name, args);
}
