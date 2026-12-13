import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import type { SubAgentSession } from "../sub-agent/sub-agent-executor.js";
import type { SubAgentRunResult } from "../sub-agent/types.js";
import { driveSubAgentRun, SubAgentRunFailure } from "./sub-agent-run-drive.js";

function repo(): string {
  const root = makeTempDirSync("mokun-run-drive-");
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, stdio: "pipe" });
  git("init", "-q");
  git("config", "user.name", "t");
  git("config", "user.email", "t@t");
  writeFileSync(path.join(root, "a.txt"), "committed\n");
  git("add", "-A");
  git("commit", "-q", "-m", "init");
  return root;
}

describe("driveSubAgentRun worktree lifecycle", () => {
  it("merges the agent's files and releases the worktree when a stop hook throws", async () => {
    const root = repo();
    const session = {
      state: { id: "agent-77", name: "Glyph", type: "general", goal: "g", status: "running" },
      config: { cwd: root },
      inbox: []
    } as unknown as SubAgentSession;
    let worktreeRoot = "";
    const run = async (): Promise<SubAgentRunResult> => {
      worktreeRoot = session.config.cwd!;
      writeFileSync(path.join(worktreeRoot, "made.txt"), "by the agent\n");
      return { output: "done", finalMessage: "done", completedNaturally: true, filesWritten: [] };
    };

    const failure = await driveSubAgentRun({
      session,
      run,
      worker: { id: "agent-77", name: "Glyph" },
      abortSignal: new AbortController().signal,
      workspaceRoot: root,
      sessionKey: "chat-1",
      hookRunner: {
        run: async () => {
          throw new Error("hook crashed");
        }
      },
      worktreeMerge: {}
    }).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(SubAgentRunFailure);
    expect((failure as SubAgentRunFailure).message).toBe("hook crashed");
    // What the merge put into the parent is booked with the failure.
    expect((failure as SubAgentRunFailure).applied).toEqual(["made.txt"]);

    expect(worktreeRoot).not.toBe(root);
    expect(readFileSync(path.join(root, "made.txt"), "utf8")).toBe("by the agent\n");
    expect(existsSync(worktreeRoot)).toBe(false);
    expect(session.config.cwd).toBe(root);
  });
});

describe("driveSubAgentRun SubagentStop hook", () => {
  it("tells the report when the stop hook did not run", async () => {
    const root = repo();
    const session = {
      state: { id: "agent-78", name: "Glyph", type: "explore", goal: "g", status: "running" },
      config: { cwd: root },
      inbox: []
    } as unknown as SubAgentSession;
    const notRun = "Hook could not run (timed out after 5000ms): ./check-report.sh";

    const outcome = await driveSubAgentRun({
      session,
      run: async () => ({
        output: "done",
        finalMessage: "all fine",
        completedNaturally: true,
        filesWritten: []
      }),
      worker: { id: "agent-78", name: "Glyph" },
      abortSignal: new AbortController().signal,
      workspaceRoot: root,
      sessionKey: "chat-1",
      hookRunner: {
        run: async () => ({ blocked: false, systemMessage: notRun, notRun: [notRun] })
      },
      worktreeMerge: undefined
    });

    expect(outcome.result.finalMessage).toContain("all fine");
    expect(outcome.result.finalMessage).toContain("its check did not happen");
    expect(outcome.result.finalMessage).toContain(notRun);
  });
});
