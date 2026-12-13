import { describe, expect, it } from "vitest";

import {
  designMomentEvent,
  designResultOutcome,
  momentVariant,
  parseClientDesignMoment,
  timedDesignMoment,
  type DesignMomentInput
} from "./design-moments.js";

describe("designMomentEvent", () => {
  it("rounds the wait and carries the serving class and the submit only when known", () => {
    expect(
      designMomentEvent(
        { moment: "first_draft", variant: "new_replace", outcome: "ok", durationMs: 812.6 },
        { servingClass: "hosted", submitId: "s-1" }
      )
    ).toEqual({
      type: "design_moment",
      moment: "first_draft",
      variant: "new_replace",
      outcome: "ok",
      durationMs: 813,
      servingClass: "hosted",
      submitId: "s-1"
    });
    expect(
      designMomentEvent({ moment: "edit_saved", outcome: "failed", durationMs: -4 }, {})
    ).toEqual({ type: "design_moment", moment: "edit_saved", outcome: "failed", durationMs: 0 });
  });
});

describe("timedDesignMoment", () => {
  it("records the result's outcome after the run, and a throw as failed", async () => {
    const seen: DesignMomentInput[] = [];
    const sink = (input: DesignMomentInput) => void seen.push(input);
    const result = await timedDesignMoment(
      sink,
      "history_step",
      async () => ({ handled: true, result: { success: true } }),
      (answer) => ({ ...designResultOutcome(answer), variant: "undo" })
    );
    expect(result).toEqual({ handled: true, result: { success: true } });
    expect(seen).toMatchObject([{ moment: "history_step", outcome: "ok", variant: "undo" }]);

    await expect(
      timedDesignMoment(
        sink,
        "edit_saved",
        async () => {
          throw new Error("boom");
        },
        () => ({ outcome: "ok" })
      )
    ).rejects.toThrow("boom");
    expect(seen[1]).toMatchObject({ moment: "edit_saved", outcome: "failed" });
  });

  it("reads a refused answer as failed", () => {
    expect(designResultOutcome({ handled: true, result: { success: false } })).toEqual({
      outcome: "failed"
    });
    expect(designResultOutcome({ handled: false })).toEqual({ outcome: "failed" });
  });
});

describe("parseClientDesignMoment", () => {
  it("accepts the client's moments with a bounded wait and a token variant", () => {
    expect(
      parseClientDesignMoment({ moment: "history_painted", durationMs: 31, variant: "undo" })
    ).toEqual({ moment: "history_painted", outcome: "ok", durationMs: 31, variant: "undo" });
    expect(
      parseClientDesignMoment({ moment: "edit_painted", durationMs: 9, outcome: "failed" })
    ).toMatchObject({ outcome: "failed" });
    expect(
      parseClientDesignMoment({ moment: "edit_painted", durationMs: 9, variant: "/etc/passwd" })
    ).toMatchObject({ variant: "other" });
  });

  it("refuses the runtime's own moments, a negative, an absurd or a missing wait", () => {
    for (const bad of [
      null,
      { moment: "quick_edit", durationMs: 5 },
      { moment: "edit_painted", durationMs: -1 },
      { moment: "edit_painted", durationMs: 3_600_000 },
      { moment: "edit_painted", durationMs: "5" },
      { moment: "edit_painted" }
    ]) {
      expect(parseClientDesignMoment(bad)).toBeNull();
    }
  });

  it("keeps variants to lower-case tokens", () => {
    expect(momentVariant("stale")).toBe("stale");
    expect(momentVariant("Not a token")).toBe("other");
  });
});
