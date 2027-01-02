import { describe, expect, it } from "vitest";

import type { PullRequestComment } from "../../tools/git/git-pr-comments.js";
import { summarizeCheckRollup } from "../../tools/git/git-pr-tools.js";
import {
  firstMemory,
  pullRequestNews,
  type PullRequestLook,
  type PullRequestMemory
} from "./pull-request-events.js";

const EMPTY: PullRequestMemory = { commentIds: [], failedChecks: {}, stuckChecks: [] };
const ALL = { checks: true, comments: true };

function look(
  headSha: string,
  checks: Record<string, "SUCCESS" | "FAILURE" | "">,
  extra: { comments?: PullRequestComment[]; state?: string; mergeable?: boolean } = {}
): PullRequestLook {
  return {
    status: {
      number: 42,
      url: "https://github.com/acme/tiles/pull/42",
      title: "Clamp the zoom",
      state: (extra.state ?? "open") as PullRequestLook["status"]["state"],
      branch: "clamp-zoom",
      checks: summarizeCheckRollup(
        Object.entries(checks).map(([name, conclusion]) => ({ name, conclusion }))
      )
    },
    headSha,
    mergeable: extra.mergeable ?? false,
    comments: extra.comments ?? [],
    commentIds: []
  };
}

const comment = (id: string, at = "2026-01-02T10:00:00Z"): PullRequestComment => ({
  id,
  author: "mira",
  body: "Please rename this.",
  at
});

/** The event kinds of a series of looks, one entry per look. */
function run(looks: PullRequestLook[], interest = ALL, memory = EMPTY): string[][] {
  return looks.map((each) => {
    const news = pullRequestNews(memory, each, interest);
    memory = news.memory;
    return news.events.map((event) => event.kind);
  });
}

describe("pullRequestNews", () => {
  it("reports a red check once per commit, also while others still run", () => {
    expect(
      run([
        look("a", { unit: "FAILURE", lint: "" }),
        look("a", { unit: "FAILURE", lint: "SUCCESS" })
      ])
    ).toEqual([["check_failed"], []]);
  });

  it("reports a second check that turns red on the same commit", () => {
    const first = pullRequestNews(EMPTY, look("a", { unit: "FAILURE", lint: "" }), ALL);
    const second = pullRequestNews(
      first.memory,
      look("a", { unit: "FAILURE", lint: "FAILURE" }),
      ALL
    );
    expect(second.events).toEqual([{ kind: "check_failed", checks: [{ name: "lint" }] }]);
  });

  it("asks once when the check is red again after a fix, and starts over after a green run", () => {
    expect(
      run([
        look("a", { unit: "FAILURE" }),
        look("b", { unit: "" }),
        look("b", { unit: "FAILURE" }),
        look("c", { unit: "FAILURE" }),
        look("d", { unit: "SUCCESS" }),
        look("e", { unit: "FAILURE" })
      ])
    ).toEqual([["check_failed"], [], ["check_stuck"], [], [], ["check_failed"]]);
  });

  it("does not take a run under way for a green one", () => {
    const { memory } = pullRequestNews(EMPTY, look("a", { unit: "FAILURE" }), ALL);
    expect(pullRequestNews(memory, look("b", { unit: "" }), ALL).memory.failedChecks).toEqual({
      unit: "a"
    });
  });

  it("finds what is red once work on checks is switched on", () => {
    const red = look("a", { unit: "FAILURE" });
    const off = pullRequestNews(EMPTY, red, { checks: false, comments: true });
    expect(off.events).toEqual([]);
    expect(run([red], ALL, off.memory)).toEqual([["check_failed"]]);
  });

  it("remembers comments nobody works on, so they are not worked on later", () => {
    const { events, memory } = pullRequestNews(
      EMPTY,
      look("a", {}, { comments: [comment("comment:1")] }),
      { checks: true, comments: false }
    );
    expect(events).toEqual([]);
    expect(memory.commentIds).toEqual(["comment:1"]);
  });

  it("says once per commit that it is ready, never with a new comment or as a draft", () => {
    const green = look("a", { unit: "SUCCESS" }, { mergeable: true });
    expect(run([green, green, { ...green, headSha: "b" }])).toEqual([["ready"], [], ["ready"]]);
    expect(run([{ ...green, comments: [comment("comment:1")] }, green])).toEqual([
      ["commented"],
      ["ready"]
    ]);
    expect(run([look("a", { unit: "SUCCESS" }, { mergeable: true, state: "draft" })])).toEqual([
      []
    ]);
  });

  it("is not ready while the chat's branch holds commits that were not pushed", () => {
    const green = look("a", { unit: "SUCCESS" }, { mergeable: true });
    expect(run([{ ...green, unpushed: true }, green])).toEqual([[], ["ready"]]);
  });

  it("tells of a conflict once until it is gone, whatever GitHub still has to work out", () => {
    const at = (conflicted?: boolean) => ({
      ...look("a", { unit: "" }),
      ...(conflicted === undefined ? {} : { conflicted })
    });
    expect(run([at(false), at(true), at(), at(true), at(false), at(true)])).toEqual([
      [],
      ["conflict"],
      [],
      [],
      [],
      ["conflict"]
    ]);
  });

  it("ends with the pull request and reports nothing else", () => {
    expect(run([look("a", { unit: "FAILURE" }, { state: "merged" })])).toEqual([["ended"]]);
  });
});

describe("firstMemory", () => {
  it("leaves comments newer than the last commit open", () => {
    const memory = firstMemory(
      [comment("comment:1", "2026-01-01T08:00:00Z"), comment("comment:2", "2026-01-03T08:00:00Z")],
      "2026-01-02T00:00:00Z"
    );
    expect(memory.commentIds).toEqual(["comment:1"]);
  });
});
