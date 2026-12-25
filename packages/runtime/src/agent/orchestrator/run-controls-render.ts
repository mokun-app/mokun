/** Model-facing rendering of structured run-control states. */

import type { SteeringVerbosity } from "../../models/model-runtime-profile.js";
import {
  formatSteeringGuidance,
  nextActionSentence,
  renderRecoveryModeMessageWithEvidence
} from "../policy/steering-render.js";
import type { ControlSignalKind } from "./control-arbitration.js";
import type { RunControlState } from "./phases/run-control-types.js";
import type { RunControlHost } from "./run-controls.js";

function formatAdvisoryState(
  state: Extract<RunControlState, { kind: "advisory" }>,
  steering: SteeringVerbosity
): string {
  if (steering === "minimal") {
    return formatSteeringGuidance(
      [
        state.summary,
        state.requiredNextAction ? nextActionSentence(state.requiredNextAction) : "",
        state.exitCondition ? `Exit condition: ${state.exitCondition}.` : ""
      ]
        .filter(Boolean)
        .join(" "),
      "minimal"
    );
  }
  return [
    state.summary,
    state.requiredNextAction ? nextActionSentence(state.requiredNextAction) : "",
    state.exitCondition ? `Exit condition: ${state.exitCondition}.` : "",
    state.forbiddenPatterns?.length
      ? `Avoid: ${state.forbiddenPatterns.map((item) => `\`${item}\``).join(", ")}.`
      : "",
    state.evidenceScope ? `Evidence scope: ${state.evidenceScope}.` : ""
  ]
    .filter(Boolean)
    .join(" ");
}

export function resolveHostSteering(host: Pick<RunControlHost, "policyEngine">): SteeringVerbosity {
  return host.policyEngine?.getSteering?.() ?? "verbose";
}

export function renderRunControlState(state: RunControlState, steering: SteeringVerbosity): string {
  switch (state.kind) {
    case "recovery-mode":
      return renderRecoveryModeMessageWithEvidence(state.mode, state.evidence, steering);
    case "advisory":
      return formatAdvisoryState(state, steering);
    case "text":
      return formatSteeringGuidance(state.summary, steering);
  }
}

/** A recovery mode is always a recovery — never re-derived from its prose. */
export function familyOfState(state: RunControlState): ControlSignalKind | undefined {
  return state.kind === "recovery-mode" ? "recovery" : state.family;
}
