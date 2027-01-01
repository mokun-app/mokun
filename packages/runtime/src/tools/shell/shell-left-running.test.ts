import { describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";
import { formatForegroundExecResult } from "../definitions/handlers/shell/shell-foreground-result.js";
import { taskPids } from "../browser-pane/listening-port-owner.js";
import { commandsOfGroup } from "./shell-left-running.js";
import { ShellTaskManager, type ShellTask } from "./shell-task-manager.js";

const groupsStay = process.platform !== "win32";

async function runToEnd(manager: ShellTaskManager, command: string): Promise<ShellTask> {
  const task = manager.start(command, 20_000, { origin: "exec", escalate: true });
  await new Promise<void>((resolve) => void manager.whenSettled(task.id, () => resolve()));
  return task;
}

const isAlive = (groupId: number): boolean => {
  try {
    process.kill(-groupId, 0);
    return true;
  } catch {
    return false;
  }
};

describe.runIf(groupsStay)("a program a finished command left running", () => {
  it("stays a background task the model is told about and can stop", async () => {
    const manager = new ShellTaskManager(makeTempDirSync("mokun-left-running-"));
    const ended = await runToEnd(manager, "sleep 30 > /dev/null 2>&1 & echo started");
    expect(ended.status).toBe("completed");

    const left = manager.list(10).find((task) => task.status === "running")!;
    expect(left).toMatchObject({ command: "sleep 30", backgrounded: true, origin: "start" });
    expect(formatForegroundExecResult(ended)).toMatch(new RegExp(`^started\\n.*${left.id}`));

    expect(manager.kill(left.id)).toEqual({ ok: true });
    await expect.poll(() => isAlive(ended.pid), { timeout: 5_000 }).toBe(false);
  });

  it("ends by itself once the program does", async () => {
    const manager = new ShellTaskManager(makeTempDirSync("mokun-left-running-"));
    await runToEnd(manager, "sleep 1 > /dev/null 2>&1 &");
    const left = manager.list(10).find((task) => task.transport === "group")!;
    await expect.poll(() => left.status, { timeout: 8_000 }).toBe("completed");
  });

  it("is not made up for a command that leaves nothing", async () => {
    const manager = new ShellTaskManager(makeTempDirSync("mokun-left-running-"));
    const ended = await runToEnd(manager, "echo done");
    expect(manager.list(10)).toEqual([ended]);
    expect(formatForegroundExecResult(ended)).toBe("done");
  });

  it("dies with the runtime", async () => {
    const manager = new ShellTaskManager(makeTempDirSync("mokun-left-running-"));
    const ended = await runToEnd(manager, "sleep 30 > /dev/null 2>&1 &");
    expect(manager.killAll()).toBe(1);
    await expect.poll(() => isAlive(ended.pid), { timeout: 5_000 }).toBe(false);
  });
});

describe("the process listing", () => {
  it("names the commands of one group only", () => {
    const listing = "  41 php -S 127.0.0.1:8100 router.php\n  7 /sbin/launchd\n  41 sleep 5\n";
    expect(commandsOfGroup(listing, 41)).toEqual(["php -S 127.0.0.1:8100 router.php", "sleep 5"]);
  });

  it("counts a process to its task after the shell is gone", () => {
    const listing = "1 0 1\n52 1 41\n53 52 53\n60 1 60\n";
    expect([...taskPids(listing, 41)].sort()).toEqual([41, 52, 53]);
  });
});
