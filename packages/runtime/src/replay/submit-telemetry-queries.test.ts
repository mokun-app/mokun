import { describe, expect, it } from "vitest";

import { aggregateSubmitTelemetryFromLogLines } from "./submit-telemetry-queries.js";
import { extractGreenfieldPolicyDecisionsFromLogLines } from "./submit-telemetry-queries.js";

describe("submit-telemetry-queries", () => {
  it("extracts submit_telemetry rows from log lines", () => {
    const lines = [
      '{"type":"trace_header","version":1}',
      JSON.stringify({
        type: "submit_telemetry",
        sequence: 2,
        recordedAt: "now",
        submitId: "s1",
        summary: {
          guardInterventions: 3,
          guardFires: [],
          recoveryEventsAllowed: 0,
          recoveryEventsByKind: [],
          steeringTokensWritten: 120,
          contextTokensWritten: 40,
          toolSurfaceGrowEvents: 1,
          permissionPrompts: 0,
          turnsToDone: 5,
          verifyRounds: 1
        }
      })
    ];
    const rows = aggregateSubmitTelemetryFromLogLines(lines);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.guardInterventions).toBe(3);
    expect(rows[0]?.steeringTokensWritten).toBe(120);
    expect(rows[0]?.contextTokensWritten).toBe(40);
  });

  it("extracts greenfield scaffold guard rows from log lines, old thrashBump stamps included", () => {
    const lines = [
      JSON.stringify({
        type: "policy_decision",
        layer: "guard",
        guardId: "greenfield_bootstrap",
        decision: "steer",
        servingClass: "local_capable",
        thrashBump: true,
        actClass: "greenfield_build",
        submitId: "s2"
      }),
      JSON.stringify({
        type: "policy_decision",
        layer: "guard",
        guardId: "explore_budget",
        decision: "steer"
      })
    ];
    const rows = extractGreenfieldPolicyDecisionsFromLogLines(lines);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      guardId: "greenfield_bootstrap",
      decision: "steer",
      servingClass: "local_capable",
      thrashBump: true
    });
  });
});
