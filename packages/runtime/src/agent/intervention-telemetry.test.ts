import { describe, expect, it } from "vitest";
import {
  interventionTelemetrySnapshot,
  interventionsPer100Turns,
  recordDiscard,
  recordHarnessTurn,
  recordIntervention,
  resetInterventionTelemetry
} from "./intervention-telemetry.js";

describe("intervention-telemetry", () => {
  it("computes interventions per 100 turns", () => {
    resetInterventionTelemetry();
    recordHarnessTurn();
    recordHarnessTurn();
    recordIntervention();
    expect(interventionsPer100Turns()).toBe(50);
    expect(interventionTelemetrySnapshot()).toEqual({
      interventions: 1,
      turns: 2,
      per100: 50,
      discards: 0,
      silentDiscards: 0,
      visibleDiscards: 0,
      byGuardId: {}
    });
  });

  it("counts silent and visible discards", () => {
    resetInterventionTelemetry();
    recordDiscard({ silent: true, code: "text_only_tool_plan" });
    recordDiscard({ silent: false, code: "text_only_tool_plan" });
    expect(interventionTelemetrySnapshot()).toMatchObject({
      discards: 2,
      silentDiscards: 1,
      visibleDiscards: 1
    });
  });

  it("tags interventions by guard id", () => {
    resetInterventionTelemetry();
    recordIntervention({ guardId: "workspace_ls_loop" });
    recordIntervention({ guardId: "workspace_ls_loop" });
    recordIntervention({ guardId: "path_boundary" });
    expect(interventionTelemetrySnapshot().byGuardId).toEqual({
      workspace_ls_loop: 2,
      path_boundary: 1
    });
  });
});
