import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { matches } from "../../hooks/hook-call-io.js";
import type { SubAgentSession } from "../sub-agent/sub-agent-executor.js";
import type { SubAgentRunResult } from "../sub-agent/types.js";
import { whenStopHooksSettled } from "./phases/finalize-turn-stop-hook.js";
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

describe("driveSubAgentRun messages that arrive late", () => {
  const sessionIn = (root: string, type: string, inbox: string[]): SubAgentSession =>
    ({
      state: { id: "agent-79", name: "Glyph", type, goal: "g", status: "running" },
      config: { cwd: root },
      messages: [],
      inbox
    }) as unknown as SubAgentSession;
  const report = (finalMessage: string): SubAgentRunResult => ({
    output: finalMessage,
    finalMessage,
    completedNaturally: true,
    filesWritten: []
  });
  const base = (root: string, session: SubAgentSession) => ({
    session,
    worker: { id: "agent-79", name: "Glyph" },
    abortSignal: new AbortController().signal,
    workspaceRoot: root,
    sessionKey: "chat-1"
  });

  it("reads a message queued while the stop hook ran", async () => {
    const root = repo();
    const session = sessionIn(root, "explore", []);
    let runs = 0;

    const outcome = await driveSubAgentRun({
      ...base(root, session),
      run: async () => report(`answer ${++runs}`),
      hookRunner: {
        run: async () => {
          if (runs === 1) session.inbox.push("also check the footer");
          return { blocked: false, notRun: [] };
        }
      },
      worktreeMerge: undefined
    });

    expect(session.inbox).toEqual([]);
    expect(outcome.result.finalMessage).toBe("answer 2");
  });

  it("tells a stop hook which agent file ran, so its matcher can name it", async () => {
    const root = repo();
    const session = sessionIn(root, "explore", []);
    Object.assign(session.config, { definition: { name: "menu-checker", prompt: "Check." } });
    const inputs: Record<string, unknown>[] = [];
    await driveSubAgentRun({
      ...base(root, session),
      run: async () => report("done"),
      hookRunner: {
        run: async (_event: string, input: Record<string, unknown>) => {
          inputs.push(input);
          return { blocked: false, notRun: [] };
        }
      },
      worktreeMerge: undefined
    });
    expect(inputs[0]).toMatchObject({ agent_type: "menu-checker" });
    expect(matches("menu-checker", "SubagentStop", inputs[0]!)).toBe(true);
    expect(matches("Explore", "SubagentStop", inputs[0]!)).toBe(false);
  });

  it("says so when a message arrived during the worktree merge", async () => {
    const root = repo();
    const session = sessionIn(root, "general", []);

    const outcome = await driveSubAgentRun({
      ...base(root, session),
      run: async () => {
        writeFileSync(path.join(session.config.cwd!, "made.txt"), "by the agent\n");
        return report("done");
      },
      hookRunner: undefined,
      worktreeMerge: { recordBeforeWrite: () => session.inbox.push("one more thing") }
    });

    expect(outcome.result.finalMessage).toContain("not answered in this report");
    expect(session.inbox).toEqual(["one more thing"]);
  });

  it("stops waiting for the stop hook when the run is cancelled", async () => {
    const root = repo();
    const stop = new AbortController();

    const outcome = await driveSubAgentRun({
      ...base(root, sessionIn(root, "explore", [])),
      abortSignal: stop.signal,
      run: async () => report("done"),
      hookRunner: {
        run: () => {
          setImmediate(() => stop.abort());
          return new Promise<never>(() => undefined);
        }
      },
      worktreeMerge: undefined
    });

    expect(outcome.result.finalMessage).toBe("done");
  });
});

describe("driveSubAgentRun SubagentStop hook after Stop", () => {
  it("counts its hook for the parent run that started it, and for no other", async () => {
    const root = repo();
    const parent = new AbortController();
    const stop = new AbortController();
    let endHook = (): void => {};
    const hookRunner = {
      run: () =>
        new Promise<{ blocked: boolean; notRun: string[] }>((resolve) => {
          endHook = () => resolve({ blocked: false, notRun: [] });
          setImmediate(() => stop.abort());
        })
    };

    await driveSubAgentRun({
      session: {
        state: { id: "agent-80", name: "Glyph", type: "explore", goal: "g", status: "running" },
        config: { cwd: root },
        inbox: []
      } as unknown as SubAgentSession,
      run: async () => ({
        output: "done",
        finalMessage: "done",
        completedNaturally: true,
        filesWritten: []
      }),
      worker: { id: "agent-80", name: "Glyph" },
      abortSignal: stop.signal,
      runSignal: parent.signal,
      workspaceRoot: root,
      sessionKey: "chat-1",
      hookRunner,
      worktreeMerge: undefined
    });

    // Another run of the same chat does not wait for this hook.
    await whenStopHooksSettled(new AbortController().signal);
    let settled = false;
    const waiting = whenStopHooksSettled(parent.signal).then(() => {
      settled = true;
    });
    await new Promise((resolve) => setImmediate(resolve));
    expect(settled).toBe(false);

    endHook();
    await waiting;
    expect(settled).toBe(true);
  });
});
