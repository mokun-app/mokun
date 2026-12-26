import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
vi.mock("../../../platform/login-shell-env.js", () => ({
  getLoginShellEnv: () => ({ PATH: `/opt/tools/bin:${os.homedir()}/.local/bin:/usr/bin` })
}));

import { handleShellTool, resolveShellStartOptions } from "./shell-tool-handlers.js";
import { formatForegroundExecBody } from "./shell/shell-foreground-result.js";
import {
  runWithHandlerRefusalProbe,
  runWithToolCallSignal,
  type HandlerRefusalProbe
} from "../../../utils/tool-call-context.js";
import { runWithToolProgress } from "../../../display-catalog/tool-progress.js";
import { makeTempDir } from "@mokun/core/test-support";
import { classifyToolResultOutcome } from "../../tool-result/tool-result-outcome.js";
import { makeWorkspaceGrant, resolveWriteSandboxRoots } from "../../sandbox-roots.js";
import type { ShellTask } from "../../shell/shell-task-types.js";
import type { ShellContainment } from "../../../sandbox/types.js";

const SEATBELT_OFFLINE: ShellContainment = { helper: "sandbox-exec", offline: true };

function task(overrides: Partial<ShellTask>): ShellTask {
  return {
    id: "t1",
    command: "npm run build",
    cwd: "/work/project",
    pid: 1234,
    startedAt: 0,
    status: "completed",
    exitCode: 0,
    output: "",
    outputTruncated: false,
    hardTimeoutMs: 0,
    transport: "pipe",
    origin: "exec",
    backgrounded: false,
    ...overrides
  };
}

describe("formatForegroundExecBody killed status", () => {
  it("reports a killed task as an error, not exit 0", () => {
    // A timeout kill sets status=killed without an exit code; the old
    // `exitCode ?? 0` path claimed success for a command that never finished.
    const result = formatForegroundExecBody(
      task({ status: "killed", exitCode: null, output: "building…" })
    );
    expect(result.startsWith("Error:")).toBe(true);
    expect(result).toContain("killed");
  });

  it("still reports a clean exit as output", () => {
    const result = formatForegroundExecBody(task({ exitCode: 0, output: "done" }));
    expect(result).not.toMatch(/^Error:/);
    expect(result).toContain("done");
  });

  it("still reports a non-zero exit as an error with its code", () => {
    const result = formatForegroundExecBody(
      task({ status: "failed", exitCode: 2, output: "fail" })
    );
    expect(result).toContain("exited with code 2");
  });
});

describe("formatForegroundExecBody fetch steer", () => {
  const denied = task({
    status: "failed",
    exitCode: 6,
    command: "curl -sL https://example.test/a.zip -o a.zip",
    containment: SEATBELT_OFFLINE,
    output: "curl: (6) Could not resolve host: example.test"
  });

  it("names web_fetch before escalate when the live request offers it", () => {
    const result = formatForegroundExecBody(denied, new Set(["web_fetch", "shell_exec"]));
    expect(result).toContain("`web_fetch`");
    expect(result).not.toContain("download_file");
    expect(result.indexOf("web_fetch")).toBeLessThan(result.indexOf("escalate=true"));
  });

  it("names no fetch tool when the request does not offer one", () => {
    const result = formatForegroundExecBody(denied, new Set(["shell_exec"]));
    expect(result).toContain("escalate=true");
    expect(result).not.toMatch(/web_fetch|download_file/);
    expect(formatForegroundExecBody(denied)).not.toMatch(/web_fetch|download_file/);
  });
});

describe("formatForegroundExecBody escalate hint from the spawn fact", () => {
  it("does not blame the sandbox for a silent failure (which, cmp -s)", () => {
    const result = formatForegroundExecBody(
      task({ status: "failed", exitCode: 1, containment: SEATBELT_OFFLINE, output: "" })
    );
    expect(result).toContain("exited with code 1");
    expect(result).not.toMatch(/escalate=true/);
  });

  it("hints on a sandboxed plain permission-denied text (docker socket shape)", () => {
    const result = formatForegroundExecBody(
      task({
        status: "failed",
        exitCode: 1,
        containment: SEATBELT_OFFLINE,
        output: "permission denied while trying to connect to the Docker daemon socket"
      })
    );
    expect(result).toMatch(/escalate=true/);
  });

  it("does not blame the sandbox for a verbose sandboxed test failure", () => {
    const result = formatForegroundExecBody(
      task({
        status: "failed",
        exitCode: 1,
        containment: SEATBELT_OFFLINE,
        output: "FAIL src/app.test.ts\n  ✗ renders the sidebar"
      })
    );
    expect(result).toContain("exited with code 1");
    expect(result).not.toMatch(/escalate=true/);
  });

  it("hints on a bubblewrap read-only filesystem denial with the adapter's clause", () => {
    const result = formatForegroundExecBody(
      task({
        status: "failed",
        exitCode: 1,
        containment: { helper: "bwrap", offline: true },
        output: "touch: cannot touch '/home/demo/notes.txt': Read-only file system"
      })
    );
    expect(result).toMatch(/escalate=true/);
    expect(result).toMatch(/files outside the workspace are read-only/);
  });

  it("adds no fact hint when the run passed through unsandboxed", () => {
    const result = formatForegroundExecBody(task({ status: "failed", exitCode: 1, output: "" }));
    expect(result).not.toMatch(/escalate=true/);
  });
});

describe("shell sandbox writable roots", () => {
  it("keeps a remembered always-allow folder writable, scoped to that folder", () => {
    const grants = [
      makeWorkspaceGrant("working-folder", "/work/chat", "write"),
      makeWorkspaceGrant("allowed-write-path", "/work/notes", "write"),
      makeWorkspaceGrant("project-context", "/work/ref", "read")
    ];
    const resolved = resolveShellStartOptions("/work/chat", {}, grants);
    if (!("options" in resolved)) throw new Error(resolved.blocked);
    expect(resolved.options.writableRoots).toEqual(["/work/chat", "/work/notes"]);
  });

  it("leaves a remembered grant on the home folder or above out of the OS sandbox", () => {
    // An older "always allow" on ~/.zshrc remembered $HOME for the file tools.
    const home = os.homedir();
    const grants = [
      makeWorkspaceGrant("working-folder", "/work/chat", "write"),
      makeWorkspaceGrant("allowed-write-path", home, "write"),
      makeWorkspaceGrant("allowed-write-path", path.dirname(home), "write"),
      makeWorkspaceGrant("allowed-write-path", path.join(home, "projects", "notes"), "write")
    ];
    const resolved = resolveShellStartOptions("/work/chat", {}, grants);
    if (!("options" in resolved)) throw new Error(resolved.blocked);
    expect(resolved.options.writableRoots).toEqual([
      "/work/chat",
      path.join(home, "projects", "notes")
    ]);
  });

  it("keeps remembered places that run later outside the sandbox out of the shell", () => {
    const home = os.homedir();
    // A login start location exists per platform; another platform's is an ordinary folder.
    const loginStart =
      process.platform === "darwin"
        ? path.join(home, "Library", "LaunchAgents")
        : process.platform === "win32"
          ? path.join(
              process.env.APPDATA ?? path.join(home, "AppData", "Roaming"),
              "Microsoft",
              "Windows",
              "Start Menu",
              "Programs",
              "Startup"
            )
          : path.join(home, ".config", "autostart");
    const risky = [
      path.join(home, ".zshrc"),
      path.join(home, ".config", "fish"),
      loginStart,
      path.join(home, ".config", "git"),
      path.join(home, ".local", "bin"),
      path.join(home, ".ssh"),
      "/opt/tools/bin"
    ];
    const grants = [
      makeWorkspaceGrant("working-folder", "/work/chat", "write"),
      ...risky.map((root) => makeWorkspaceGrant("allowed-write-path", root, "write")),
      makeWorkspaceGrant("allowed-write-path", path.join(home, "projects", "notes"), "write")
    ];
    const resolved = resolveShellStartOptions("/work/chat", {}, grants);
    if (!("options" in resolved)) throw new Error(resolved.blocked);
    expect(resolved.options.writableRoots).toEqual([
      "/work/chat",
      path.join(home, "projects", "notes")
    ]);
    // The file tools still honour every one of those grants.
    expect(resolveWriteSandboxRoots({ grants })).toEqual(
      expect.arrayContaining(risky.map((root) => path.resolve(root)))
    );
  });
});

describe("shell_exec states the program result", () => {
  async function exec(command: string, extra: Record<string, unknown> = {}) {
    const root = await makeTempDir("shell-program-result-");
    const probe: HandlerRefusalProbe = { refused: false };
    const out = await runWithHandlerRefusalProbe(probe, () =>
      handleShellTool("shell_exec", root, { command, ...extra }, {})
    );
    return { probe, out };
  }

  it("reports what the command prints while the call still waits on it", async () => {
    const root = await makeTempDir("shell-live-output-");
    const seen: Array<{ output: string; settled: boolean }> = [];
    let settled = false;
    const out = await runWithToolProgress(
      (update) => {
        if (update.output !== undefined) seen.push({ output: update.output, settled });
      },
      async () => {
        const result = await handleShellTool(
          "shell_exec",
          root,
          { command: "echo compiling; /bin/sleep 1; echo linked" },
          {}
        );
        settled = true;
        return result;
      }
    );
    expect(out).toContain("linked");
    expect(seen[0]).toEqual({ output: "compiling\n", settled: false });
  });

  it("a command that exits 3 is a program result", async () => {
    const { probe, out } = await exec("echo checking; exit 3");
    expect(out).toContain("code 3");
    expect(probe.programResult).toBe(true);
    expect(probe.refused).toBe(false);
  });

  it("a command that exits 0 is a program result", async () => {
    const { probe } = await exec("echo error: invalid input");
    expect(probe.programResult).toBe(true);
  });

  it("a harness refusal is not", async () => {
    const { probe } = await exec("echo hi", { working_directory: "/definitely/outside/the/root" });
    expect(probe.refused).toBe(true);
    expect(probe.programResult).toBeUndefined();
  });
});

describe("shell_start with an active-skill env prefix", () => {
  it("runs the prefix but reports only the model's command", async () => {
    const root = await makeTempDir("shell-env-prefix-");
    const command = 'echo "skill=$MOKUN_SKILL_ROOT"';
    const out = await handleShellTool(
      "shell_start",
      root,
      { command },
      { envPrefix: "export MOKUN_SKILL_ROOT='/skills/deck'" }
    );
    const started = JSON.parse(out as string) as { command: string; task_id: string };
    expect(started.command).toBe(command);
    expect(out).not.toContain("export MOKUN_");
    const read = await handleShellTool(
      "shell_wait",
      root,
      { task_id: started.task_id, timeout_ms: 5_000 },
      {}
    );
    expect(read).toContain("skill=/skills/deck");
    expect(read).not.toContain("export MOKUN_");
  });
});

describe("shell_wait honours the call's abort", () => {
  it("returns long before its budget when the call is cancelled", async () => {
    const root = await makeTempDir("shell-wait-abort-");
    const started = JSON.parse(
      (await handleShellTool("shell_start", root, { command: "/bin/sleep 30" }, {})) as string
    ) as { task_id: string };
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 150);
    const began = Date.now();
    const out = await runWithToolCallSignal(controller.signal, () =>
      handleShellTool("shell_wait", root, { task_id: started.task_id, timeout_ms: 20_000 }, {})
    );
    expect(Date.now() - began).toBeLessThan(5_000);
    expect(JSON.parse(out as string)).toMatchObject({ timed_out_waiting: true });
    await handleShellTool("shell_task", root, { action: "stop", task_id: started.task_id }, {});
  });
});

describe("shell_task kill", () => {
  it("reports the stop as the action's success, the stopped task's status nested under task", async () => {
    const root = await makeTempDir("shell-kill-outcome-");
    const started = JSON.parse(
      (await handleShellTool("shell_start", root, { command: "/bin/sleep 30" }, {})) as string
    ) as { task_id: string };
    const out = (await handleShellTool(
      "shell_task",
      root,
      { action: "kill", task_id: started.task_id },
      {}
    )) as string;
    const parsed = JSON.parse(out) as {
      success: boolean;
      status?: string;
      task?: { task_id: string };
    };
    expect(parsed).toMatchObject({ success: true, task_id: started.task_id });
    expect(parsed.status).toBeUndefined();
    expect(parsed.task?.task_id).toBe(started.task_id);
    expect(classifyToolResultOutcome(out).status).toBe("success");
  });
});
