import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { UserActClass, WorkspaceOccupancy } from "./task-harness/task-harness-types.js";
import { classifyUserActClass } from "./task-harness/task-harness-act-class.js";

interface ReplayFixture {
  sources: Array<{
    id: string;
    kind: "trace" | "code_session";
    legacyBlockingControls?: number;
  }>;
  userCases: Array<{
    source: string;
    text: string;
    occupancy: WorkspaceOccupancy;
    legacyActClass: UserActClass;
    expectedActClass: UserActClass;
    judgment: string;
  }>;
}

const fixture = JSON.parse(
  readFileSync(new URL("./fixtures/harness-integrity-history-shapes.json", import.meta.url), "utf8")
) as ReplayFixture;

describe("harness integrity replay of stored-history shapes", () => {
  it("covers the incident trace and at least five independent code-mode sessions", () => {
    expect(fixture.sources.filter((source) => source.kind === "trace")).toHaveLength(1);
    expect(
      fixture.sources.filter((source) => source.kind === "code_session").length
    ).toBeGreaterThanOrEqual(5);
    expect(fixture.sources.find((source) => source.kind === "trace")?.legacyBlockingControls).toBe(
      26
    );
  });

  it("keeps user submits of those shapes on the corrected task-shape snapshot", () => {
    for (const testCase of fixture.userCases) {
      expect(classifyUserActClass(testCase.text, testCase.occupancy), testCase.judgment).toBe(
        testCase.expectedActClass
      );
    }

    expect(
      fixture.userCases.filter((testCase) => testCase.legacyActClass === "bug_report")
    ).toHaveLength(0);
    expect(
      fixture.userCases.filter((testCase) => testCase.expectedActClass === "bug_report")
    ).toHaveLength(0);
    expect(
      fixture.userCases.filter((testCase) => testCase.legacyActClass === "greenfield_build")
    ).toHaveLength(3);
    expect(
      fixture.userCases.filter((testCase) => testCase.expectedActClass === "greenfield_build")
    ).toHaveLength(5);
  });
});
