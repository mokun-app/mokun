import { execFileSync } from "node:child_process";
import { mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CheckpointManager } from "../../checkpoints/checkpoint-manager.js";
import {
  resetShellSandboxRuntimeConfig,
  setShellSandboxRuntimeConfig
} from "../../sandbox/sandbox-runtime-config.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import { commitFilesForUser, draftCommitMessage, gitCommitFiles } from "./git-commit-actions.js";

// The Linux sandbox has a /tmp of its own with only the workspace in it; these tests are about the commit.
beforeEach(() => setShellSandboxRuntimeConfig({ mode: "off" }));
afterEach(() => resetShellSandboxRuntimeConfig());

function repo(files: Record<string, string>) {
  const root = makeTempDirSync("git-commit-card-");
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
  const write = (name: string, text: string) => {
    mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    writeFileSync(path.join(root, name), text);
  };
  git("init", "-q");
  git("config", "user.email", "dev@example.invalid");
  git("config", "user.name", "Dev");
  git("config", "commit.gpgsign", "false");
  for (const [name, text] of Object.entries(files)) write(name, text);
  git("add", ".");
  git("commit", "-q", "-m", "tint: first palette");
  const committed = () =>
    git("show", "--no-renames", "--name-only", "--format=", "HEAD").split("\n").filter(Boolean);
  return { root, git, write, committed };
}

function depsFor(root: string, answer: unknown = { ok: true, text: "tint: warm it up" }) {
  const run = vi.fn(async (_input: { brief: string; coldToo?: boolean }) => answer);
  const noteHistoryFact = vi.fn((_content: string) => true);
  const refreshGitStrip = vi.fn();
  const state = { generating: false, maxContextTokens: undefined as number | undefined };
  const deps = {
    workspaceRoot: "/the/project/folder",
    store: { getState: () => state },
    agentController: { workspaceRoot: root, warmSideCallLane: () => ({ run, noteHistoryFact }) },
    refreshGitStrip
  } as unknown as IpcServerDeps;
  return { deps, run, noteHistoryFact, refreshGitStrip, state };
}

const filesOf = async (deps: IpcServerDeps) => {
  const result = await gitCommitFiles(deps);
  if (!result.success) throw new Error(result.error);
  return result.files;
};

describe("the files of a commit", () => {
  it("ticks what the chat changed and lists other open work below, unticked", async () => {
    const { root, git, write } = repo({ "a.md": "x\n", "src/tint.ts": "a\n" });
    write("a.md", "somebody else\n");
    write("src/tint.ts", "b\n");
    write("src/tint.test.ts", "1\n");
    write(".env", "KEY=1\n");
    const { deps } = depsFor(root);
    const chat = ["src/tint.ts", "src/tint.test.ts", ".env", "committed-before.ts"];
    Object.assign(deps, {
      checkpointManager: {
        workspaceRoot: root,
        listRuns: () => [{ runId: "r1" }],
        listRunFiles: () => chat.map((relPath) => ({ relPath }))
      }
    });
    const listed = async () => (await filesOf(deps)).map((file) => [file.path, file.included]);
    expect(await listed()).toEqual([
      ["src/tint.test.ts", true],
      ["src/tint.ts", true],
      [".env", false],
      ["a.md", false]
    ]);
    git("add", "a.md");
    expect((await listed()).filter(([, included]) => included)).toEqual([["a.md", true]]);
  });

  it("knows a committed file by the line endings git stores, not those on disk", async () => {
    const { root, git, write } = repo({ "own.ts": "a\n" });
    git("config", "core.autocrlf", "true");
    write("dos.ts", "a\r\nb\r\n");
    git("add", ".");
    git("commit", "-q", "-m", "dos: line endings");
    const checkpointManager = new CheckpointManager(root, "chat-1");
    checkpointManager.beginRun("tint it");
    checkpointManager.recordBeforeWrite("dos.ts");
    write("dos.ts", "a\r\nchat\r\n");
    const { deps } = depsFor(root);
    Object.assign(deps, { checkpointManager });
    const [file] = (await filesOf(deps)).filter((f) => f.path === "dos.ts");
    expect(file).toMatchObject({ included: true });
    expect(file).not.toHaveProperty("otherChanges");
  });

  it("leaves a file unticked that held other open work before the chat changed it", async () => {
    const { root, git, write } = repo({
      "own.ts": "a\n",
      "shared.ts": "a\n",
      ".gitignore": ".mokun\n"
    });
    write("shared.ts", "a\nsomebody else\n");
    write("aside.ts", "never the chat's\n");
    write("untracked.ts", "somebody else\n");
    const checkpointManager = new CheckpointManager(root, "chat-1");
    checkpointManager.beginRun("tint it");
    for (const name of ["own.ts", "shared.ts", "untracked.ts", "new.ts"]) {
      checkpointManager.recordBeforeWrite(name);
      write(name, "a\nchat\n");
      checkpointManager.recordAfterWrite(name);
    }
    checkpointManager.beginRun("and again");
    checkpointManager.recordBeforeWrite("own.ts");
    write("own.ts", "a\nchat again\n");
    const { deps } = depsFor(root);
    Object.assign(deps, { checkpointManager });
    const listed = async () =>
      (await filesOf(deps)).map((f) => [f.path, f.included, f.otherChanges ?? false]);
    expect(await listed()).toEqual([
      ["new.ts", true, false],
      ["own.ts", true, false],
      ["shared.ts", false, true],
      ["untracked.ts", false, true],
      ["aside.ts", false, false]
    ]);
    git("add", "shared.ts");
    expect((await listed()).filter(([, included]) => included)).toEqual([
      ["shared.ts", true, true]
    ]);
  });

  it("lists changed, new and deleted files with their line counts", async () => {
    const { root, write } = repo({ "src/tint.ts": "a\nb\n", "old.md": "x\n" });
    write("src/tint.ts", "a\nc\nd\n");
    write("src/new file.ts", "1\n2\n");
    rmSync(path.join(root, "old.md"));
    expect(await filesOf(depsFor(root).deps)).toEqual([
      { path: "old.md", change: "deleted", insertions: 0, deletions: 1, included: true },
      { path: "src/new file.ts", change: "added", insertions: 2, deletions: 0, included: true },
      {
        path: "src/tint.ts",
        change: "modified",
        insertions: 2,
        deletions: 1,
        included: true,
        divisible: true
      }
    ]);
  });

  it("leaves credentials out, and everything but the staged files once something is staged", async () => {
    const { root, git, write } = repo({ "a.ts": "1\n", "b.ts": "1\n" });
    write("a.ts", "2\n");
    write("b.ts", "2\n");
    write(".env", "KEY=made-up\n");
    write(".env.example", "KEY=\n");
    const included = async () =>
      (await filesOf(depsFor(root).deps)).filter((f) => f.included).map((f) => f.path);
    expect(await included()).toEqual([".env.example", "a.ts", "b.ts"]);
    git("add", "b.ts");
    expect(await included()).toEqual(["b.ts"]);
  });

  it("works before the first commit, and names files from a project below the repository", async () => {
    const root = makeTempDirSync("git-commit-card-");
    execFileSync("git", ["init", "-q"], { cwd: root });
    mkdirSync(path.join(root, "app"));
    writeFileSync(path.join(root, "app/a.ts"), "1\n");
    writeFileSync(path.join(root, "beside.ts"), "1\n");
    expect((await filesOf(depsFor(path.join(root, "app")).deps)).map((f) => f.path)).toEqual([
      "a.ts"
    ]);
  });

  it("says so when the folder is no repository", async () => {
    const { deps } = depsFor(makeTempDirSync("git-commit-card-"));
    expect(await gitCommitFiles(deps)).toMatchObject({ success: false });
  });
});

describe("the drafted message", () => {
  it("is asked for from the named files, the earlier subjects and nothing secret", async () => {
    const { root, git, write } = repo({ "tint.ts": "cold\n", "other.ts": "1\n" });
    write("tint.ts", "warm\n");
    write("other.ts", "2\n");
    write(".env", "KEY=made-up-secret\n");
    const { deps, run } = depsFor(root, { ok: true, text: "```text\ntint: warm it up\n```" });

    expect(await draftCommitMessage(deps, { paths: ["tint.ts", ".env"] })).toEqual({
      success: true,
      message: "tint: warm it up"
    });
    const [input] = run.mock.calls[0]!;
    expect(input.coldToo).toBe(true);
    expect(input.brief).toContain("+warm");
    expect(input.brief).toContain("tint: first palette");
    expect(input.brief).not.toContain("other.ts");
    expect(input.brief).not.toContain("made-up-secret");
    expect(git("log", "--format=%s").trim()).toBe("tint: first palette");
  });

  it("keeps a long change within its budget and still shows the short one", async () => {
    const { root, write } = repo({ "long.txt": "x\n", "short.ts": "1\n" });
    write("long.txt", "a long line of filler text\n".repeat(20_000));
    write("short.ts", "the short change\n");
    const { deps, run } = depsFor(root);
    await draftCommitMessage(deps, { paths: ["long.txt", "short.ts"] });
    const { brief } = run.mock.calls[0]![0];
    expect(brief).toContain("+the short change");
    expect(brief.length).toBeLessThan(60_000);
  });

  it("asks again without the examples when the reply is the title of an earlier commit", async () => {
    const { root, write } = repo({ "tint.ts": "cold\n" });
    write("tint.ts", "warm\n");
    const { deps, run } = depsFor(root, { ok: true, text: "tint: first palette" });
    run.mockResolvedValueOnce({ ok: true, text: "tint: first palette\n\nA body." });
    run.mockResolvedValueOnce({ ok: true, text: "tint: warm it up" });
    expect(await draftCommitMessage(deps, { paths: ["tint.ts"] })).toEqual({
      success: true,
      message: "tint: warm it up"
    });
    expect(run.mock.calls[1]![0].brief).not.toContain("tint: first palette");
  });

  it("gives the reason when there is no draft", async () => {
    const { root, write } = repo({ "a.ts": "1\n" });
    const busy = depsFor(root, { ok: false, reason: "turn_running" });
    expect(await draftCommitMessage(busy.deps, { paths: ["a.ts"] })).toEqual({
      success: false,
      reason: "nothing_changed"
    });
    write("a.ts", "2\n");
    expect(await draftCommitMessage(busy.deps, { paths: ["a.ts"] })).toEqual({
      success: false,
      reason: "turn_running"
    });
  });
});

describe("the commit", () => {
  it("holds exactly the named files, both halves of a move included", async () => {
    const { root, git, write, committed } = repo({ "old.ts": "1\n", "other.ts": "1\n" });
    renameSync(path.join(root, "old.ts"), path.join(root, "new.ts"));
    write("other.ts", "2\n");
    const { deps, noteHistoryFact, refreshGitStrip } = depsFor(root);

    const result = await commitFilesForUser(deps, {
      paths: ["old.ts", "new.ts"],
      message: " tint: rename\n\nReason. "
    });

    expect(result).toEqual({ success: true, hash: git("rev-parse", "HEAD").trim() });
    expect(git("log", "-1", "--format=%B").trim()).toBe("tint: rename\n\nReason.");
    expect(committed()).toEqual(["new.ts", "old.ts"]);
    expect(git("status", "--short").trim()).toBe("M other.ts");
    expect(noteHistoryFact.mock.calls[0]![0]).toContain("tint: rename");
    expect(refreshGitStrip).toHaveBeenCalled();
  });

  it("leaves a running turn's history alone", async () => {
    const { root, write } = repo({ "a.ts": "1\n" });
    write("a.ts", "2\n");
    const { deps, noteHistoryFact, state } = depsFor(root);
    state.generating = true;
    expect((await commitFilesForUser(deps, { paths: ["a.ts"], message: "m" })).success).toBe(true);
    expect(noteHistoryFact).not.toHaveBeenCalled();
  });

  it("makes none without a message or a file, and passes a hook's own words on", async () => {
    const { root, git, write } = repo({ "a.ts": "1\n" });
    write("a.ts", "2\n");
    const { deps } = depsFor(root);
    expect((await commitFilesForUser(deps, { paths: ["a.ts"], message: " " })).success).toBe(false);
    expect((await commitFilesForUser(deps, { paths: [], message: "m" })).success).toBe(false);
    writeFileSync(
      path.join(root, ".git/hooks/pre-commit"),
      "#!/bin/sh\necho no tabs >&2\nexit 1\n",
      {
        mode: 0o755
      }
    );
    const refused = await commitFilesForUser(deps, { paths: ["a.ts"], message: "m" });
    expect(refused).toMatchObject({ success: false, error: expect.stringContaining("no tabs") });
    expect(refused).not.toMatchObject({ error: expect.stringContaining("Commit 1 of 1") });
    expect(git("log", "--format=%s").trim()).toBe("tint: first palette");
  });
});
