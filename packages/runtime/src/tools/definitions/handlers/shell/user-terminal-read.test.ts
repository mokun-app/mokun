import { makeTempDir } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";
import { appendBoundedShellOutput } from "../../../shell/shell-output-window.js";
import { getShellManager } from "../../../shell/shell-task-registry.js";
import { handleReadTerminalTool, readUserTerminals } from "./user-terminal-read.js";

async function settle(root: string, id: string): Promise<void> {
  for (let i = 0; i < 100; i += 1) {
    if (getShellManager(root).get(id)?.status !== "running") return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

describe("read_terminal", () => {
  it("reads only the user's terminal-panel tasks, newest first", async () => {
    const root = await makeTempDir("user-terminal-");
    const manager = getShellManager(root);
    const agentTask = manager.start("echo agent-output", 10_000, { origin: "exec" });
    const userTask = manager.start("echo user-saw-this-error", 10_000, { origin: "inspector" });
    await settle(root, agentTask.id);
    await settle(root, userTask.id);

    const terminals = readUserTerminals([root, root], {});
    expect(terminals.map((terminal) => terminal.taskId)).toEqual([userTask.id]);
    expect(terminals[0]?.text).toContain("user-saw-this-error");
    expect(JSON.stringify(terminals)).not.toContain("agent-output");
  });

  it("redacts secret-shaped strings the user's shell printed", async () => {
    const root = await makeTempDir("user-terminal-secret-");
    const manager = getShellManager(root);
    const secret = ["Zk9mQ2xL", "pW7vRt4Y"].join("");
    const task = manager.start(`echo password=${secret}; echo plain-line`, 10_000, {
      origin: "inspector"
    });
    await settle(root, task.id);
    const out = handleReadTerminalTool([root], {});
    expect(out).not.toContain(secret);
    expect(out).toContain("plain-line");
  });

  it("says so when no terminal is open", async () => {
    const root = await makeTempDir("user-terminal-empty-");
    expect(JSON.parse(handleReadTerminalTool([root], {}))).toMatchObject({
      success: true,
      terminals: []
    });
  });

  it("ranks a long-lived shell by its last output, not by when it started", async () => {
    const root = await makeTempDir("user-terminal-order-");
    const manager = getShellManager(root);
    const first = manager.start("sleep 30", 60_000, { origin: "inspector", pty: false });
    await new Promise((resolve) => setTimeout(resolve, 15));
    const second = manager.start("sleep 30", 60_000, { origin: "inspector", pty: false });
    appendBoundedShellOutput(second, "quiet\r\n");
    await new Promise((resolve) => setTimeout(resolve, 15));
    appendBoundedShellOutput(first, "just printed\r\n");

    expect(readUserTerminals([root], {}).map((terminal) => terminal.taskId)).toEqual([
      first.id,
      second.id
    ]);
    manager.killAll();
  });

  it("reads the shell again after a full-screen program ended in the omitted middle", async () => {
    const root = await makeTempDir("user-terminal-omitted-leave-");
    const manager = getShellManager(root);
    const shell = manager.start("sleep 30", 60_000, { origin: "inspector", pty: false });
    appendBoundedShellOutput(shell, "~/app % top\r\n\u001b[?1049h");
    appendBoundedShellOutput(shell, "cpu 12%\r\n".repeat(30_000));
    appendBoundedShellOutput(shell, "\u001b[?1049l");
    appendBoundedShellOutput(shell, "~/app % ls\r\n".repeat(20_000));
    appendBoundedShellOutput(shell, "after-the-monitor\r\n");

    const [terminal] = readUserTerminals([root], {});
    expect(terminal?.text).toContain("after-the-monitor");
    expect(terminal?.fullScreenProgramOpen).toBeUndefined();
    manager.killAll();
  });

  it("keeps a monitor's screen out when its enter sequence rolled out of the window", async () => {
    const root = await makeTempDir("user-terminal-omitted-enter-");
    const manager = getShellManager(root);
    const shell = manager.start("sleep 30", 60_000, { origin: "inspector", pty: false });
    appendBoundedShellOutput(shell, "~/app % top\r\n\u001b[?1049h");
    appendBoundedShellOutput(shell, "cpu 12%\r\n".repeat(50_000));
    shell.fullScreenOpen = true;

    const [terminal] = readUserTerminals([root], {});
    expect(terminal?.text).not.toContain("cpu 12%");
    expect(terminal?.fullScreenProgramOpen).toBe(true);
    manager.killAll();
  });

  it("leaves out what a full-screen program drew and says when one is still open", async () => {
    const root = await makeTempDir("user-terminal-altscreen-");
    const manager = getShellManager(root);
    const shell = manager.start("sleep 30", 60_000, { origin: "inspector", pty: false });
    appendBoundedShellOutput(shell, "~/app % less log.txt\r\n");
    appendBoundedShellOutput(shell, "\u001b[?1049h\u001b[HERROR: pager content\r\n:");

    const open = JSON.parse(handleReadTerminalTool([root], {}));
    expect(open.terminals[0]).toMatchObject({ fullScreenProgramOpen: true });
    expect(open.terminals[0].text).toBe("~/app % less log.txt");
    expect(open.note).toMatch(/full-screen program/);

    appendBoundedShellOutput(shell, "\u001b[?1049l~/app % ");
    const closed = JSON.parse(handleReadTerminalTool([root], {}));
    expect(closed.terminals[0].fullScreenProgramOpen).toBeUndefined();
    expect(closed.terminals[0].text).toBe("~/app % less log.txt\n~/app %");
    expect(closed.note).not.toMatch(/full-screen program/);
    manager.killAll();
  });
});
