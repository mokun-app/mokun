import { describe, expect, it } from "vitest";
import {
  actionsRunIdFromUrl,
  normalizePullRequestState,
  pullRequestStatusOf,
  summarizeCheckRollup
} from "./git-pr-tools.js";

describe("summarizeCheckRollup", () => {
  it("reports none for an empty rollup", () => {
    expect(summarizeCheckRollup([])).toMatchObject({ state: "none", total: 0 });
    expect(summarizeCheckRollup(undefined)).toMatchObject({ state: "none", total: 0 });
  });

  it("is failing as soon as one check failed, even while others run", () => {
    const summary = summarizeCheckRollup([
      {
        __typename: "CheckRun",
        name: "test",
        status: "COMPLETED",
        conclusion: "FAILURE",
        detailsUrl: "https://github.com/o/r/actions/runs/42/job/7"
      },
      { __typename: "CheckRun", name: "lint", status: "IN_PROGRESS", conclusion: "" },
      { __typename: "StatusContext", context: "ci/legacy", state: "SUCCESS" }
    ]);
    expect(summary).toMatchObject({ state: "failing", total: 3, passed: 1, failed: 1, pending: 1 });
    expect(summary.failing).toEqual([
      { name: "test", url: "https://github.com/o/r/actions/runs/42/job/7" }
    ]);
  });

  it("is pending until every check concluded, passing when all passed or were skipped", () => {
    expect(summarizeCheckRollup([{ name: "a", status: "QUEUED" }]).state).toBe("pending");
    expect(
      summarizeCheckRollup([
        { name: "a", conclusion: "SUCCESS" },
        { name: "b", conclusion: "SKIPPED" }
      ]).state
    ).toBe("passing");
  });

  it("treats a failing StatusContext as failing", () => {
    expect(
      summarizeCheckRollup([
        { __typename: "StatusContext", context: "ci", state: "ERROR", targetUrl: "https://ci" }
      ]).failing
    ).toEqual([{ name: "ci", url: "https://ci" }]);
  });
});

describe("pull request helpers", () => {
  it("extracts the Actions run id from a check URL", () => {
    expect(actionsRunIdFromUrl("https://github.com/o/r/actions/runs/123456/job/9")).toBe("123456");
    expect(actionsRunIdFromUrl("https://ci.example.com/build/1")).toBeUndefined();
    expect(actionsRunIdFromUrl(undefined)).toBeUndefined();
  });

  it("says that the pull request conflicts only once GitHub knows", () => {
    const row = { number: 4, state: "OPEN", statusCheckRollup: [] };
    expect(pullRequestStatusOf({ ...row, mergeable: "CONFLICTING" }).conflicted).toBe(true);
    for (const mergeable of ["MERGEABLE", "UNKNOWN", undefined]) {
      expect(pullRequestStatusOf({ ...row, mergeable })).not.toHaveProperty("conflicted");
    }
  });

  it("normalizes the PR state", () => {
    expect(normalizePullRequestState("OPEN", true)).toBe("draft");
    expect(normalizePullRequestState("OPEN", false)).toBe("open");
    expect(normalizePullRequestState("MERGED", false)).toBe("merged");
    expect(normalizePullRequestState("CLOSED", false)).toBe("closed");
  });
});

describe("assertGhValue", () => {
  it("keeps model values from becoming gh flags", async () => {
    const { assertGhValue } = await import("./git-pr-tools.js");
    expect(assertGhValue("123", "pr")).toBe("123");
    expect(() => assertGhValue("--repo=evil/x", "pr")).toThrow(/must not start/);
  });
});
