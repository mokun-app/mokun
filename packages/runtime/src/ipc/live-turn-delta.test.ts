import { describe, expect, it } from "vitest";
import { diffLiveTurnPresentation, applyLiveTurnDelta } from "./live-turn-delta.js";
import type { LiveTurnPresentation, TurnStepSnapshot } from "../contracts/presentation-types.js";
import type { TurnGroup } from "../contracts/turn-group-types.js";

function step(id: string, title = id): TurnStepSnapshot {
  return {
    id,
    kind: "tool",
    phase: "completed",
    title,
    summary: title,
    icon: "write"
  };
}

function turn(steps: TurnStepSnapshot[], turnId = "turn_1"): LiveTurnPresentation {
  return { turnId, steps, startedAt: 1000, collapseSummary: "Edited" };
}

describe("live-turn-delta", () => {
  it("returns none when reference-equal", () => {
    const presentation = turn([step("a")]);
    expect(diffLiveTurnPresentation(presentation, presentation)).toEqual({ kind: "none" });
  });

  it("clears when next is null", () => {
    expect(diffLiveTurnPresentation(turn([step("a")]), null)).toEqual({ kind: "clear" });
  });

  it("full-replaces on turnId change", () => {
    const next = turn([step("a")], "turn_2");
    expect(diffLiveTurnPresentation(turn([step("a")]), next)).toEqual({
      kind: "full",
      presentation: next
    });
  });

  it("deltas an appended step", () => {
    const a = step("a");
    const b = step("b");
    const previous = turn([a]);
    const next = turn([a, b]);
    expect(diffLiveTurnPresentation(previous, next)).toEqual({
      kind: "delta",
      delta: { turnId: "turn_1", upsertSteps: [b] }
    });
  });

  it("full-replaces when a new step lands above an existing one (answer above its call's tools)", () => {
    const thought = { ...step("think"), kind: "thinking" as const };
    const read = step("read");
    const edit = step("edit");
    const answer = { ...step("answer"), kind: "answer" as const, summary: "I'll build the app" };
    const previous = turn([thought, read, edit]);
    const next = turn([thought, answer, read, edit]);
    const diff = diffLiveTurnPresentation(previous, next);
    expect(diff).toEqual({ kind: "full", presentation: next });
  });

  it("applyLiveTurnDelta merges upserts", () => {
    const a = step("a");
    const b = step("b");
    const merged = applyLiveTurnDelta(turn([a]), {
      turnId: "turn_1",
      upsertSteps: [b]
    });
    expect(merged.steps.map((s) => s.id)).toEqual(["a", "b"]);
  });

  describe("groups", () => {
    const group = (text: string): TurnGroup => ({
      id: "group_a",
      stepIds: ["a"],
      collapses: false,
      chips: [{ phrase: { key: "text", args: { text } }, text }]
    });

    it("replaces groups only when they changed", () => {
      const a = step("a");
      const groups = [group("1 search")];
      const previous = { ...turn([a]), groups };
      expect(diffLiveTurnPresentation(previous, { ...turn([a]), groups })).toEqual({
        kind: "none"
      });
      const changed = [group("2 searches")];
      expect(diffLiveTurnPresentation(previous, { ...turn([a]), groups: changed })).toEqual({
        kind: "delta",
        delta: { turnId: "turn_1", upsertSteps: [], groups: changed }
      });
    });

    it("clears groups with null and applies them back", () => {
      const a = step("a");
      const groups = [group("1 search")];
      const withGroups = { ...turn([a]), groups };
      const cleared = diffLiveTurnPresentation(withGroups, turn([a]));
      expect(cleared).toEqual({
        kind: "delta",
        delta: { turnId: "turn_1", upsertSteps: [], groups: null }
      });
      const applied = applyLiveTurnDelta(withGroups, {
        turnId: "turn_1",
        upsertSteps: [],
        groups: null
      });
      expect(applied.groups).toBeUndefined();
      expect(
        applyLiveTurnDelta(turn([a]), { turnId: "turn_1", upsertSteps: [], groups }).groups
      ).toBe(groups);
    });
  });
});
