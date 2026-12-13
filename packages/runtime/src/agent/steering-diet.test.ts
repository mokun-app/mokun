import { describe, expect, it } from "vitest";

import { buildExploreRecoveryMode } from "./orchestrator/recovery-mode.js";
import {
  buildRecoveryModeMessage,
  buildRecoveryModeMessageForServing,
  buildRecoveryModeMessageResolved
} from "./orchestrator/recovery-mode.js";
import { buildExploreThinkingDemoteAdvisory } from "./orchestrator/explore-budget-policy.js";
import { renderRunControlState } from "./orchestrator/run-controls-render.js";
import { formatAdvisorySteering, resolveSteeringForServingClass } from "./steering-render.js";

describe("steering diet (WS-I)", () => {
  it("maps capable serving classes to minimal steering", () => {
    expect(resolveSteeringForServingClass("local_capable")).toBe("minimal");
    expect(resolveSteeringForServingClass("hosted")).toBe("minimal");
    expect(resolveSteeringForServingClass("local_fragile")).toBe("verbose");
  });

  it("renders shorter recovery messages on capable", () => {
    const mode = buildExploreRecoveryMode(6, "change");
    const verbose = buildRecoveryModeMessage(mode, { steering: "verbose" });
    const minimal = buildRecoveryModeMessageForServing(mode, "local_capable");
    expect(minimal.length).toBeLessThan(verbose.length * 0.6);
    expect(minimal).toContain("[RECOVERY MODE: discovery_stall]");
    expect(minimal).not.toContain("Suggested tools:");
  });

  it("buildRecoveryModeMessageResolved prefers ForServing when class is known", () => {
    const mode = buildExploreRecoveryMode(6, "change");
    const resolved = buildRecoveryModeMessageResolved(mode, "local_capable");
    const minimal = buildRecoveryModeMessageForServing(mode, "local_capable");
    expect(resolved).toBe(minimal);
    expect(buildRecoveryModeMessageResolved(mode)).toBe(
      buildRecoveryModeMessage(mode, { steering: "verbose" })
    );
  });

  it("formats explore thinking demote through the verbosity knob", () => {
    const advisory = buildExploreThinkingDemoteAdvisory(3);
    const verbose = renderRunControlState(advisory, "verbose");
    const minimal = renderRunControlState(advisory, "minimal");
    expect(minimal.length).toBeLessThan(verbose.length);
    expect(minimal).toContain("[EXPLORE → ACT]");
    expect(minimal.length).toBeLessThanOrEqual(160);
  });

  it("formatAdvisorySteering collapses minimal advisories to summary and next action", () => {
    const advisory = {
      summary: "[EXPLORE → ACT] Long summary that would repeat forbidden patterns.",
      requiredNextAction: "edit a known path",
      forbiddenPatterns: ["speculative defect catalogs"],
      exitCondition: "a write or answer"
    };
    const minimal = formatAdvisorySteering(advisory, "minimal");
    // The action stays (the summary no longer repeats it); the lists go.
    expect(minimal).toContain("Required next action: edit a known path.");
    expect(minimal).not.toContain("speculative defect catalogs");
  });
});
