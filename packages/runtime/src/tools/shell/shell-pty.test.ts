import { afterEach, describe, expect, it } from "vitest";
import { rmSync } from "node:fs";
import { getShellManager } from "./shell-task-registry.js";
import {
  isPtyAvailable,
  ptyStdinPayload,
  PTY_EXIT_DRAIN_MAX_MS,
  settleAfterDrain
} from "./shell-pty.js";
import { handleShellTool } from "../definitions/handlers/shell-tool-handlers.js";
import { makeTempDirSync } from "@mokun/core/test-support";

describe("shell PTY lane", () => {
  let workspaceRoot = "";

  afterEach(() => {
    if (workspaceRoot) {
      getShellManager(workspaceRoot).killAll();
      rmSync(workspaceRoot, { recursive: true, force: true });
      workspaceRoot = "";
    }
  });

  it("starts a PTY session when node-pty is available", async () => {
    if (!isPtyAvailable()) return;
    workspaceRoot = makeTempDirSync("mokun-pty-");
    const task = getShellManager(workspaceRoot).start("printf 'pty-hi\\n'", 15_000, {
      pty: true,
      cols: 80,
      rows: 24
    });
    expect(task.transport).toBe("pty");
    expect(task.pty).toBeDefined();

    let output = "";
    for (let i = 0; i < 40; i++) {
      await new Promise((r) => setTimeout(r, 50));
      const refreshed = getShellManager(workspaceRoot).get(task.id);
      output = refreshed?.output ?? "";
      if (refreshed && refreshed.status !== "running") break;
    }
    expect(output).toContain("pty-hi");

    const resize = getShellManager(workspaceRoot).resize(task.id, 100, 30);
    expect(resize.ok || typeof resize.reason === "string").toBe(true);
  }, 20_000);

  it("falls back to pipe when pty is requested but unavailable", () => {
    if (isPtyAvailable()) return;
    workspaceRoot = makeTempDirSync("mokun-pty-fallback-");
    const task = getShellManager(workspaceRoot).start("echo pipe", 10_000, { pty: true });
    expect(task.transport).toBe("pipe");
  });

  // G26: the agent can ask for a terminal. Programs that check isatty see one,
  // the model reads rendered text, and a prompt is answered through stdin.
  it("gives the agent a real terminal via shell_exec tty=true and answers a prompt", async () => {
    if (!isPtyAvailable()) return;
    workspaceRoot = makeTempDirSync("mokun-pty-agent-");
    const isatty = JSON.parse(
      JSON.stringify(
        await handleShellTool("shell_exec", workspaceRoot, {
          command: "if [ -t 1 ]; then printf '\\033[32mTTY\\033[0m\\n'; else echo NOTTY; fi",
          tty: true
        })
      )
    ) as string;
    expect(isatty).toContain("TTY");
    expect(isatty).not.toContain("NOTTY");
    expect(isatty).not.toContain("\u001b");

    const started = JSON.parse(
      (await handleShellTool("shell_start", workspaceRoot, {
        command: "printf 'Name? '; read name; echo \"hi $name\"",
        tty: true
      }))!
    ) as { task_id: string; pty: boolean };
    expect(started.pty).toBe(true);
    for (let i = 0; i < 40; i++) {
      const task = getShellManager(workspaceRoot).get(started.task_id);
      if (task?.output.includes("Name?")) break;
      await new Promise((r) => setTimeout(r, 50));
    }
    await handleShellTool("shell_task", workspaceRoot, {
      action: "stdin",
      task_id: started.task_id,
      input: "mokun"
    });
    const waited = JSON.parse(
      (await handleShellTool("shell_task", workspaceRoot, {
        action: "wait",
        task_id: started.task_id,
        timeout_ms: 10_000
      }))!
    ) as { status: string; output_tail: string };
    expect(waited.status).toBe("completed");
    expect(waited.output_tail).toContain("hi mokun");
  }, 30_000);
});

describe("PTY stdin and exit helpers", () => {
  it("ends input with Ctrl-D, flushing a pending partial line first", () => {
    expect(ptyStdinPayload("y", { appendNewline: true, closeStdin: false })).toBe("y\r");
    expect(ptyStdinPayload("y", { appendNewline: true, closeStdin: true })).toBe("y\r\u0004");
    expect(ptyStdinPayload("partial", { appendNewline: false, closeStdin: true })).toBe(
      "partial\u0004\u0004"
    );
    expect(ptyStdinPayload("", { appendNewline: false, closeStdin: true })).toBe("\u0004");
  });

  it("settles an exit only after trailing data went quiet (bounded)", () => {
    let now = 0;
    const queue: Array<() => void> = [];
    const clock = { now: () => now, defer: (fn: () => void) => void queue.push(fn) };
    let lastDataAt = 0;
    let settled = false;
    settleAfterDrain(
      () => lastDataAt,
      () => (settled = true),
      clock
    );
    now = 20;
    lastDataAt = 20; // late data after the exit event
    queue.shift()!();
    expect(settled).toBe(false);
    now = 60;
    queue.shift()!();
    expect(settled).toBe(true);

    // A stream that never goes quiet still settles at the cap.
    now = 0;
    settled = false;
    settleAfterDrain(
      () => now,
      () => (settled = true),
      clock
    );
    for (let i = 0; i < 100 && !settled; i++) {
      now += 25;
      queue.shift()!();
    }
    expect(settled).toBe(true);
    expect(now).toBeLessThanOrEqual(PTY_EXIT_DRAIN_MAX_MS + 25);
  });
});
