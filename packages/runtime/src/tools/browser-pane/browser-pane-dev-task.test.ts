import { makeTempDirSync } from "@mokun/core/test-support";
import { afterEach, describe, expect, it } from "vitest";

import { getShellManager, killAllShellTasks } from "../shell/shell-task-registry.js";
import type { ShellTask } from "../shell/shell-task-manager.js";
import { announcedOriginsOfSession } from "./browser-pane-dev-origins.js";
import { devTaskOfUrl } from "./browser-pane-dev-task.js";
import { restartChatTask } from "../definitions/handlers/browser-pane-launchpad.js";

afterEach(() => killAllShellTasks());

const owner = (sessionId: string) => ({ orchestrator: {}, submit: {}, sessionId });

/** A task that prints `lines` and then exits with `code` (or idles when `code` is undefined). */
function startTask(
  root: string,
  sessionId: string,
  lines: string[],
  code?: number,
  origin: "start" | "inspector" = "start"
): ShellTask {
  const body = lines.map((line) => `console.log(${JSON.stringify(line)})`).join(";");
  const tail = code === undefined ? "setTimeout(() => {}, 30000)" : `process.exit(${code})`;
  return getShellManager(root).start(`node -e '${body};${tail}'`, 0, {
    owner: owner(sessionId),
    origin
  });
}

async function settled(root: string, id: string): Promise<ShellTask> {
  for (let i = 0; i < 100; i++) {
    const task = getShellManager(root).get(id);
    if (task && task.status !== "running") return task;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error("task did not exit");
}

async function outputOf(root: string, id: string, needle: string): Promise<void> {
  for (let i = 0; i < 100; i++) {
    if (getShellManager(root).get(id)?.output.includes(needle)) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error("task printed nothing");
}

describe("the task behind a failed dev-server page", () => {
  it("names a crashed server with how it ended and its redacted last lines", async () => {
    const root = makeTempDirSync("dev-task-");
    const task = startTask(
      root,
      "chat-1",
      [
        "VITE ready",
        "Local: http://localhost:5189/",
        "\u001b[31merror\u001b[0m: boom at src/App.tsx:3",
        "token=sk-abcdefghijklmnopqrstuvwxyz0123456789"
      ],
      3
    );
    await settled(root, task.id);
    const found = devTaskOfUrl({ shellRoot: root, sessionId: "chat-1" }, "http://127.0.0.1:5189/x");
    expect(found).toMatchObject({
      taskId: task.id,
      status: "exited",
      exitCode: 3
    });
    expect(found?.log).toContain("error: boom at src/App.tsx:3");
    expect(found?.log.join("\n")).not.toContain("sk-abcdefghijklmnopqrstuvwxyz0123456789");
    expect(found?.log.join("\n")).not.toContain("\u001b");
  });

  it("bounds the lines and keeps the newest", async () => {
    const root = makeTempDirSync("dev-task-");
    const lines = [
      "Local: http://localhost:5190/",
      ...Array.from({ length: 40 }, (_, i) => `line ${i}`)
    ];
    const task = startTask(root, "chat-1", lines, 1);
    await settled(root, task.id);
    const found = devTaskOfUrl({ shellRoot: root, sessionId: "chat-1" }, "http://localhost:5190/");
    expect(found?.log).toHaveLength(12);
    expect(found?.log.at(-1)).toBe("line 39");
  });

  it("only sees this chat's own tasks and only the address they announced", async () => {
    const root = makeTempDirSync("dev-task-");
    const mine = startTask(root, "chat-1", ["Local: http://localhost:5191/"], 1);
    const other = startTask(root, "chat-2", ["Local: http://localhost:5192/"], 1);
    const terminal = startTask(root, "chat-1", ["Local: http://localhost:5193/"], 1, "inspector");
    for (const task of [mine, other, terminal]) await settled(root, task.id);
    const scope = { shellRoot: root, sessionId: "chat-1" };
    expect(devTaskOfUrl(scope, "http://localhost:5191/")?.taskId).toBe(mine.id);
    expect(devTaskOfUrl(scope, "http://localhost:5192/")).toBeUndefined();
    expect(devTaskOfUrl(scope, "http://localhost:5193/")).toBeUndefined();
    expect(devTaskOfUrl(scope, "http://localhost:5999/")).toBeUndefined();
    expect(devTaskOfUrl(scope, "https://example.com/")).toBeUndefined();
  });

  it("reports a server that still runs as running, and lists announced origins without a probe", async () => {
    const root = makeTempDirSync("dev-task-");
    const task = startTask(root, "chat-1", ["Local: http://localhost:5194/"]);
    await outputOf(root, task.id, "5194");
    const scope = { shellRoot: root, sessionId: "chat-1" };
    expect(devTaskOfUrl(scope, "http://localhost:5194/")).toMatchObject({
      taskId: task.id,
      status: "running"
    });
    expect(announcedOriginsOfSession(root, "chat-1")).toEqual(["http://loopback:5194"]);
    expect(announcedOriginsOfSession(root, "chat-2")).toEqual([]);
  });
});

describe("restarting a task of the chat", () => {
  it("stops a running task and runs the same command again as the chat's task", async () => {
    const root = makeTempDirSync("dev-task-");
    const task = startTask(root, "chat-1", ["Local: http://localhost:5195/"]);
    await outputOf(root, task.id, "5195");
    const restarted = await restartChatTask({ shellRoot: root, sessionId: "chat-1" }, task.id);
    expect(restarted).toMatchObject({ success: true, command: task.command });
    if (!restarted.success) return;
    expect(restarted.taskId).not.toBe(task.id);
    expect(getShellManager(root).get(task.id)?.status).toBe("killed");
    expect(getShellManager(root).get(restarted.taskId)).toMatchObject({
      status: "running",
      command: task.command,
      owner: { sessionId: "chat-1" }
    });
  });

  it("runs an exited task again and refuses another chat's task and the user's terminal", async () => {
    const root = makeTempDirSync("dev-task-");
    const crashed = startTask(root, "chat-1", ["Local: http://localhost:5196/"], 2);
    const foreign = startTask(root, "chat-2", ["Local: http://localhost:5197/"]);
    const terminal = startTask(root, "chat-1", ["hi"], undefined, "inspector");
    await settled(root, crashed.id);
    const scope = { shellRoot: root, sessionId: "chat-1" };
    // It ran again and crashed again.
    expect(await restartChatTask(scope, crashed.id)).toMatchObject({
      success: false,
      error: expect.stringMatching(/ended right away\.$/)
    });
    expect(await restartChatTask(scope, foreign.id)).toMatchObject({ success: false });
    expect(await restartChatTask(scope, terminal.id)).toMatchObject({ success: false });
    expect(await restartChatTask(scope, "missing")).toMatchObject({ success: false });
    expect(getShellManager(root).get(foreign.id)?.status).toBe("running");
  });
});
