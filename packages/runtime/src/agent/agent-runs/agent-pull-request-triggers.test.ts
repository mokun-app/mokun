import { makeTempDir } from "@mokun/core/test-support";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PULL_REQUEST_POLL_IDLE_MS } from "../../tools/git/git-pr-poll.js";
import type { OpenPullRequest } from "../../tools/git/git-pr-list.js";
import type { PullRequestTrigger } from "../sub-agent/pull-request-trigger.js";
import { AgentPullRequestTriggers } from "./agent-pull-request-triggers.js";
import { AgentRunLedger } from "./agent-run-ledger.js";
import type { AgentRunRequest, AgentRunStart } from "./agent-run-start.js";
import type { AgentTriggerDiagnosticWire } from "./agent-run-wire.js";
import type { ScheduledAgent } from "./agent-scheduler.js";

vi.mock("../pull-request-care/own-comments.js", () => ({
  chatWrote: (chat: string, body: string) => body === `written by ${chat}`
}));

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-03-02T09:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
});

const ROOT = "/work/lantern";

function pullRequest(number: number, failing: string[] = [], headSha = "aaa"): OpenPullRequest {
  return {
    status: {
      number,
      url: `https://github.com/acme/lantern/pull/${number}`,
      title: `Change ${number}`,
      state: "open",
      branch: `change-${number}`,
      checks: {
        state: failing.length > 0 ? "failing" : "passing",
        total: 1,
        passed: 0,
        failed: failing.length,
        pending: 0,
        failing: failing.map((name) => ({ name }))
      }
    },
    headSha,
    base: "main",
    author: number % 2 === 0 ? "ada" : "grace",
    fork: false,
    updatedAt: `${headSha}-${failing.length}`
  };
}

async function watcher(trigger: PullRequestTrigger, codeProjects = true) {
  const ledger = new AgentRunLedger(await makeTempDir("mokun-pr-triggers-"));
  const agent = {
    entry: { name: "keeper", title: "Keeper", triggers: [trigger] },
    project: { projectId: "", root: ROOT }
  } as unknown as ScheduledAgent;
  const state = {
    open: [] as OpenPullRequest[],
    answer: "started" as "started" | "busy",
    paused: false,
    offline: false,
    comments: [] as string[],
    diagnostics: [] as AgentTriggerDiagnosticWire[]
  };
  const started: AgentRunRequest[] = [];
  const stuck = vi.fn();
  const released: string[][] = [];
  const triggers = new AgentPullRequestTriggers({
    agents: () => [agent],
    home: () => ({ projectId: "", root: ROOT }),
    startRun: (request) => {
      if (state.answer === "busy") {
        return Promise.resolve<AgentRunStart>({
          status: "deferred",
          reason: "agent_busy",
          blockedBy: "run-0"
        });
      }
      started.push(request);
      return Promise.resolve({ status: "started", sessionId: `run-${started.length}` });
    },
    paused: () => state.paused,
    active: () => true,
    codeProjects,
    ledger,
    tellStuck: stuck,
    releaseWorktrees: (ids) => released.push([...ids]),
    onDiagnostics: (list) => (state.diagnostics = list),
    reads: {
      list: () =>
        state.offline
          ? Promise.reject(new Error("gh: not signed in"))
          : Promise.resolve({ pullRequests: state.open, complete: true }),
      login: () => Promise.resolve("ada"),
      comments: (_root, _number, known, _since, wroteText) =>
        Promise.resolve({
          counted: state.comments
            .filter((body) => !known.includes(body) && !wroteText(body))
            .map((body) => ({ id: body, author: "ada", body, at: "2026-03-02T09:05:00Z" })),
          ids: [...state.comments]
        })
    }
  });
  /** One poll interval passes. */
  const look = async () => {
    await vi.advanceTimersByTimeAsync(PULL_REQUEST_POLL_IDLE_MS);
    triggers.sync();
    await vi.advanceTimersByTimeAsync(0);
  };
  const numbers = () => started.map((request) => request.pullRequest?.origin.number);
  return { ledger, state, started, stuck, released, triggers, look, numbers };
}

describe("AgentPullRequestTriggers", () => {
  it("starts no run for what an earlier run answered on the pull request", async () => {
    const w = await watcher({ kind: "pull_request", on: ["commented"] });
    const touched = (times: number) => [{ ...pullRequest(1), updatedAt: `look ${times}` }];
    w.state.open = touched(0);
    await w.look();
    w.state.open = touched(1);
    w.state.comments = ["Please name the unit."];
    await w.look();
    w.state.open = touched(2);
    w.state.comments.push("written by run-1");
    await w.look();
    expect(w.numbers()).toEqual([1]);
    w.state.open = touched(3);
    w.state.comments.push("written by somebody else");
    await w.look();
    expect(w.numbers()).toEqual([1, 1]);
  });

  it("starts one run per pull request opened after it was switched on", async () => {
    const w = await watcher({ kind: "pull_request", on: ["opened"] });
    w.state.open = [pullRequest(1)];
    await w.look();
    w.state.open = [pullRequest(1), pullRequest(2), pullRequest(3)];
    await w.look();
    await w.look();
    expect(w.numbers()).toEqual([2, 3]);
    expect(w.started[0]?.pullRequest).toMatchObject({
      head: { branch: "change-2", headSha: "aaa" },
      origin: { occasions: ["opened"] }
    });
  });

  it("asks GitHub no more often than the poll interval", async () => {
    const w = await watcher({ kind: "pull_request", on: ["opened"] });
    await w.look();
    w.state.open = [pullRequest(2)];
    w.triggers.sync();
    await vi.advanceTimersByTimeAsync(0);
    expect(w.numbers()).toEqual([]);
  });

  it("takes only the user's own when asked to", async () => {
    const w = await watcher({ kind: "pull_request", on: ["opened"], mine: true });
    await w.look();
    w.state.open = [pullRequest(2), pullRequest(3)];
    await w.look();
    expect(w.numbers()).toEqual([2]);
  });

  it("keeps what a busy agent could not take, says that it waits, and starts it once free", async () => {
    const w = await watcher({ kind: "pull_request", on: ["opened"] });
    await w.look();
    w.state.open = [pullRequest(2)];
    w.state.answer = "busy";
    await w.look();
    expect(w.ledger.dueOccurrences({ kind: "pull_request" })).toMatchObject([
      { target: "2", lastReason: "agent_busy" }
    ]);
    w.state.answer = "started";
    w.triggers.serve();
    await vi.advanceTimersByTimeAsync(0);
    expect(w.numbers()).toEqual([2]);
    expect(w.ledger.dueOccurrences({ kind: "pull_request" })).toEqual([]);
  });

  it("starts one run for all that happened on a pull request", async () => {
    const w = await watcher({ kind: "pull_request", on: ["opened", "check_failed"] });
    await w.look();
    w.state.open = [pullRequest(2, ["test"])];
    await w.look();
    expect(w.started.map((request) => request.pullRequest?.origin.occasions)).toEqual([
      ["opened", "check_failed"]
    ]);
  });

  it("asks in the last run's chat when its fix did not help", async () => {
    const w = await watcher({ kind: "pull_request", on: ["check_failed"] });
    await w.look();
    w.state.open = [pullRequest(2, ["test"])];
    await w.look();
    w.state.open = [pullRequest(2, ["test"], "bbb")];
    await w.look();
    await w.look();
    expect(w.numbers()).toEqual([2]);
    expect(w.stuck.mock.calls).toEqual([["run-1", 2, [{ name: "test" }]]]);
  });

  it("lets the worktrees go once the pull request is merged or closed", async () => {
    const w = await watcher({ kind: "pull_request", on: ["opened"] });
    await w.look();
    w.state.open = [pullRequest(2)];
    await w.look();
    w.state.open = [];
    await w.look();
    expect(w.released).toEqual([["run-1"]]);
  });

  it("does not make up for what happened while it was paused", async () => {
    const w = await watcher({ kind: "pull_request", on: ["opened"] });
    await w.look();
    w.state.paused = true;
    w.state.open = [pullRequest(2)];
    await w.look();
    w.state.paused = false;
    await w.look();
    await w.look();
    expect(w.numbers()).toEqual([]);
  });

  it("reports that GitHub cannot be read, and takes it back", async () => {
    const w = await watcher({ kind: "pull_request", on: ["opened"] });
    w.state.offline = true;
    await w.look();
    expect(w.state.diagnostics).toMatchObject([
      { agent: "keeper", code: "pull_request_unreachable", detail: "gh: not signed in" }
    ]);
    w.state.offline = false;
    await w.look();
    expect(w.state.diagnostics).toEqual([]);
  });

  it("says in a chat project that it needs a code project", async () => {
    const w = await watcher({ kind: "pull_request", on: ["opened"] }, false);
    await w.look();
    expect(w.state.diagnostics).toMatchObject([{ code: "pull_request_no_project" }]);
  });
});
