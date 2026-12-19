import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { ChatStepView } from "../../domain/presentation.js";
import {
  projectBeats,
  RAIL_EXPLORE_ICONS,
  RAIL_LIVE_WINDOW,
  RAIL_MAX_TARGETS
} from "./rail-beats.js";

// `contracts/rail-beats.json` is the cross-client table: MokunGUIKit asserts the same cases.
interface BeatCase {
  name: string;
  live: boolean;
  steps: {
    id: string;
    kind: ChatStepView["kind"];
    phase: ChatStepView["phase"];
    title: string;
    subtitle?: string;
    icon?: string;
    subAgentId?: string;
    toolName?: string;
    targetPath?: string;
  }[];
  recoveredStepIds?: string[];
  runs?: { id: string; stepIds: string[] }[];
  beats: unknown[];
  liveThoughtId: string | null;
  visibleFrom: number;
  foldedSteps: number;
}

const contract = JSON.parse(
  readFileSync(new URL("../../../../../contracts/rail-beats.json", import.meta.url), "utf8")
) as {
  liveWindow: number;
  maxTargets: number;
  exploreIcons: string[];
  cases: BeatCase[];
};

describe("contracts/rail-beats.json", () => {
  it("shares the thresholds", () => {
    expect(RAIL_LIVE_WINDOW).toBe(contract.liveWindow);
    expect(RAIL_MAX_TARGETS).toBe(contract.maxTargets);
    expect([...RAIL_EXPLORE_ICONS]).toEqual(contract.exploreIcons);
  });

  it.each(contract.cases.map((c) => [c.name, c] as const))("%s", (_name, c) => {
    const steps = c.steps.map((step) => ({ summary: "", icon: "tool", ...step }) as ChatStepView);
    const projection = projectBeats(steps, c.live, {
      recoveredStepIds: c.recoveredStepIds,
      runs: c.runs
    });
    expect(projection.beats).toEqual(c.beats);
    expect(projection.liveThoughtId).toBe(c.liveThoughtId);
    expect(projection.visibleFrom).toBe(c.visibleFrom);
    expect(projection.foldedSteps).toBe(c.foldedSteps);
  });
});
