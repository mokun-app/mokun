import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  diffLiveTurnPresentation,
  applyLiveTurnDelta,
  type LiveTurnDelta
} from "./live-turn-delta.js";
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

/** Every field, so a field added to the type has to be listed (and round-tripped) here. */
const COMPLETE: Required<LiveTurnPresentation> = {
  turnId: "turn_1",
  steps: [step("a"), step("b")],
  startedAt: 2000,
  groups: [{ id: "group_a", stepIds: ["a", "b"], collapses: true, chips: [] }],
  collapseSummary: "Wrote 2 files",
  collapsePhrases: [{ key: "text", args: { text: "Wrote 2 files" } }],
  filesChanged: { files: [], totalAdditions: 3, totalDeletions: 1 },
  deliverableFiles: [{ path: "artifacts/menu.pdf", displayName: "menu.pdf", kind: "pdf" }],
  bodiesDeferred: true,
  designStage: { stage: "write", change: false }
};

const BARE: LiveTurnPresentation = { turnId: "turn_1", steps: [], startedAt: 1000 };

function roundTrip(
  base: LiveTurnPresentation | null,
  next: LiveTurnPresentation | null
): LiveTurnPresentation | null {
  const diff = diffLiveTurnPresentation(base, next);
  if (diff.kind === "none") return base;
  if (diff.kind === "clear") return null;
  if (diff.kind === "full") return diff.presentation;
  return applyLiveTurnDelta(base, JSON.parse(JSON.stringify(diff.delta)));
}

describe("live-turn delta round trip", () => {
  const fields = Object.keys(COMPLETE) as Array<keyof LiveTurnPresentation>;

  it("sets, keeps and clears every field", () => {
    expect(roundTrip(BARE, COMPLETE)).toStrictEqual(COMPLETE);
    expect(roundTrip(COMPLETE, BARE)).toStrictEqual(BARE);
    const appended = { ...COMPLETE, steps: [...COMPLETE.steps, step("c")] };
    expect(roundTrip(COMPLETE, appended)).toStrictEqual(appended);
  });

  it.each(fields.filter((key) => key !== "turnId" && key !== "steps" && key !== "startedAt"))(
    "carries %s when it is the only change",
    (key) => {
      const next = { ...BARE, [key]: COMPLETE[key] };
      expect(diffLiveTurnPresentation(BARE, next).kind).toBe("delta");
      expect(roundTrip(BARE, next)).toStrictEqual(next);
      expect(roundTrip(next, BARE)).toStrictEqual(BARE);
    }
  );

  it("carries a moved start time and keeps it otherwise", () => {
    const moved = { ...BARE, startedAt: 1500 };
    expect(roundTrip(BARE, moved)).toStrictEqual(moved);
    expect(applyLiveTurnDelta(moved, { turnId: "turn_1", upsertSteps: [] }).startedAt).toBe(1500);
  });

  it("sends nothing for rebuilt phrase and file lists with the same content", () => {
    const rebuilt = {
      ...COMPLETE,
      collapsePhrases: structuredClone(COMPLETE.collapsePhrases),
      deliverableFiles: structuredClone(COMPLETE.deliverableFiles)
    };
    expect(diffLiveTurnPresentation(COMPLETE, rebuilt)).toEqual({ kind: "none" });
  });

  it("round-trips removal, in-place update, insertion above and another turn", () => {
    const [a, b] = COMPLETE.steps as [TurnStepSnapshot, TurnStepSnapshot];
    for (const steps of [[b], [a, { ...b, phase: "failed" as const }], [step("c"), a, b], [b, a]]) {
      expect(roundTrip(COMPLETE, { ...COMPLETE, steps })).toStrictEqual({ ...COMPLETE, steps });
    }
    expect(roundTrip(COMPLETE, { ...BARE, turnId: "turn_2" })).toStrictEqual({
      ...BARE,
      turnId: "turn_2"
    });
  });

  it("starts an empty rail for a turn that is not held", () => {
    const applied = applyLiveTurnDelta(COMPLETE, {
      turnId: "turn_2",
      upsertSteps: [],
      startedAt: 7
    });
    expect(applied).toStrictEqual({ turnId: "turn_2", steps: [], startedAt: 7 });
  });
});

describe("live-turn cases of the state-stream contract", () => {
  interface Patch {
    liveTurnPresentation?: LiveTurnPresentation | null;
    liveTurnDelta?: LiveTurnDelta;
  }
  const table = JSON.parse(
    readFileSync(new URL("../../../../contracts/state-stream.json", import.meta.url), "utf8")
  ) as {
    merge: Array<{
      name: string;
      state: Patch;
      patches: Patch[];
      after: Array<Record<string, unknown>>;
    }>;
  };
  const cases = table.merge.filter((c) => c.patches.some((patch) => patch.liveTurnDelta));
  const project = (value: unknown, path: string[]): unknown => {
    const [key, ...rest] = path;
    if (key === undefined) return value ?? null;
    if (Array.isArray(value)) return value.map((item) => project(item, path));
    return project((value as Record<string, unknown> | null | undefined)?.[key], rest);
  };

  it.each(cases)("$name", ({ state, patches, after }) => {
    let held: Patch = state;
    patches.forEach((patch, index) => {
      let turn =
        "liveTurnPresentation" in patch ? patch.liveTurnPresentation : held.liveTurnPresentation;
      if (patch.liveTurnDelta) turn = applyLiveTurnDelta(turn, patch.liveTurnDelta);
      held = { liveTurnPresentation: turn ?? null };
      for (const [path, expected] of Object.entries(after[index]!)) {
        expect(project(held, path.split("."))).toEqual(expected);
      }
    });
  });
});
