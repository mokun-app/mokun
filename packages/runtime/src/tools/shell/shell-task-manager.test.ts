import { existsSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  getShellManager,
  killAllShellTasksForWorkspace,
  killShellTasksInside,
  killShellTasksOfSession,
  killInFlightShellTasksOwnedBy,
  listRunningShellTasks
} from "./shell-task-registry.js";
import { subAgentShellTaskOwner, type ShellTaskOwner } from "./shell-task-owner.js";
import { makeTempDirSync } from "@mokun/core/test-support";
import {
  getShellSandboxRuntimeConfig,
  setShellSandboxRuntimeConfig
} from "../../sandbox/sandbox-runtime-config.js";

const roots: string[] = [];

function freshRoot(): string {
  const root = makeTempDirSync("mokun-shell-manager-");
  roots.push(root);
  return root;
}

async function waitUntil(predicate: () => boolean, timeoutMs = 10_000): Promise<void> {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) throw new Error("timed out waiting for shell tasks");
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

// bwrap installs its death-signal on the sandboxed child a few ms after spawn;
// a group SIGTERM landing before that kills only the outer bwrap and leaves the
// sandbox (and its `sleep`) running with PID 1 as parent.
const SANDBOX_STARTUP_MS = 250;

afterEach(async () => {
  delete process.env.MOKUN_FORCE_FILE_BACKED_SHELL;
  if (roots.length > 0) await new Promise((resolve) => setTimeout(resolve, SANDBOX_STARTUP_MS));
  for (const root of roots.splice(0)) killAllShellTasksForWorkspace(root);
});

describe("ShellTaskManager running-task listing", () => {
  it("never hides an older running server behind a burst of finished quick commands", async () => {
    const root = freshRoot();
    const manager = getShellManager(root);
    const server = manager.start("sleep 30", 60_000);
    const quick = Array.from({ length: 6 }, () => manager.start("true", 60_000));
    await waitUntil(() => quick.every((task) => manager.get(task.id)?.status !== "running"));

    const running = listRunningShellTasks(root);
    expect(running.map((task) => task.id)).toEqual([server.id]);
  });

  it("separates auto-backgrounded exec work from deliberately started tasks", () => {
    const root = freshRoot();
    const manager = getShellManager(root);
    const started = manager.start("sleep 30", 60_000);
    const execed = manager.start("sleep 30", 60_000, { origin: "exec" });

    expect(started.origin).toBe("start");
    expect(listRunningShellTasks(root, { origin: "exec" }).map((task) => task.id)).toEqual([
      execed.id
    ]);
    expect(
      listRunningShellTasks(root)
        .map((task) => task.id)
        .sort()
    ).toEqual([started.id, execed.id].sort());
  });
});

describe("ShellTaskManager owner scoping", () => {
  it("lists only this orchestrator's / this submit's unobserved exec work", async () => {
    const root = freshRoot();
    const manager = getShellManager(root);
    const orchestrator = {};
    const submit1 = { orchestrator, submit: {} };
    const submit2 = { orchestrator, submit: {} };
    // Submit 1's dev server (auto-backgrounded exec) keeps running.
    const devServer = manager.start("sleep 30", 60_000, { origin: "exec", owner: submit1 });
    manager.markBackgrounded(devServer.id);
    // Another chat on the same project, a sub-agent (no owner), the user's terminal.
    const otherChat = manager.start("sleep 30", 60_000, {
      origin: "exec",
      owner: { orchestrator: {}, submit: {} }
    });
    manager.markBackgrounded(otherChat.id);
    const subAgent = manager.start("sleep 30", 60_000, { origin: "exec" });
    manager.markBackgrounded(subAgent.id);
    manager.start("sleep 30", 60_000, { origin: "inspector" });
    // Submit 2's own backgrounded exec.
    const mine = manager.start("sleep 30", 60_000, { origin: "exec", owner: submit2 });
    manager.markBackgrounded(mine.id);

    const pending = () =>
      listRunningShellTasks(root, {
        origin: "exec",
        orchestrator,
        submit: submit2.submit,
        unobservedBackgroundOnly: true
      }).map((task) => task.id);
    expect(pending()).toEqual([mine.id]);
    // Once the model looked at it (wait/read), it no longer holds an answer.
    manager.markObservedByModel(mine.id);
    expect(pending()).toEqual([]);
    // The wait escalation sees every task of this orchestrator, nothing else.
    expect(
      listRunningShellTasks(root, { orchestrator })
        .map((t) => t.id)
        .sort()
    ).toEqual([devServer.id, mine.id].sort());
  });
});

describe("ShellTaskManager.kill", () => {
  it("keeps the real exit code of a file-backed task that already exited", () => {
    process.env.MOKUN_FORCE_FILE_BACKED_SHELL = "1";
    const root = freshRoot();
    const manager = getShellManager(root);
    const task = manager.start("sleep 3", 60_000);
    expect(task.transport).toBe("file");
    // The runner has written its exit code but no refresh has observed it yet
    // (the in-memory record still says "running") — the exact kill race.
    writeFileSync(task.exitCodePath!, "3", "utf8");
    expect(task.status).toBe("running");

    const result = manager.kill(task.id);
    expect(result.ok).toBe(false);
    expect(task.status).not.toBe("killed");
    expect(task.exitCode).toBe(3);
  });

  it("names only the shell_task frontdoor in its interactive-prompt hint", async () => {
    const { shellPromptHint } = await import("../definitions/handlers/shell/shell-task-view.js");
    const hint = shellPromptHint({
      status: "running",
      transport: "pipe",
      output: "Overwrite existing file? (y/n) "
    } as Parameters<typeof shellPromptHint>[0]);
    expect(hint.input_hint).toContain("shell_task");
    expect(hint.input_hint).not.toMatch(/\bshell_(?:stdin|kill|wait|read|list)\b/);
  });
});

describe.skipIf(process.platform === "win32")("ShellTaskManager.kill process tree", () => {
  it("stops the processes a task forked, not only the shell it started", async () => {
    const root = freshRoot();
    const manager = getShellManager(root);
    const beat = path.join(root, "heartbeat");
    // `$!` is a pid of the sandbox's own namespace, so the forked child is
    // observed by what it keeps writing, not by a host pid.
    const task = manager.start(
      "(while :; do echo x >> heartbeat; sleep 0.05; done) & sleep 300",
      0
    );
    const size = (): number => (existsSync(beat) ? statSync(beat).size : 0);
    await waitUntil(() => size() > 0);
    const started = size();
    await waitUntil(() => size() > started);

    expect(manager.kill(task.id).ok).toBe(true);
    const deadline = Date.now() + 5_000;
    for (;;) {
      const before = size();
      await new Promise((resolve) => setTimeout(resolve, 300));
      if (size() === before) break;
      expect(Date.now()).toBeLessThan(deadline);
    }
  });
});

describe("ShellTaskManager hard timeout", () => {
  it("never kills a task on a timer when no timeout was requested", async () => {
    const root = freshRoot();
    const manager = getShellManager(root);
    vi.useFakeTimers();
    try {
      const task = manager.start("sleep 60", 0);
      expect(task.hardTimeoutMs).toBe(0);
      vi.advanceTimersByTime(20 * 60_000);
      expect(manager.get(task.id)?.status).toBe("running");
    } finally {
      vi.useRealTimers();
    }
  });

  it("says so when a backgrounded process, not the shell, held the output open", async () => {
    const root = freshRoot();
    const manager = getShellManager(root);
    // bwrap's pid namespace ends every process when the shell exits, so only an unsandboxed shell can leave one holding the pipe.
    const { mode } = getShellSandboxRuntimeConfig();
    setShellSandboxRuntimeConfig({ mode: "off" });
    let task;
    try {
      task = manager.start("sleep 30 &", 5_000);
    } finally {
      setShellSandboxRuntimeConfig({ mode });
    }
    const deadline = Date.now() + 15_000;
    while (manager.get(task.id)?.status === "running" && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    expect(manager.get(task.id)?.status).toBe("killed");
    expect(task.output).toContain("the shell itself had exited");
    expect(task.output).toContain("shell_start");
  }, 20_000);

  it("kills a task that outlives an explicit hard timeout", async () => {
    const root = freshRoot();
    const manager = getShellManager(root);
    vi.useFakeTimers();
    try {
      const task = manager.start("sleep 60", 5_000);
      expect(task.hardTimeoutMs).toBe(5_000);
      vi.advanceTimersByTime(5_000);
      expect(manager.get(task.id)?.status).toBe("killed");
      expect(task.output).toContain("(timed out after 5s)");
    } finally {
      vi.useRealTimers();
    }
  });

  it("arms no timer by default when the model omits timeout_ms", async () => {
    const root = freshRoot();
    const manager = getShellManager(root);
    const { handleShellTool } = await import("../definitions/handlers/shell-tool-handlers.js");
    const raw = await handleShellTool("shell_start", root, { command: "true" });
    const { task_id } = JSON.parse(raw!) as { task_id: string };
    expect(manager.get(task_id)?.hardTimeoutMs).toBe(0);
  });
});

describe("killInFlightShellTasksOwnedBy (run cancel)", () => {
  it("kills the orchestrator's and its sub-agents' foreground commands but never the inspector terminal or other chats", () => {
    const root = freshRoot();
    const manager = getShellManager(root);
    const orchestrator = {};
    const otherChat = {};
    const parentOwner: ShellTaskOwner = { orchestrator, submit: {} };
    const exec = { origin: "exec" as const };
    const mine = manager.start("sleep 30", 60_000, { ...exec, owner: parentOwner });
    const earlierSubmit = manager.start("sleep 30", 60_000, {
      ...exec,
      owner: { orchestrator, submit: {} }
    });
    const subAgent = manager.start("sleep 30", 60_000, {
      ...exec,
      owner: subAgentShellTaskOwner(parentOwner)!
    });
    const inspector = manager.start("sleep 30", 60_000, { origin: "inspector" });
    const foreign = manager.start("sleep 30", 60_000, {
      ...exec,
      owner: { orchestrator: otherChat, submit: {} }
    });
    const ownerless = manager.start("sleep 30", 60_000, exec);

    expect(killInFlightShellTasksOwnedBy(root, orchestrator)).toBe(3);
    for (const task of [mine, earlierSubmit, subAgent]) {
      expect(manager.get(task.id)?.status).toBe("killed");
    }
    for (const task of [inspector, foreign, ownerless]) {
      expect(manager.get(task.id)?.status).toBe("running");
    }
  });

  it("leaves the background handles of the orchestrator and its sub-agents running", () => {
    const root = freshRoot();
    const manager = getShellManager(root);
    const orchestrator = {};
    const parentOwner: ShellTaskOwner = { orchestrator, submit: {} };
    const started = manager.start("sleep 30", 60_000, { owner: parentOwner });
    const outlivedWait = manager.start("sleep 30", 60_000, {
      origin: "exec",
      owner: { orchestrator, submit: {} }
    });
    manager.markBackgrounded(outlivedWait.id);
    const subAgentServer = manager.start("sleep 30", 60_000, {
      owner: subAgentShellTaskOwner(parentOwner)!
    });

    expect(killInFlightShellTasksOwnedBy(root, orchestrator)).toBe(0);
    for (const task of [started, outlivedWait, subAgentServer]) {
      expect(manager.get(task.id)?.status).toBe("running");
    }
  });

  it("gives sub-agents a fresh identity so parent gates never list their tasks", () => {
    const root = freshRoot();
    const manager = getShellManager(root);
    const orchestrator = {};
    const parentOwner: ShellTaskOwner = { orchestrator, submit: {} };
    const nested = subAgentShellTaskOwner(subAgentShellTaskOwner(parentOwner)!)!;
    expect(nested.spawnedBy).toBe(orchestrator);
    expect(subAgentShellTaskOwner(undefined)).toBeNull();
    manager.start("sleep 30", 60_000, { owner: nested });
    expect(listRunningShellTasks(root, { orchestrator })).toEqual([]);
  });
});

describe("killShellTasksOfSession (conversation end)", () => {
  it("kills the conversation's tasks across orchestrators and workspaces, never the inspector or other chats", () => {
    const rootA = freshRoot();
    const rootB = freshRoot();
    const first: ShellTaskOwner = { orchestrator: {}, submit: {}, sessionId: "chat-1" };
    // A later orchestrator of the same conversation (mode change, restart).
    const second: ShellTaskOwner = { orchestrator: {}, submit: {}, sessionId: "chat-1" };
    const a = getShellManager(rootA);
    const b = getShellManager(rootB);
    const oldServer = a.start("sleep 30", 60_000, { owner: first });
    const newServer = b.start("sleep 30", 60_000, { owner: second });
    const subAgent = a.start("sleep 30", 60_000, { owner: subAgentShellTaskOwner(first)! });
    const inspector = a.start("sleep 30", 60_000, { origin: "inspector" });
    const otherChat = a.start("sleep 30", 60_000, {
      owner: { orchestrator: {}, submit: {}, sessionId: "chat-2" }
    });

    expect(killShellTasksOfSession("chat-1")).toBe(3);
    expect(
      [a.get(oldServer.id), b.get(newServer.id), a.get(subAgent.id)].map((t) => t?.status)
    ).toEqual(["killed", "killed", "killed"]);
    expect(a.get(inspector.id)?.status).toBe("running");
    expect(a.get(otherChat.id)?.status).toBe("running");
    expect(killShellTasksOfSession("chat-1")).toBe(0);
  });
});

describe("killShellTasksInside (removed checkout)", () => {
  it("kills the model's tasks started inside the folder, never the inspector terminal or tasks outside", () => {
    const root = freshRoot();
    const inside = path.join(root, "wt");
    mkdirSync(inside);
    const manager = getShellManager(root);
    const owner: ShellTaskOwner = { orchestrator: {}, submit: {} };
    const server = manager.start("sleep 30", 60_000, { cwd: inside, owner });
    const inspector = manager.start("sleep 30", 60_000, { cwd: inside, origin: "inspector" });
    const outside = manager.start("sleep 30", 60_000, { owner });

    expect(killShellTasksInside(inside)).toBe(1);
    expect(manager.get(server.id)?.status).toBe("killed");
    expect(manager.get(inspector.id)?.status).toBe("running");
    expect(manager.get(outside.id)?.status).toBe("running");
  });
});

describe("ShellTaskManager kill settles waiters", () => {
  it("fires whenSettled waiters and the settle sink when a cancel kills the task", () => {
    const root = freshRoot();
    const manager = getShellManager(root);
    const orchestrator = {};
    const task = manager.start("sleep 30", 60_000, {
      origin: "exec",
      owner: { orchestrator, submit: {} }
    });
    const waiter = vi.fn();
    const sink = vi.fn();
    manager.whenSettled(task.id, waiter);
    manager.setOnSettled(sink);
    try {
      expect(killInFlightShellTasksOwnedBy(root, orchestrator)).toBe(1);
      expect(waiter).toHaveBeenCalledTimes(1);
      expect(waiter.mock.calls[0]![0]).toMatchObject({ id: task.id, status: "killed" });
      expect(sink).toHaveBeenCalledTimes(1);
      manager.kill(task.id);
      expect(waiter).toHaveBeenCalledTimes(1);
    } finally {
      manager.setOnSettled(null);
    }
  });
});

describe("ShellTaskManager duration samples", () => {
  it("records a settled foreground run and nothing for a running one", async () => {
    const { sharedLatencyModel } = await import("../../utils/learned-deadline.js");
    const { shellDurationKey } = await import("./shell-startup-wait.js");
    const root = freshRoot();
    const manager = getShellManager(root);
    const bounds = { floorMs: 1, ceilingMs: 9, priorMs: 5 };
    const samples = (command: string): number =>
      sharedLatencyModel().resolve(shellDurationKey(command, root), bounds).samples;
    const done = manager.start("echo sampled", 0, { origin: "exec" });
    const live = manager.start("sleep 30", 0, { origin: "exec" });
    for (let i = 0; i < 100 && manager.get(done.id)?.status === "running"; i++) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    expect(samples("echo sampled")).toBeGreaterThan(0);
    expect(samples("sleep 30")).toBe(0);
    manager.kill(live.id);
  });
});

describe("ShellTaskManager application launch under Seatbelt", () => {
  // `Fake.app/Contents/MacOS/fake` stands for any application binary: it would mark that it ran.
  function fakeApp(root: string): string {
    const exe = path.join(root, "Fake.app", "Contents", "MacOS", "fake");
    mkdirSync(path.dirname(exe), { recursive: true });
    writeFileSync(exe, '#!/bin/sh\ntouch "$(dirname "$0")/ran"\n', { mode: 0o755 });
    return exe;
  }

  for (const transport of ["pipe", "file"] as const) {
    it(`settles as an ordinary failed command over the ${transport} transport, without running it`, async () => {
      if (process.platform !== "darwin" || !existsSync("/usr/bin/sandbox-exec")) return;
      const previous = getShellSandboxRuntimeConfig();
      setShellSandboxRuntimeConfig({ mode: "prefer", fullNetwork: false });
      if (transport === "file") process.env.MOKUN_FORCE_FILE_BACKED_SHELL = "1";
      try {
        const root = freshRoot();
        const exe = fakeApp(root);
        const task = getShellManager(root).start(`"${exe}" --headless`, 60_000);
        await waitUntil(() => task.status !== "running");
        expect(task.status).toBe("failed");
        expect(task.exitCode).toBe(126);
        expect(task.output).toContain("Not run: the macOS shell sandbox");
        expect(task.containment?.helper).toBe("sandbox-exec");
        expect(existsSync(path.join(path.dirname(exe), "ran"))).toBe(false);
      } finally {
        delete process.env.MOKUN_FORCE_FILE_BACKED_SHELL;
        setShellSandboxRuntimeConfig(previous);
      }
    });
  }
});

describe("ShellTaskManager stdout fact", () => {
  it("records printed stdout apart from stderr on the pipe transport", async () => {
    const root = freshRoot();
    const manager = getShellManager(root);
    const quiet = manager.start("echo oops >&2; exit 1", 60_000);
    const loud = manager.start("echo ./a.ts; echo oops >&2; exit 1", 60_000);
    await waitUntil(() => quiet.status !== "running" && loud.status !== "running");
    expect(quiet.printedStdout).toBeUndefined();
    expect(loud.printedStdout).toBe(true);
  });
});
