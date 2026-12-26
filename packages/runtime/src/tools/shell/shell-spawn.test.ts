import { execFileSync } from "node:child_process";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import {
  buildFileBackedShellScripts,
  MODEL_SHELL_NONINTERACTIVE_ENV,
  resolveShellPlan,
  UNEDITED_REBASE_TODO_NOTE,
  spawnShellProcess
} from "./shell-spawn.js";

describe("buildFileBackedShellScripts", () => {
  it("drops trailing white space of a command with a huge inner run", () => {
    const command = `echo a${" ".repeat(100_000)}b \n\t `;
    const { commandScript } = buildFileBackedShellScripts({
      command,
      commandPath: "/tmp/c.sh",
      outputPath: "/tmp/o",
      exitCodePath: "/tmp/e"
    });
    expect(commandScript.endsWith(`b\n`)).toBe(true);
    expect(commandScript).toContain(`a${" ".repeat(100_000)}b`);
  });
});

describe("model shell environment", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("answers editors and pagers without a terminal", () => {
    // CI runners export CI=true; the shell must not add it, so the ambient one is removed first.
    vi.stubEnv("CI", undefined);
    const { env } = resolveShellPlan({ command: "true", workspaceRoot: "/w", transport: "pipe" });
    for (const [key, value] of Object.entries(MODEL_SHELL_NONINTERACTIVE_ENV)) {
      expect(env[key], key).toBe(value);
    }
    expect(env.GIT_EDITOR).toBe("true");
    expect(env.CI).toBeUndefined();
  });

  it("aborts a message-less commit instead of waiting for an editor", async () => {
    const dir = makeTempDirSync("mokun-shell-editor-");
    const git = (...args: string[]): void => {
      execFileSync("git", args, { cwd: dir, stdio: "ignore" });
    };
    git("init", "-q");
    git("config", "user.email", "dev@example.test");
    git("config", "user.name", "Dev");
    execFileSync("sh", ["-c", "echo x > a.txt"], { cwd: dir });
    git("add", "a.txt");
    const { proc } = spawnShellProcess({
      command: "git commit",
      workspaceRoot: dir,
      transport: "pipe",
      escalate: true
    });
    let output = "";
    proc.stdout?.on("data", (chunk) => (output += String(chunk)));
    proc.stderr?.on("data", (chunk) => (output += String(chunk)));
    const code = await new Promise<number | null>((resolve) => proc.on("close", resolve));
    expect(code).not.toBe(0);
    expect(output).toMatch(/empty commit message/i);
  }, 15_000);

  it("says that an interactive rebase ran with an unedited todo list", async () => {
    const dir = makeTempDirSync("mokun-shell-editor-");
    const git = (...args: string[]): string =>
      execFileSync("git", args, { cwd: dir, encoding: "utf8" });
    git("init", "-q");
    git("config", "user.email", "dev@example.test");
    git("config", "user.name", "Dev");
    for (const name of ["one", "two", "three"]) {
      execFileSync("sh", ["-c", `echo ${name} > a.txt`], { cwd: dir });
      git("add", "a.txt");
      git("commit", "-q", "-m", name);
    }
    const run = async (command: string): Promise<{ code: number | null; output: string }> => {
      const { proc } = spawnShellProcess({
        command,
        workspaceRoot: dir,
        transport: "pipe",
        escalate: true
      });
      let output = "";
      proc.stdout?.on("data", (chunk) => (output += String(chunk)));
      proc.stderr?.on("data", (chunk) => (output += String(chunk)));
      const code = await new Promise<number | null>((resolve) => proc.on("close", resolve));
      return { code, output };
    };

    const plain = await run("git rebase -i HEAD~2");
    expect(plain.code).toBe(0);
    expect(plain.output).toContain(UNEDITED_REBASE_TODO_NOTE);

    // The line's own editor still wins: drop the last commit.
    const edited = await run(
      `GIT_SEQUENCE_EDITOR="sed -i.bak '2 s/^pick/drop/'" git rebase -i HEAD~2`
    );
    expect(edited.code).toBe(0);
    expect(edited.output).not.toContain(UNEDITED_REBASE_TODO_NOTE);
    expect(git("log", "--format=%s").trim().split("\n")).toEqual(["two", "one"]);
  }, 30_000);
});
