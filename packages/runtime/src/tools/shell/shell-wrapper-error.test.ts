import { afterEach, describe, expect, it, vi } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

const wrapper = vi.hoisted(() => ({ script: "" }));

// Stands in for the OS sandbox wrapper: it runs instead of the runner script.
vi.mock("../../sandbox/index.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../sandbox/index.js")>()),
  resolveShellSpawnPlan: () => ({ argv: ["/bin/sh", "-c", wrapper.script], env: process.env })
}));

const { ShellTaskManager } = await import("./shell-task-manager.js");

async function runFileBacked(script: string, command = "grep needle notes.txt") {
  vi.stubEnv("MOKUN_FORCE_FILE_BACKED_SHELL", "1");
  wrapper.script = script;
  const manager = new ShellTaskManager(makeTempDirSync("mokun-wrapper-error-"));
  const { id } = manager.start(command, 0);
  await new Promise((resolve) => manager.whenSettled(id, resolve));
  return manager.get(id)!;
}

describe.skipIf(process.platform === "win32")("file-backed sandbox wrapper errors", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("reports why a wrapper failed before the runner started", async () => {
    const task = await runFileBacked(
      "echo 'bwrap: execvp /opt/runner: No such file or directory' >&2; exit 1"
    );
    expect(task.output).toContain("bwrap: execvp /opt/runner: No such file or directory");
    expect(task.status).toBe("failed");
  });

  it("keeps only the end of a long wrapper error", async () => {
    const task = await runFileBacked(
      "head -c 100000 /dev/zero | tr '\\0' x >&2; echo why >&2; exit 2"
    );
    expect(task.output).toContain("why");
    expect(task.output.length).toBeLessThan(6_000);
  });

  it("adds nothing when the wrapper succeeded", async () => {
    const task = await runFileBacked("echo warning >&2; exit 0");
    expect(task.output).toBe("");
    expect(task.status).toBe("completed");
  });
});
