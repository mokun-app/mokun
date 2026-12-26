import { beforeEach, describe, expect, it, vi } from "vitest";

import { GIT_NETWORK_CEILING_MS } from "../../platform/learned-exec.js";
import type { HostProgramOptions } from "../../workspace/host-git.js";

const calls: Array<{ args: readonly string[]; options: HostProgramOptions }> = [];
let respond: (args: readonly string[]) => string = () => "{}";

vi.mock("../../workspace/host-git.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../workspace/host-git.js")>()),
  runHostProgram: async (_file: string, args: readonly string[], options: HostProgramOptions) => {
    calls.push({ args, options });
    return { stdout: respond(args), stderr: "" };
  }
}));

const { gitPrReview } = await import("./git-pr-review.js");

beforeEach(() => {
  calls.length = 0;
});

function expectLearned(
  call: { options: HostProgramOptions } | undefined,
  op: string,
  priorMs: number
): void {
  expect(call?.options.timeout).toBeUndefined();
  expect(call?.options.learn).toMatchObject({
    key: `gh:${op}`,
    priorMs,
    ceilingMs: GIT_NETWORK_CEILING_MS
  });
}

describe("gh calls of pr_review run under a learned deadline", () => {
  it("fetch_comments carries a learned deadline, not a fixed timeout", async () => {
    respond = () => JSON.stringify({ url: "https://example.invalid/pr/1", title: "t", number: 1 });
    await gitPrReview("/tmp/does-not-matter", { action: "fetch_comments" });
    expectLearned(calls[0], "pr-comments", 30_000);
  });

  it("ci_logs reads each failing run's log under a learned deadline", async () => {
    respond = (args) =>
      args[0] === "pr"
        ? JSON.stringify({
            number: 7,
            url: "https://example.invalid/pr/7",
            title: "t",
            state: "OPEN",
            headRefName: "feature",
            statusCheckRollup: [
              {
                name: "unit",
                status: "COMPLETED",
                conclusion: "FAILURE",
                detailsUrl: "https://example.invalid/acme/kit/actions/runs/42/job/1"
              }
            ]
          })
        : "failed step output";
    await gitPrReview("/tmp/does-not-matter", { action: "ci_logs" });
    const logCall = calls.find((call) => call.args[0] === "run");
    expect(logCall?.args).toEqual(["run", "view", "42", "--log-failed"]);
    expectLearned(logCall, "run-view-log", 60_000);
  });
});
