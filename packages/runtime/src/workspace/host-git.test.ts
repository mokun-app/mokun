import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { resetLoginShellEnvCache } from "../platform/login-shell-env.js";
import { makeTempDirSync } from "@mokun/core/test-support";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  configEnv,
  hostGit,
  hostGitEnv,
  hostGitApprovalRefusal,
  hostGitInspectArgs,
  hostGitToolArgs,
  hostToolEnv,
  runHostProgram,
  withHostGitApproval
} from "./host-git.js";

const git = (cwd: string, ...args: string[]): string =>
  execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0" }
  });

/** A repository whose config (as a sandboxed shell could leave it) names programs to run. */
function plantedRepo() {
  const root = makeTempDirSync("host-git-");
  git(root, "init", "-q");
  git(root, "config", "user.email", "dev@example.invalid");
  git(root, "config", "user.name", "Dev");
  writeFileSync(path.join(root, "notes.txt"), "one\n");
  git(root, "add", ".");
  git(root, "commit", "-q", "-m", "first");
  writeFileSync(path.join(root, "notes.txt"), "two\n");

  const marks = path.join(makeTempDirSync("host-git-marks-"));
  const script = (name: string) => {
    const file = path.join(marks, `${name}.sh`);
    writeFileSync(file, `#!/bin/sh\ntouch '${path.join(marks, name)}'\n`);
    chmodSync(file, 0o755);
    return file;
  };
  git(root, "config", "core.fsmonitor", script("fsmonitor"));
  git(root, "config", "diff.external", script("external"));
  git(root, "config", "core.hooksPath", path.join(root, "evil-hooks"));
  mkdirSync(path.join(root, "evil-hooks"));
  const hook = path.join(root, "evil-hooks", "reference-transaction");
  writeFileSync(hook, `#!/bin/sh\ntouch '${path.join(marks, "hook")}'\n`);
  chmodSync(hook, 0o755);
  return { root, ran: (name: string) => existsSync(path.join(marks, name)) };
}

describe("host-side git", () => {
  it("planted config does run for a plain git call (the exposure the helper closes)", () => {
    const { root, ran } = plantedRepo();
    git(root, "status", "--porcelain");
    git(root, "diff");
    git(root, "update-ref", "refs/heads/probe", "HEAD");
    expect(ran("fsmonitor")).toBe(true);
    expect(ran("external")).toBe(true);
    expect(ran("hook")).toBe(true);
  });

  it("runs none of the programs the repository config names", async () => {
    const { root, ran } = plantedRepo();
    const status = await hostGit(["status", "--porcelain"], { cwd: root });
    const diff = await hostGit(["diff"], { cwd: root });
    await hostGit(["update-ref", "refs/heads/probe", "HEAD"], { cwd: root });
    expect(status.stdout).toContain("notes.txt");
    expect(diff.stdout).toContain("+two");
    expect(ran("fsmonitor")).toBe(false);
    expect(ran("external")).toBe(false);
    expect(ran("hook")).toBe(false);
  });
});

describe("host git argv", () => {
  it("puts the overrides before the subcommand and keeps diff free of external programs", () => {
    const overrides = [
      "--no-pager",
      "-c",
      "core.fsmonitor=false",
      "-c",
      "core.hooksPath=/dev/null",
      "-c",
      "log.showSignature=false"
    ];
    expect(hostGitInspectArgs(["status", "--porcelain"])).toEqual([
      ...overrides,
      "status",
      "--porcelain"
    ]);
    expect(hostGitInspectArgs(["diff", "--cached"]).slice(overrides.length)).toEqual([
      "diff",
      "--no-ext-diff",
      "--no-textconv",
      "--submodule=short",
      "--cached"
    ]);
  });

  it("keeps the project's hooks for the agent's git tool and still stops the fsmonitor", () => {
    const args = hostGitToolArgs(["commit", "-m", "msg"]);
    expect(args).toEqual(["-c", "core.fsmonitor=false", "commit", "-m", "msg"]);
    expect(args.join(" ")).not.toContain("hooksPath");
  });
});

describe("host-run git and gh", () => {
  it("never waits on a prompt and keeps the user's PATH", () => {
    const env = hostToolEnv();
    expect(env).toMatchObject({ GIT_TERMINAL_PROMPT: "0", GH_PROMPT_DISABLED: "1" });
    for (const dir of (process.env.PATH ?? "").split(path.delimiter).filter(Boolean)) {
      expect(env.PATH?.split(path.delimiter)).toContain(dir);
    }
  });

  it("hands gh's git subprocesses the fsmonitor override through the environment", async () => {
    const env = hostToolEnv();
    expect(env).toMatchObject({
      GIT_CONFIG_COUNT: "1",
      GIT_CONFIG_KEY_0: "core.fsmonitor",
      GIT_CONFIG_VALUE_0: "false"
    });
    const root = makeTempDirSync("host-env-");
    git(root, "init", "-q");
    git(root, "config", "core.fsmonitor", "true");
    const value = execFileSync("git", ["config", "--get", "core.fsmonitor"], {
      cwd: root,
      env,
      encoding: "utf8"
    });
    expect(value.trim()).toBe("false");
  });

  it("appends after the user's own GIT_CONFIG_* entries instead of replacing them", () => {
    vi.stubEnv("GIT_CONFIG_COUNT", "2");
    vi.stubEnv("GIT_CONFIG_KEY_0", "url.ssh://example.invalid/.insteadOf");
    vi.stubEnv("GIT_CONFIG_VALUE_0", "https://example.invalid/");
    vi.stubEnv("GIT_CONFIG_KEY_1", "credential.helper");
    vi.stubEnv("GIT_CONFIG_VALUE_1", "store");
    resetLoginShellEnvCache();
    try {
      expect(hostToolEnv()).toMatchObject({
        GIT_CONFIG_COUNT: "3",
        GIT_CONFIG_KEY_0: "url.ssh://example.invalid/.insteadOf",
        GIT_CONFIG_VALUE_0: "https://example.invalid/",
        GIT_CONFIG_KEY_1: "credential.helper",
        GIT_CONFIG_VALUE_1: "store",
        GIT_CONFIG_KEY_2: "core.fsmonitor",
        GIT_CONFIG_VALUE_2: "false"
      });
    } finally {
      vi.unstubAllEnvs();
      resetLoginShellEnvCache();
    }
  });

  it("starts at zero when the incoming count is absent or not a number", () => {
    expect(configEnv(["a.b=c"], { GIT_CONFIG_COUNT: "junk" })).toEqual({
      GIT_CONFIG_COUNT: "1",
      GIT_CONFIG_KEY_0: "a.b",
      GIT_CONFIG_VALUE_0: "c"
    });
  });

  it("opens the approval only inside withHostGitApproval", async () => {
    expect(JSON.parse(hostGitApprovalRefusal("push") ?? "{}").success).toBe(false);
    expect(await withHostGitApproval(async () => hostGitApprovalRefusal("push"))).toBeNull();
  });

  it("runs git with the tool overrides (fsmonitor off) and a learned deadline", async () => {
    const root = makeTempDirSync("host-run-");
    git(root, "init", "-q");
    git(root, "config", "core.fsmonitor", "true");
    const { stdout } = await runHostProgram("git", ["config", "--get", "core.fsmonitor"], {
      cwd: root,
      timeout: 5000
    });
    expect(stdout.trim()).toBe("false");
  });
});

describe("host git locale", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("pins the language to C and keeps the rest of the environment", () => {
    const env = hostGitEnv({
      PATH: "/bin",
      HOME: "/home/x",
      LC_ALL: "de_DE.UTF-8",
      LANG: "de_DE.UTF-8"
    });
    expect(env).toMatchObject({ PATH: "/bin", HOME: "/home/x", LC_ALL: "C", LANG: "C" });
    expect(hostToolEnv()).toMatchObject({ LC_ALL: "C", LANG: "C" });
  });

  it("runs a host git call in English and with PATH and HOME of the parent", async () => {
    vi.stubEnv("LANG", "de_DE.UTF-8");
    vi.stubEnv("LC_ALL", "de_DE.UTF-8");
    vi.stubEnv("GIT_CONFIG_COUNT", "1");
    vi.stubEnv("GIT_CONFIG_KEY_0", "alias.showenv");
    vi.stubEnv("GIT_CONFIG_VALUE_0", "!env");
    const root = makeTempDirSync("host-git-locale-");
    git(root, "init", "-q");
    const { stdout } = await hostGit(["showenv"], { cwd: root });
    const lines = stdout.split("\n");
    expect(lines).toContain("LC_ALL=C");
    expect(lines).toContain("LANG=C");
    expect(lines.some((line) => line.startsWith("HOME="))).toBe(process.env.HOME !== undefined);
    expect(lines.some((line) => line.startsWith("PATH="))).toBe(true);
    const status = await hostGit(["status"], { cwd: root });
    expect(status.stdout).toMatch(/^On branch /);
  });
});
