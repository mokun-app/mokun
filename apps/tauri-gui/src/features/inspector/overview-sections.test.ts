import { describe, expect, it } from "vitest";
import {
  overviewSectionHeadings,
  overviewSectionOpen,
  overviewSectionSet
} from "./overview-sections.js";

const empty = { planSteps: 0, files: 0, library: 0, sources: 0 };

describe("overviewSectionHeadings", () => {
  it("leaves out empty sections", () => {
    expect(overviewSectionHeadings(empty)).toEqual([]);
    expect(overviewSectionHeadings({ ...empty, sources: 4 })).toEqual([
      { id: "sources", count: "4" }
    ]);
  });

  it("leaves the plan without a count (the dock keeps it) and counts the rest, in order", () => {
    expect(
      overviewSectionHeadings({
        planSteps: 6,
        files: 3,
        library: 1,
        sources: 7
      })
    ).toEqual([
      { id: "plan" },
      { id: "files", count: "3" },
      { id: "library", count: "1" },
      { id: "sources", count: "7" }
    ]);
  });

  it("keeps a plan whose steps were all cancelled", () => {
    expect(overviewSectionHeadings({ ...empty, planSteps: 2 })).toEqual([{ id: "plan" }]);
  });
});

describe("overview open state", () => {
  it("starts with Sources closed and the other sections open", () => {
    expect(overviewSectionOpen({}, "s1", "sources")).toBe(false);
    expect(overviewSectionOpen({}, "s1", "plan")).toBe(true);
  });

  it("remembers each chat on its own", () => {
    const state = overviewSectionSet(
      overviewSectionSet({}, "s1", "sources", true),
      "s1",
      "plan",
      false
    );
    expect(overviewSectionOpen(state, "s1", "sources")).toBe(true);
    expect(overviewSectionOpen(state, "s1", "plan")).toBe(false);
    expect(overviewSectionOpen(state, "s2", "sources")).toBe(false);
    expect(overviewSectionOpen(state, "s2", "plan")).toBe(true);
  });

  it("returns the same state when nothing changes", () => {
    const state = overviewSectionSet({}, "s1", "files", false);
    expect(overviewSectionSet(state, "s1", "files", false)).toBe(state);
    expect(overviewSectionSet({}, null, "files", true)).toEqual({});
  });
});
