import { describe, expect, it } from "vitest";

import { buildExploreRecoveryMode } from "./orchestrator/recovery/recovery-mode.js";
import {
  buildRecoveryModeMessage,
  buildRecoveryModeMessageForServing,
  buildRecoveryModeMessageResolved
} from "./orchestrator/recovery/recovery-mode.js";
import { resolveSteeringForServingClass } from "./policy/steering-render.js";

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
});
