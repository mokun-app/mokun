import { afterEach, describe, expect, it, vi } from "vitest";
import {
  deliverQueuedShellSettleNotices,
  endShellSessionWork,
  ensureShellSettleNotices,
  formatShellTaskSettledNotice
} from "./shell-task-settle-notify.js";
import { type ShellTask } from "../../../shell/shell-task-manager.js";
import {
  getShellManager,
  killAllShellTasksForWorkspace
} from "../../../shell/shell-task-registry.js";
import type { ShellTaskOwner } from "../../../shell/shell-task-owner.js";
import { handleShellTool } from "../shell-tool-handlers.js";
import { runWithShellTaskOwner, subAgentShellTaskOwner } from "../../../shell/shell-task-owner.js";
import { makeTempDirSync } from "@mokun/core/test-support";

const roots: string[] = [];

function freshRoot(): string {
  const root = makeTempDirSync("mokun-shell-settle-");
  roots.push(root);
  return root;
}

function sink() {
  return { addHistoryNotice: vi.fn() };
}

let sessionSeq = 0;

function owner(sessionId = `chat-${++sessionSeq}`, orchestrator: object = {}): ShellTaskOwner {
  return { orchestrator, submit: {}, sessionId };
}

async function settled(root: string, taskId: string): Promise<void> {
  for (let i = 0; i < 100; i++) {
    const task = getShellManager(root).get(taskId);
    if (task && task.status !== "running") return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

afterEach(() => {
  for (const root of roots.splice(0)) killAllShellTasksForWorkspace(root);
});

describe("shell-task-settle-notify", () => {
  it("formats a brief settle notice naming only the shell_task frontdoor", () => {
    const task = {
      id: "shell_abc",
      command: "npm test -- --runInBand",
      status: "completed",
      exitCode: 0,
      output: "ok"
    } as ShellTask;
    const text = formatShellTaskSettledNotice(task);
    expect(text).toContain("[BACKGROUND SHELL COMPLETED]");
    expect(text).toContain("shell_abc");
    expect(text).toContain("Do not sleep/poll");
    expect(text).toContain("shell_task");
    expect(text).not.toMatch(/\bshell_(?:read|wait|kill|list|stdin)\b/);
  });

  it("carries the OS-sandbox escalate hint when the task died to a denial", () => {
    const task = {
      id: "shell_denied",
      command: "git push",
      status: "failed",
      exitCode: 1,
      containment: { helper: "sandbox-exec", offline: false },
      output: 'load key "/Users/me/.ssh/id_rsa": operation not permitted\n'
    } as ShellTask;
    const text = formatShellTaskSettledNotice(task);
    expect(text).toContain("[BACKGROUND SHELL FAILED]");
    expect(text).toMatch(/escalate=true/);
    expect(text).toMatch(/do not treat the shell tool as unavailable/);
  });

  it("queues a background settle for its conversation only and delivers it once, history-only", () => {
    const root = freshRoot();
    const mine = owner();
    ensureShellSettleNotices(root);
    const other = owner();
    const task = getShellManager(root).start("sleep 30", 60_000, { owner: mine });
    getShellManager(root).kill(task.id);

    // Another conversation on the same workspace never receives it.
    const otherSink = sink();
    expect(deliverQueuedShellSettleNotices(other.sessionId!, otherSink)).toBe(0);
    expect(otherSink.addHistoryNotice).not.toHaveBeenCalled();

    const live = sink();
    expect(deliverQueuedShellSettleNotices(mine.sessionId!, live)).toBe(1);
    expect(live.addHistoryNotice).toHaveBeenCalledTimes(1);
    expect(live.addHistoryNotice).toHaveBeenCalledWith(expect.stringContaining(task.id));
    expect(deliverQueuedShellSettleNotices(mine.sessionId!, sink())).toBe(0);
  });

  it("carries a settle that fired between submits into the next one", () => {
    const root = freshRoot();
    const mine = owner();
    ensureShellSettleNotices(root);
    // The submit that started the task has ended; the task settles later,
    // while no submit of this conversation is live.
    const task = getShellManager(root).start("sleep 30", 60_000, { owner: mine });
    getShellManager(root).kill(task.id);

    ensureShellSettleNotices(root);
    const live = sink();
    expect(deliverQueuedShellSettleNotices(mine.sessionId!, live)).toBe(1);
    expect(live.addHistoryNotice).toHaveBeenCalledWith(expect.stringContaining(task.id));
  });

  it("hands a settle to the conversation's next orchestrator, not the one that started the task", () => {
    const root = freshRoot();
    const first = owner("chat-replaced");
    ensureShellSettleNotices(root);
    const task = getShellManager(root).start("sleep 30", 60_000, { owner: first });
    // A mode change or an error replaced the orchestrator before the settle.
    getShellManager(root).kill(task.id);

    const live = sink();
    expect(deliverQueuedShellSettleNotices("chat-replaced", live)).toBe(1);
    expect(live.addHistoryNotice).toHaveBeenCalledWith(expect.stringContaining(task.id));
  });

  it("never routes a sub-agent's settle to the conversation that spawned it", () => {
    const root = freshRoot();
    const parent = owner();
    ensureShellSettleNotices(root);
    const task = getShellManager(root).start("sleep 30", 60_000, {
      owner: subAgentShellTaskOwner(parent)!
    });
    getShellManager(root).kill(task.id);
    expect(deliverQueuedShellSettleNotices(parent.sessionId!, sink())).toBe(0);
  });

  it("ends a conversation's work: its tasks die and nothing queued for it is delivered", () => {
    const root = freshRoot();
    const mine = owner();
    ensureShellSettleNotices(root);
    const settledEarlier = getShellManager(root).start("sleep 30", 60_000, { owner: mine });
    getShellManager(root).kill(settledEarlier.id);
    const running = getShellManager(root).start("sleep 30", 60_000, { owner: mine });

    expect(endShellSessionWork(mine.sessionId!)).toBe(1);
    expect(getShellManager(root).get(running.id)?.status).toBe("killed");
    expect(deliverQueuedShellSettleNotices(mine.sessionId!, sink())).toBe(0);
  });

  it("never announces a foreground shell_exec, a collected task, or the inspector terminal", async () => {
    const root = freshRoot();
    const mine = owner();
    ensureShellSettleNotices(root);

    // Foreground completion: an ordinary tool result, no notice.
    const fg = await runWithShellTaskOwner(mine, () =>
      handleShellTool("shell_exec", root, { command: "echo hi" })
    );
    expect(fg).toContain("hi");

    // Backgrounded, then collected with shell_task wait: already observed.
    const bgRaw = await runWithShellTaskOwner(mine, () =>
      handleShellTool("shell_exec", root, { command: "sleep 0.4", startup_wait_ms: 100 })
    );
    const bg = JSON.parse(bgRaw!) as { backgrounded: boolean; task_id: string };
    expect(bg.backgrounded).toBe(true);
    await runWithShellTaskOwner(mine, () =>
      handleShellTool("shell_task", root, { action: "wait", task_id: bg.task_id, timeout_ms: 5000 })
    );

    // The user's terminal.
    const inspector = getShellManager(root).start("true", 10_000, {
      origin: "inspector",
      pty: false
    });
    await settled(root, inspector.id);

    expect(deliverQueuedShellSettleNotices(mine.sessionId!, sink())).toBe(0);
  });

  it("announces a backgrounded exec that settles unobserved", async () => {
    const root = freshRoot();
    const mine = owner();
    ensureShellSettleNotices(root);
    const raw = await runWithShellTaskOwner(mine, () =>
      handleShellTool("shell_exec", root, { command: "sleep 0.3", startup_wait_ms: 100 })
    );
    const { task_id } = JSON.parse(raw!) as { task_id: string };
    await settled(root, task_id);
    const live = sink();
    expect(deliverQueuedShellSettleNotices(mine.sessionId!, live)).toBe(1);
    expect(live.addHistoryNotice).toHaveBeenCalledWith(expect.stringContaining(task_id));
  });
});
