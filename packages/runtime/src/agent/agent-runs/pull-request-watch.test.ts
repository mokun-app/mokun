import { describe, expect, it } from "vitest";

import type { OpenPullRequest } from "../../tools/git/git-pr-list.js";
import {
  beginPullRequestWatch,
  commentsMayBeNew,
  judgePullRequest,
  parsePullRequestWatch
} from "./pull-request-watch.js";

const NOW = new Date("2026-03-02T09:00:00Z");

function pullRequest(
  number: number,
  extra: { failing?: string[]; headSha?: string; draft?: boolean; updatedAt?: string } = {}
): OpenPullRequest {
  const failing = (extra.failing ?? []).map((name) => ({ name }));
  return {
    status: {
      number,
      url: `https://github.com/acme/lantern/pull/${number}`,
      title: "Trim the wick",
      state: extra.draft ? "draft" : "open",
      branch: "fix-wick",
      checks: {
        state: failing.length > 0 ? "failing" : "passing",
        total: 2,
        passed: 2 - failing.length,
        failed: failing.length,
        pending: 0,
        failing
      }
    },
    headSha: extra.headSha ?? "aaa",
    base: "main",
    author: "ada",
    fork: false,
    updatedAt: extra.updatedAt ?? "2026-03-01T00:00:00Z"
  };
}

describe("opened", () => {
  it("takes no pull request that was open before, and each later one once", () => {
    const watch = beginPullRequestWatch([pullRequest(1)], NOW);
    expect(judgePullRequest(["opened"], watch.pullRequests["1"], pullRequest(1)).work).toEqual([]);
    const verdict = judgePullRequest(["opened"], undefined, pullRequest(2));
    expect(verdict.work).toEqual([{ kind: "opened" }]);
    expect(judgePullRequest(["opened"], verdict.next, pullRequest(2)).work).toEqual([]);
  });

  it("counts a draft once it is ready, also one that was there before", () => {
    const watch = beginPullRequestWatch([pullRequest(1, { draft: true })], NOW);
    const known = watch.pullRequests["1"];
    expect(judgePullRequest(["opened"], known, pullRequest(1, { draft: true })).work).toEqual([]);
    expect(judgePullRequest(["opened"], known, pullRequest(1)).work).toEqual([{ kind: "opened" }]);
  });
});

describe("check_failed", () => {
  it("leaves a check that was red before alone until another commit", () => {
    const red = pullRequest(1, { failing: ["lint"] });
    const known = beginPullRequestWatch([red], NOW).pullRequests["1"];
    expect(judgePullRequest(["check_failed"], known, red).work).toEqual([]);
    const later = pullRequest(1, { failing: ["lint"], headSha: "bbb" });
    expect(judgePullRequest(["check_failed"], known, later).work).toEqual([
      { kind: "check_failed", checks: [{ name: "lint" }] }
    ]);
  });

  it("starts one run per failure and leaves a check that fails again to the user", () => {
    const first = judgePullRequest(
      ["check_failed"],
      undefined,
      pullRequest(1, { failing: ["test"] })
    );
    expect(first.work[0]?.kind).toBe("check_failed");
    const same = judgePullRequest(
      ["check_failed"],
      first.next,
      pullRequest(1, { failing: ["test"] })
    );
    expect(same.work).toEqual([]);
    const again = pullRequest(1, { failing: ["test"], headSha: "bbb" });
    const second = judgePullRequest(["check_failed"], first.next, again);
    expect(second.work).toEqual([]);
    expect(second.stuck).toEqual([{ name: "test" }]);
    expect(judgePullRequest(["check_failed"], second.next, again).stuck).toBeUndefined();
  });
});

describe("commented", () => {
  const comment = { id: "c2", author: "grace", body: "Please rename it.", at: "" } as never;

  it("reads comments only when the pull request moved", () => {
    const known = beginPullRequestWatch([pullRequest(1)], NOW).pullRequests["1"];
    expect(commentsMayBeNew(known, pullRequest(1))).toBe(false);
    expect(commentsMayBeNew(known, pullRequest(1, { updatedAt: "later" }))).toBe(true);
    expect(commentsMayBeNew(undefined, pullRequest(2))).toBe(true);
  });

  it("starts for the ones that count and remembers all it read", () => {
    const moved = pullRequest(1, { updatedAt: "later" });
    const verdict = judgePullRequest(["commented"], undefined, moved, {
      counted: [comment],
      ids: ["c1", "c2"]
    });
    expect(verdict.work).toEqual([{ kind: "commented", comments: [comment] }]);
    expect(verdict.next.memory.commentIds).toEqual(["c1", "c2"]);
    expect(commentsMayBeNew(verdict.next, moved)).toBe(false);
    const quiet = judgePullRequest(["commented"], verdict.next, moved, {
      counted: [],
      ids: ["c1"]
    });
    expect(quiet.work).toEqual([]);
  });
});

describe("parsePullRequestWatch", () => {
  it("reads back what was stored and begins anew on anything else", () => {
    const watch = beginPullRequestWatch([pullRequest(1, { failing: ["lint"] })], NOW);
    expect(parsePullRequestWatch(JSON.stringify(watch))).toEqual(watch);
    expect(parsePullRequestWatch("{")).toBeUndefined();
    expect(parsePullRequestWatch("{}")).toBeUndefined();
    expect(parsePullRequestWatch(undefined)).toBeUndefined();
  });
});
