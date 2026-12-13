import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { ChatStepView } from "../../domain/presentation.js";
import { projectRail, RAIL_LIVE_WINDOW, RAIL_MAX_TARGETS, settleRail } from "./rail-rows.js";

// `contracts/rail-rows.json` is the cross-client table: MokunGUIKit asserts the same cases.
interface RailCase {
  name: string;
  live: boolean;
  steps: {
    id: string;
    kind: ChatStepView["kind"];
    phase: ChatStepView["phase"];
    title: string;
    subtitle?: string;
    subAgentId?: string;
    toolName?: string;
    targetPath?: string;
  }[];
  recoveredStepIds?: string[];
  runs?: { id: string; stepIds: string[] }[];
  rows: unknown[];
  liveThoughtId: string | null;
  visibleFrom: number;
  foldedSteps: number;
}

interface SettleCase {
  name: string;
  live: boolean;
  steps: RailCase["steps"];
  keptStepIds: string[];
  pulses: unknown[];
}

const contract = JSON.parse(
  readFileSync(new URL("../../../../../contracts/rail-rows.json", import.meta.url), "utf8")
) as { liveWindow: number; maxTargets: number; cases: RailCase[]; settleCases: SettleCase[] };

describe("contracts/rail-rows.json", () => {
  it("shares the thresholds", () => {
    expect(RAIL_LIVE_WINDOW).toBe(contract.liveWindow);
    expect(RAIL_MAX_TARGETS).toBe(contract.maxTargets);
  });

  it.each(contract.cases.map((c) => [c.name, c] as const))("%s", (_name, c) => {
    const steps = c.steps.map((step) => ({ ...step, summary: "", icon: "tool" }) as ChatStepView);
    const projection = projectRail(steps, c.live, {
      recoveredStepIds: c.recoveredStepIds,
      runs: c.runs
    });
    expect(projection.rows).toEqual(c.rows);
    expect(projection.liveThoughtId).toBe(c.liveThoughtId);
    expect(projection.visibleFrom).toBe(c.visibleFrom);
    expect(projection.foldedSteps).toBe(c.foldedSteps);
  });

  it.each(contract.settleCases.map((c) => [c.name, c] as const))("settle: %s", (_name, c) => {
    const steps = c.steps.map((step) => ({ ...step, summary: "", icon: "tool" }) as ChatStepView);
    const settled = settleRail(steps, c.live);
    expect(settled.keptSteps.map((step) => step.id)).toEqual(c.keptStepIds);
    expect(settled.pulses).toEqual(c.pulses);
  });
});
