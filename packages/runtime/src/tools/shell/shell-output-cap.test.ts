import { afterEach, describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";
import { getShellManager, killAllShellTasksForWorkspace } from "./shell-task-registry.js";
import { SHELL_OUTPUT_CAP } from "./shell-output-cap.js";

const roots: string[] = [];
const SMALL_CAP = 2 * 1024 * 1024;
const LOOP = `i=0; while true; do echo "line $i padding padding padding padding"; i=$((i+1)); done`;
const HEAD_MARK = `echo HEAD_MARK; ${LOOP}`;

async function settled(root: string, id: string, timeoutMs = 20_000): Promise<void> {
  const manager = getShellManager(root);
  const start = Date.now();
  while (manager.get(id)?.status === "running") {
    if (Date.now() - start > timeoutMs) throw new Error("task did not settle");
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

afterEach(() => {
  delete process.env.MOKUN_FORCE_FILE_BACKED_SHELL;
  for (const root of roots.splice(0)) killAllShellTasksForWorkspace(root);
});

describe.each([["pipe"], ["file"]])("shell output cap (%s transport)", (transport) => {
  it("kills a task printing in a tight loop and keeps head, tail and the reason", async () => {
    if (transport === "file") process.env.MOKUN_FORCE_FILE_BACKED_SHELL = "1";
    const root = makeTempDirSync("mokun-shell-cap-");
    roots.push(root);
    const manager = getShellManager(root);
    const task = manager.start(HEAD_MARK, 60_000, { outputCap: SMALL_CAP });
    await settled(root, task.id);

    const done = manager.get(task.id)!;
    expect(done.status).toBe("killed");
    expect(done.output).toContain("HEAD_MARK");
    expect(done.output).toMatch(/line \d+ padding/);
    expect(done.output).toContain("stopped: output exceeded 2 MB");
    expect(done.output.split("stopped:")).toHaveLength(2);
    expect(done.outputTruncated).toBe(true);
  });

  it("leaves a command below the cap untouched", async () => {
    if (transport === "file") process.env.MOKUN_FORCE_FILE_BACKED_SHELL = "1";
    const root = makeTempDirSync("mokun-shell-cap-");
    roots.push(root);
    const manager = getShellManager(root);
    const task = manager.start("echo hello", 60_000, { outputCap: SMALL_CAP });
    await settled(root, task.id);

    const done = manager.get(task.id)!;
    expect(done.status).toBe("completed");
    expect(done.output).toContain("hello");
    expect(done.output).not.toContain("stopped:");
  });
});

describe("shell output cap constant", () => {
  it("is far above any build or test log", () => {
    expect(SHELL_OUTPUT_CAP).toBeGreaterThanOrEqual(128 * 1024 * 1024);
  });
});
