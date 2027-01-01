import { afterEach, describe, expect, it, vi } from "vitest";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import {
  getShellManager,
  killAllShellTasks,
  peekShellManager
} from "../tools/shell/shell-task-registry.js";
import { handleShellTool } from "../tools/definitions/handlers/shell-tool-handlers.js";
import { isPtyAvailable } from "../tools/shell/shell-pty.js";
import { renderTerminalText } from "../tools/shell/terminal-text.js";
import {
  killInspectorShellTask,
  listInspectorShellTasks,
  readInspectorShellTask,
  resizeInspectorShellTask,
  shellTaskRoots,
  startInspectorShellTask,
  writeInspectorShellTask
} from "./inspector-shell-tasks.js";
import { appendBoundedShellOutput } from "../tools/shell/shell-output-window.js";
import { makeTempDirSync } from "@mokun/core/test-support";
import { handleWorkspaceInspectorAction } from "./processors/workspace-inspector-processor.js";
import type { IpcServerDeps } from "./ipc-server-deps.js";

async function screenOf(root: string, id: string, pattern: RegExp): Promise<string> {
  let offset = 0;
  let raw = "";
  for (let i = 0; i < 80; i += 1) {
    const read = await readInspectorShellTask(root, id, offset, { waitMs: 250 });
    raw += read.output ?? "";
    offset = read.nextOffset ?? offset;
    const text = renderTerminalText(raw);
    if (pattern.test(text)) return text;
  }
  throw new Error(`terminal never showed ${pattern}: ${JSON.stringify(renderTerminalText(raw))}`);
}

// The bracket keeps the pattern from matching the command line that carries it.
function jobAlive(pattern: string): boolean {
  return spawnSync("pgrep", ["-f", pattern]).status === 0;
}

async function jobAppears(pattern: string): Promise<void> {
  for (let i = 0; i < 100; i += 1) {
    if (jobAlive(pattern)) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`"${pattern}" never started`);
}

async function jobGone(pattern: string): Promise<void> {
  for (let i = 0; i < 60; i += 1) {
    if (!jobAlive(pattern)) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`"${pattern}" is still running`);
}

async function processGone(pid: number): Promise<void> {
  for (let i = 0; i < 60; i += 1) {
    try {
      process.kill(pid, 0);
    } catch {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`process ${pid} is still alive`);
}

describe("inspector-shell-tasks", () => {
  let workspaceRoot = "";

  afterEach(() => {
    if (workspaceRoot) {
      getShellManager(workspaceRoot).killAll();
      rmSync(workspaceRoot, { recursive: true, force: true });
      workspaceRoot = "";
    }
  });

  it("keeps one login shell alive: cd persists, no hard timeout, input is raw", async () => {
    if (!isPtyAvailable()) return;
    workspaceRoot = makeTempDirSync("mokun-inspector-shell-");
    mkdirSync(path.join(workspaceRoot, "sub-dir"));
    // Wide enough that a prompt with the temp path and the typed text never wrap.
    const started = startInspectorShellTask(workspaceRoot, { cols: 240, rows: 30 });
    expect(started).toMatchObject({ success: true, pty: true, cols: 240, rows: 30 });
    const task = getShellManager(workspaceRoot).get(started.taskId!)!;
    expect(task).toMatchObject({ interactive: true, origin: "inspector", hardTimeoutMs: 0 });

    expect(writeInspectorShellTask(workspaceRoot, task.id, "cd sub-dir\r").success).toBe(true);
    expect(writeInspectorShellTask(workspaceRoot, task.id, "pwd\r").success).toBe(true);
    await screenOf(workspaceRoot, task.id, /^\/.*sub-dir$/m);
    expect(getShellManager(workspaceRoot).get(task.id)?.status).toBe("running");

    // No newline is added: the typed text sits on the prompt line, unexecuted.
    expect(writeInspectorShellTask(workspaceRoot, task.id, "echo half-").success).toBe(true);
    await screenOf(workspaceRoot, task.id, /echo half-$/m);
    expect(renderTerminalText(task.output)).not.toMatch(/^half-$/m);
    writeInspectorShellTask(workspaceRoot, task.id, "typed\r");
    await screenOf(workspaceRoot, task.id, /^half-typed$/m);
  }, 30_000);

  it("answers a long poll the moment output arrives and times out when idle", async () => {
    if (!isPtyAvailable()) return;
    workspaceRoot = makeTempDirSync("mokun-inspector-shell-");
    const { taskId } = startInspectorShellTask(workspaceRoot);
    const id = taskId!;
    let offset = 0;
    // Let the login shell finish its startup output before measuring idleness.
    for (let i = 0; i < 40; i += 1) {
      const read = await readInspectorShellTask(workspaceRoot, id, offset, { waitMs: 1_500 });
      const grew = read.nextOffset! > offset;
      offset = read.nextOffset!;
      if (!grew) break;
    }
    const idleStart = Date.now();
    const idle = await readInspectorShellTask(workspaceRoot, id, offset, { waitMs: 300 });
    expect(Date.now() - idleStart).toBeGreaterThanOrEqual(250);
    expect(idle.output).toBe("");

    const waiting = readInspectorShellTask(workspaceRoot, id, offset, { waitMs: 10_000 });
    const typedAt = Date.now();
    writeInspectorShellTask(workspaceRoot, id, "echo ping-pong\r");
    const answered = await waiting;
    expect(Date.now() - typedAt).toBeLessThan(2_000);
    expect(answered.output?.length).toBeGreaterThan(0);
    await screenOf(workspaceRoot, id, /^ping-pong$/m);

    const controller = new AbortController();
    const abandoned = readInspectorShellTask(workspaceRoot, id, 10_000_000, {
      waitMs: 10_000,
      signal: controller.signal
    });
    controller.abort();
    expect((await abandoned).success).toBe(true);
  }, 30_000);

  it("closing a tab and shutting the runtime down both end the shell and its jobs", async () => {
    if (!isPtyAvailable()) return;
    workspaceRoot = makeTempDirSync("mokun-inspector-shell-");
    const closed = startInspectorShellTask(workspaceRoot);
    const closedTask = getShellManager(workspaceRoot).get(closed.taskId!)!;
    writeInspectorShellTask(workspaceRoot, closedTask.id, "sleep 4711\r");
    await screenOf(workspaceRoot, closedTask.id, /sleep 4711/);
    if (process.platform !== "win32") await jobAppears("[s]leep 4711");
    expect(killInspectorShellTask(workspaceRoot, closedTask.id).success).toBe(true);
    expect(getShellManager(workspaceRoot).get(closedTask.id)?.status).toBe("killed");
    await processGone(closedTask.pid);
    // The foreground job of the shell goes with it.
    if (process.platform !== "win32") await jobGone("[s]leep 4711");

    const open = startInspectorShellTask(workspaceRoot);
    const openTask = getShellManager(workspaceRoot).get(open.taskId!)!;
    expect(killAllShellTasks()).toBeGreaterThanOrEqual(1);
    expect(openTask.status).toBe("killed");
    await processGone(openTask.pid);
  }, 30_000);

  it("tracks a full-screen program live and opens a tab past the model's task limit", async () => {
    if (!isPtyAvailable()) return;
    workspaceRoot = makeTempDirSync("mokun-inspector-shell-");
    const manager = getShellManager(workspaceRoot);
    const limit = vi.spyOn(manager, "runningLimitReached").mockReturnValue(true);
    const id = startInspectorShellTask(workspaceRoot).taskId!;
    limit.mockRestore();
    // The login shell reads its startup files before it takes the first line.
    const started = { timeout: 10_000 };

    writeInspectorShellTask(workspaceRoot, id, "printf '\\033[?1049h'; printf 'entered\\n'\r");
    await vi.waitFor(() => expect(manager.get(id)?.fullScreenOpen).toBe(true), started);
    writeInspectorShellTask(workspaceRoot, id, "printf '\\033[?1049l'; printf 'left\\n'\r");
    await vi.waitFor(() => expect(manager.get(id)?.fullScreenOpen).toBe(false), started);
  });

  it("reports a clear error instead of a pipe shell when no PTY exists", () => {
    if (isPtyAvailable()) return;
    workspaceRoot = makeTempDirSync("mokun-inspector-shell-");
    const started = startInspectorShellTask(workspaceRoot);
    expect(started.success).toBe(false);
    expect(started.error).toMatch(/pseudo-terminal/);
  });

  it("lists every task of the workspace, interactive shells flagged, filterable by origin", () => {
    if (!isPtyAvailable()) return;
    workspaceRoot = makeTempDirSync("mokun-inspector-shell-");
    const model = getShellManager(workspaceRoot).start("sleep 30", 60_000, {
      origin: "start",
      pty: false
    });
    const terminal = startInspectorShellTask(workspaceRoot);

    const all = listInspectorShellTasks([workspaceRoot]);
    expect(all.tasks?.map((task) => task.taskId).sort()).toEqual(
      [model.id, terminal.taskId!].sort()
    );
    expect(all.tasks?.find((task) => task.taskId === model.id)).toMatchObject({
      origin: "start",
      status: "running",
      command: "sleep 30",
      interactive: false
    });
    expect(all.tasks?.find((task) => task.taskId === terminal.taskId)).toMatchObject({
      origin: "inspector",
      interactive: true
    });
    const onlyInspector = listInspectorShellTasks([workspaceRoot], { origin: "inspector" });
    expect(onlyInspector.tasks?.map((task) => task.taskId)).toEqual([terminal.taskId!]);
  });

  it("says which chat started a command", () => {
    workspaceRoot = makeTempDirSync("mokun-inspector-shell-");
    const owner = { orchestrator: {}, submit: {}, sessionId: "chat-1" };
    getShellManager(workspaceRoot).start("sleep 30", 60_000, {
      origin: "start",
      pty: false,
      owner
    });
    expect(listInspectorShellTasks([workspaceRoot]).tasks?.[0]?.sessionId).toBe("chat-1");
  });

  it("lists what another chat runs in a worktree of the same repository, also after its removal", async () => {
    workspaceRoot = makeTempDirSync("mokun-inspector-shell-");
    const elsewhere = makeTempDirSync("mokun-inspector-elsewhere-");
    const worktree = path.join(makeTempDirSync("mokun-inspector-worktree-"), "wt");
    const git = (...args: string[]) => execFileSync("git", args, { cwd: workspaceRoot });
    git("init", "-q");
    const author = ["-c", "user.name=Nia", "-c", "user.email=nia@example.com"];
    git(...author, "commit", "-q", "--allow-empty", "-m", "start");
    git("worktree", "add", "-q", worktree);
    const start = (root: string) =>
      getShellManager(root).start("sleep 30", 60_000, { origin: "start", pty: false }).id;
    const beside = start(worktree);
    const other = start(elsewhere);
    const ids = () =>
      listInspectorShellTasks(shellTaskRoots({ workspaceRoot })).tasks?.map((task) => task.taskId);
    try {
      expect(ids()).toEqual([beside]);
      const listed = await handleShellTool("shell_list", workspaceRoot, {});
      expect(JSON.parse(listed!)).toMatchObject({
        tasks: [],
        running_in_other_worktrees: [{ command: "sleep 30", cwd: worktree }]
      });
      git("worktree", "remove", "--force", worktree);
      expect(ids()).toEqual([beside]);
      expect(killInspectorShellTask(shellTaskRoots({ workspaceRoot }), beside).success).toBe(true);
    } finally {
      getShellManager(worktree).kill(beside);
      getShellManager(elsewhere).kill(other);
    }
  });

  it("leaves out a command the model waits for", () => {
    workspaceRoot = makeTempDirSync("mokun-inspector-shell-");
    const manager = getShellManager(workspaceRoot);
    const { id } = manager.start("sleep 30", 60_000, { origin: "exec", pty: false });
    expect(listInspectorShellTasks([workspaceRoot]).tasks).toEqual([]);
    manager.markBackgrounded(id);
    expect(listInspectorShellTasks([workspaceRoot]).tasks?.map((task) => task.taskId)).toEqual([
      id
    ]);
  });

  it("lists and finds tasks across every root a session runs shells in", () => {
    workspaceRoot = makeTempDirSync("mokun-inspector-shell-");
    const sessionRoot = makeTempDirSync("mokun-inspector-session-");
    try {
      const model = getShellManager(sessionRoot).start("sleep 30", 60_000, {
        origin: "start",
        pty: false
      });
      const roots = [workspaceRoot, sessionRoot];
      expect(listInspectorShellTasks(roots).tasks?.map((task) => task.taskId)).toEqual([model.id]);
      expect(listInspectorShellTasks([workspaceRoot]).tasks).toEqual([]);
      expect(killInspectorShellTask(roots, model.id).success).toBe(true);
      expect(
        listInspectorShellTasks(roots).tasks?.find((task) => task.taskId === model.id)
      ).toMatchObject({ status: "killed", stoppedByUser: true });
      expect(getShellManager(sessionRoot).get(model.id)?.status).toBe("killed");
      expect(killInspectorShellTask(roots, "shell_unknown").success).toBe(false);
    } finally {
      getShellManager(sessionRoot).killAll();
    }
  });

  it("streams by absolute offset across a rolled output window", async () => {
    workspaceRoot = makeTempDirSync("mokun-inspector-shell-");
    const task = getShellManager(workspaceRoot).start("sleep 30", 60_000, {
      origin: "inspector",
      pty: false
    });
    appendBoundedShellOutput(task, "x".repeat(300_000));
    appendBoundedShellOutput(task, "END");
    const first = await readInspectorShellTask(workspaceRoot, task.id, 0);
    expect(first.output).toContain("characters omitted");
    expect(first.output?.endsWith("END")).toBe(true);
    expect(first.nextOffset).toBe(300_003);
    // The client continues from nextOffset — never offset + output length.
    expect((await readInspectorShellTask(workspaceRoot, task.id, first.nextOffset)).output).toBe(
      ""
    );
    appendBoundedShellOutput(task, "MORE");
    const next = await readInspectorShellTask(workspaceRoot, task.id, first.nextOffset);
    expect(next.output).toBe("MORE");
    expect(next.nextOffset).toBe(300_007);
  });

  it("never creates a manager for a root that has none", async () => {
    workspaceRoot = makeTempDirSync("mokun-inspector-shell-");
    const empty = makeTempDirSync("mokun-inspector-empty-");
    try {
      expect(listInspectorShellTasks([empty]).tasks).toEqual([]);
      expect(killInspectorShellTask([empty], "shell_x").success).toBe(false);
      expect((await readInspectorShellTask([empty], "shell_x")).success).toBe(false);
      expect(writeInspectorShellTask([empty], "shell_x", "y").success).toBe(false);
      expect(resizeInspectorShellTask([empty], "shell_x", 80, 24).success).toBe(false);
      expect(peekShellManager(empty)).toBeUndefined();
    } finally {
      rmSync(empty, { recursive: true, force: true });
    }
  });

  describe("panel scope", () => {
    const roots: string[] = [];
    afterEach(() => {
      for (const root of roots.splice(0)) {
        peekShellManager(root)?.killAll();
        rmSync(root, { recursive: true, force: true });
      }
    });

    function scopedDeps(terminal: string, focused: string[]): IpcServerDeps {
      return { workspaceRoot: terminal, shellTaskRoots: () => focused } as unknown as IpcServerDeps;
    }

    it("lists, reads, writes, resizes and kills only the focused chat's roots", async () => {
      const terminal = makeTempDirSync("mokun-panel-terminal-");
      const mine = makeTempDirSync("mokun-panel-mine-");
      const other = makeTempDirSync("mokun-panel-other-");
      roots.push(terminal, mine, other);
      const own = getShellManager(mine).start("sleep 30", 60_000, { origin: "start", pty: false });
      const foreign = getShellManager(other).start("sleep 30", 60_000, {
        origin: "start",
        pty: false
      });
      const deps = scopedDeps(terminal, [mine]);
      const run = (method: string, params: object) =>
        handleWorkspaceInspectorAction({ deps }, method, params).then(
          (outcome) => (outcome as { result: any }).result
        );

      const listed = await run("listInspectorShellTasks", {});
      expect(listed.tasks.map((task: { taskId: string }) => task.taskId)).toEqual([own.id]);

      for (const [method, params] of [
        ["readInspectorShellTask", { taskId: foreign.id }],
        ["writeInspectorShellTask", { taskId: foreign.id, input: "x" }],
        ["resizeInspectorShellTask", { taskId: foreign.id, cols: 80, rows: 24 }],
        ["killInspectorShellTask", { taskId: foreign.id }]
      ] as const) {
        expect((await run(method, params)).success).toBe(false);
      }
      expect(getShellManager(other).get(foreign.id)?.status).toBe("running");

      expect((await run("readInspectorShellTask", { taskId: own.id })).success).toBe(true);
      expect((await run("killInspectorShellTask", { taskId: own.id })).success).toBe(true);
      expect(getShellManager(mine).get(own.id)?.status).toBe("killed");
    });
  });
});
