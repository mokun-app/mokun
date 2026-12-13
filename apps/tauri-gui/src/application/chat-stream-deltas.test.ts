import { describe, expect, it } from "vitest";
import { applyWireLiveTurnDelta, readWireLiveTurnDelta } from "./chat-stream-deltas.js";

const group = { id: "group_s1", stepIds: ["s1"], collapses: false, chips: [] };

describe("live turn delta groups", () => {
  it("replaces the groups when the delta carries them and clears them on null", () => {
    const first = readWireLiveTurnDelta({
      turnId: "t",
      upsertSteps: [{ id: "s1" }],
      groups: [group]
    });
    const turn = applyWireLiveTurnDelta(null, first!);
    expect(turn.groups).toEqual([group]);

    const untouched = applyWireLiveTurnDelta(turn, { turnId: "t", upsertSteps: [{ id: "s2" }] });
    expect(untouched.groups).toEqual([group]);

    const cleared = applyWireLiveTurnDelta(
      untouched,
      readWireLiveTurnDelta({ turnId: "t", upsertSteps: [], groups: null })!
    );
    expect(cleared.groups).toBeUndefined();
  });

  it("rejects groups that are not a list", () => {
    expect(readWireLiveTurnDelta({ turnId: "t", upsertSteps: [], groups: "x" })).toBeNull();
  });
});
