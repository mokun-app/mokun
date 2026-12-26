import { describe, expect, it } from "vitest";

import type { StoreMessage } from "../../contracts/store-message.js";
import { buildToolPresentation } from "./build-tool-presentation.js";
import { buildTurnGroups } from "./build-turn-groups.js";
import { LiveTurnTracker } from "./live-turn-tracker.js";
import type { LiveTurnSeedEntry } from "./live-turn-seed.js";
import { reconstructTurnSteps } from "./turn-presentation-reconstruct.js";

const SUGGEST_ARGS = {
  action: "suggest",
  title: "Tidy the garden notes",
  summary: "Sort the notes by season.",
  prompt: "Sort the garden notes in notes/ by season and list what is missing."
};

function groupedToolSteps(steps: Parameters<typeof buildTurnGroups>[0]): number[] {
  return buildTurnGroups(steps).map((group) => group.stepIds.length);
}

describe("outline steps behind a frontdoor", () => {
  it("lets a live `session action=suggest` step stay out of the turn group", () => {
    const tracker = new LiveTurnTracker();
    tracker.upsertTool({ toolCallId: "c1", toolName: "workspace_read", args: { path: "a.txt" } });
    tracker.completeTool("c1");
    tracker.upsertTool({ toolCallId: "c2", toolName: "session", args: SUGGEST_ARGS });
    tracker.completeTool("c2");
    tracker.upsertTool({ toolCallId: "c3", toolName: "session", args: { action: "list" } });
    tracker.completeTool("c3");

    const steps = tracker.getPresentation()!.steps;
    expect(steps.map((step) => step.outline)).toEqual([undefined, true, undefined]);
    expect(groupedToolSteps(steps)).toEqual([2]);
  });

  it("takes the stamp when the arguments arrive after the step opened", () => {
    const tracker = new LiveTurnTracker();
    tracker.upsertTool({ toolCallId: "c1", toolName: "session" });
    expect(tracker.getPresentation()!.steps[0]!.outline).toBeUndefined();
    tracker.upsertTool({ toolCallId: "c1", toolName: "session", args: SUGGEST_ARGS });
    tracker.completeTool("c1");
    expect(tracker.getPresentation()!.steps[0]!.outline).toBe(true);
  });

  it("seeds the stamp from a stored tool message", () => {
    const presentation = buildToolPresentation({
      toolName: "session",
      args: SUGGEST_ARGS,
      phase: "completed"
    });
    const seed: LiveTurnSeedEntry[] = [
      {
        kind: "tool",
        toolCallId: "s1",
        toolName: "session",
        presentation: { title: presentation.title, summary: presentation.summary, outline: true }
      },
      { kind: "tool", toolCallId: "s2", toolName: "workspace_read" }
    ];
    const tracker = new LiveTurnTracker(() => seed);
    tracker.upsertTool({ toolCallId: "c9", toolName: "workspace_read", args: { path: "b.txt" } });
    const steps = tracker.getPresentation()!.steps;
    expect(steps[0]!.outline).toBe(true);
    expect(groupedToolSteps(steps)).toEqual([2]);
  });

  it("reconstructs the outline row from the stored presentation", () => {
    const presentation = buildToolPresentation({
      toolName: "session",
      args: SUGGEST_ARGS,
      phase: "completed"
    });
    const messages = [
      { id: "u1", role: "user", text: "Plan my week", createdAt: 1 },
      { id: "t1", role: "tool", text: "ok", createdAt: 2, toolName: "workspace_read" },
      {
        id: "t2",
        role: "tool",
        text: "ok",
        createdAt: 3,
        toolName: "session",
        toolCallId: "call-suggest",
        presentation
      },
      { id: "t3", role: "tool", text: "ok", createdAt: 4, toolName: "workspace_search" }
    ] as StoreMessage[];
    const steps = reconstructTurnSteps(messages, { start: 1, end: 4 });
    expect(steps.find((step) => step.toolName === "session")?.outline).toBe(true);
    expect(groupedToolSteps(steps)).toEqual([2]);
  });

  it("still treats the legacy tool name as an outline row", () => {
    const messages = [
      { id: "u1", role: "user", text: "Plan my week", createdAt: 1 },
      { id: "t1", role: "tool", text: "ok", createdAt: 2, toolName: "suggest_side_task" },
      { id: "t2", role: "tool", text: "ok", createdAt: 3, toolName: "workspace_read" }
    ] as StoreMessage[];
    expect(groupedToolSteps(reconstructTurnSteps(messages, { start: 1, end: 3 }))).toEqual([1]);
  });
});
