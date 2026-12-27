/**
 * The git tool's reads run through `runContainedExecFile`: the real commands,
 * spawned with the argv their plan produced.
 */
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  resetShellSandboxRuntimeConfig,
  setShellSandboxRuntimeConfig
} from "../../sandbox/sandbox-runtime-config.js";
import { resolveCurrentBranch } from "../git-workflow-policy.js";
import { gitPrCreate } from "./git-pr-tools.js";
import { gitDiff, gitLog, gitStatus } from "./git-tools.js";

const spawned = vi.hoisted(() => [] as string[][]);

vi.mock("node:child_process", async (importOriginal) => {
  const real = await importOriginal<typeof import("node:child_process")>();
  return {
    ...real,
    spawn: ((file: string, args: string[], options: object) => {
      spawned.push([file, ...args]);
      return real.spawn(file, args, options);
    }) as typeof real.spawn
  };
});

const WRAPPER = "/usr/bin/sandbox-exec";

function repository(): string {
  const root = makeTempDirSync("git-contained-reads-");
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
  git("init", "-q", "-b", "trunk");
  git("config", "user.email", "dev@example.invalid");
  git("config", "user.name", "Dev");
  git("config", "commit.gpgsign", "false");
  writeFileSync(path.join(root, "notes.txt"), "one\n");
  git("add", ".");
  git("commit", "-q", "-m", "add notes");
  writeFileSync(path.join(root, "notes.txt"), "two\n");
  writeFileSync(path.join(root, "draft.txt"), "new\n");
  return root;
}

/** Each git subcommand the run spawned, and whether the sandbox wrapper started it. */
function spawnedReads(): Array<{ wrapped: boolean; line: string }> {
  return spawned.map((argv) => ({ wrapped: argv[0] === WRAPPER, line: argv.at(-1) ?? "" }));
}

describe.skipIf(process.platform !== "darwin")("git reads under a sandboxed plan", () => {
  beforeEach(() => {
    spawned.length = 0;
    setShellSandboxRuntimeConfig({ mode: "require", fullNetwork: true });
  });
  afterEach(() => resetShellSandboxRuntimeConfig());

  const expectContained = (...subcommands: string[]): void => {
    const reads = spawnedReads();
    expect(reads.every((read) => read.wrapped)).toBe(true);
    for (const subcommand of subcommands) {
      expect(reads.some((read) => read.line.includes(subcommand))).toBe(true);
    }
  };

  it("names the branch (git-workflow-policy)", async () => {
    expect(await resolveCurrentBranch(repository())).toBe("trunk");
    expectContained("symbolic-ref");
  });

  it("reports status, diff and log", async () => {
    const root = repository();
    expect(JSON.parse(await gitStatus(root))).toMatchObject({
      success: true,
      currentBranch: "trunk",
      unstaged: ["notes.txt"],
      untracked: ["draft.txt"]
    });
    expect(JSON.parse(await gitDiff(root, {})).diff).toContain("+two");
    expect(JSON.parse(await gitLog(root, {})).entries).toMatchObject([{ message: "add notes" }]);
    expectContained("rev-parse", "diff", "ls-files", "log");
  });

  it("grants no network, even where the shell has it", async () => {
    await gitStatus(repository());
    const profiles = spawned.map((argv) => argv[2] ?? "");
    expect(profiles.length).toBeGreaterThan(3);
    for (const profile of profiles) {
      expect(profile).toContain("network-outbound");
      expect(profile).not.toContain("(allow network-outbound)");
    }
  });

  it("probes the upstream before a pull request is created", async () => {
    const result = JSON.parse(await gitPrCreate(repository(), { title: "Add notes" }));
    expect(result.error).toContain("Branch trunk has no upstream yet");
    expectContained("@{u}");
  });
});

describe("git reads without an OS sandbox", () => {
  beforeEach(() => {
    spawned.length = 0;
    setShellSandboxRuntimeConfig({ mode: "off" });
  });
  afterEach(() => resetShellSandboxRuntimeConfig());

  it("starts git itself, as the passthrough plan says", async () => {
    expect(await resolveCurrentBranch(repository())).toBe("trunk");
    expect(spawned).toHaveLength(1);
    expect(spawned[0]?.[0]).toBe("git");
  });
});
