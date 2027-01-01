import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CheckpointManager } from "../checkpoints/checkpoint-manager.js";
import {
  resetShellSandboxRuntimeConfig,
  setShellSandboxRuntimeConfig
} from "../sandbox/sandbox-runtime-config.js";
import type { IpcServerDeps } from "./ipc-server-deps.js";
import {
  commitFilesForUser,
  draftCommitMessage,
  gitCommitFiles,
  gitCommitHunks
} from "./processors/git-commit-actions.js";

// The Linux sandbox has a /tmp of its own with only the workspace in it; these tests are about the commit.
beforeEach(() => setShellSandboxRuntimeConfig({ mode: "off" }));
afterEach(() => resetShellSandboxRuntimeConfig());

const LINES = Array.from({ length: 30 }, (_, index) => `line ${index + 1}`);

/** The file with some of its lines replaced, by line number. */
function withLines(changes: Record<number, string>): string {
  return LINES.map((line, index) => changes[index + 1] ?? line).join("\n") + "\n";
}

function repo() {
  const root = makeTempDirSync("git-commit-parts-");
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
  const write = (name: string, text: string) => writeFileSync(path.join(root, name), text);
  git("init", "-q");
  git("config", "user.email", "dev@example.invalid");
  git("config", "user.name", "Dev");
  git("config", "commit.gpgsign", "false");
  write("tide.ts", withLines({}));
  write("b.ts", "1\n");
  write("c.ts", "1\n");
  write(".gitignore", ".mokun\n");
  git("add", ".");
  git("commit", "-q", "-m", "tide: first table");
  const run = vi.fn(async (_input: { brief: string }) => ({ ok: true, text: "tide: fix" }));
  const noteHistoryFact = vi.fn((_content: string) => true);
  const deps = {
    store: { getState: () => ({ generating: false }) },
    agentController: { workspaceRoot: root, warmSideCallLane: () => ({ run, noteHistoryFact }) }
  } as unknown as IpcServerDeps;
  const hunks = async () => {
    const found = await gitCommitHunks(deps, { path: "tide.ts" });
    if (!found.success) throw new Error(found.error);
    return found.hunks;
  };
  const read = (name: string) => readFileSync(path.join(root, name), "utf8");
  return { root, git, write, read, deps, run, noteHistoryFact, hunks };
}

describe("a commit of single hunks", () => {
  it("takes the chosen ones and leaves the rest in the file, and other staged work staged", async () => {
    const { root, git, write, read, deps, hunks, noteHistoryFact } = repo();
    const now = withLines({ 2: "TWO", 15: "FIFTEEN", 28: "TWENTY-EIGHT" });
    write("tide.ts", now);
    write("b.ts", "2\n");
    write("c.ts", "2\n");
    write("new.ts", "new\n");
    git("add", "c.ts");
    const offered = await hunks();
    expect(offered).toHaveLength(3);
    const result = await commitFilesForUser(deps, {
      paths: ["tide.ts", "b.ts", "new.ts"],
      message: "tide: two places",
      parts: [{ path: "tide.ts", hunks: [offered[0]!.id, offered[2]!.id] }]
    });
    expect(result).toEqual({ success: true, hash: git("rev-parse", "HEAD").trim() });
    expect(git("show", "HEAD:tide.ts")).toBe(withLines({ 2: "TWO", 28: "TWENTY-EIGHT" }));
    expect(git("show", "HEAD:b.ts")).toBe("2\n");
    expect(read("tide.ts")).toBe(now);
    expect(git("status", "--short", "-uall").split("\n").filter(Boolean)).toEqual([
      "M  c.ts",
      " M tide.ts"
    ]);
    expect((await hunks()).map((hunk) => hunk.id)).toHaveLength(1);
    expect(noteHistoryFact.mock.calls[0]![0]).toContain("Of tide.ts only some changes went in");
    expect(readdirSync(path.join(root, ".git")).filter((f) => f.startsWith("mokun-"))).toEqual([]);
  });

  it("finds a hunk again after lines moved, and refuses one that is gone", async () => {
    const { git, write, deps, hunks } = repo();
    write("tide.ts", withLines({ 15: "FIFTEEN" }));
    const [chosen] = await hunks();
    const commit = () =>
      commitFilesForUser(deps, {
        paths: ["tide.ts"],
        message: "tide: fifteen",
        parts: [{ path: "tide.ts", hunks: [chosen!.id] }]
      });
    write("tide.ts", withLines({ 2: "TWO\nAND MORE", 15: "other" }));
    expect(await commit()).toMatchObject({
      success: false,
      error: expect.stringContaining("changed meanwhile")
    });
    expect(git("log", "--format=%s").trim()).toBe("tide: first table");
    write("tide.ts", withLines({ 2: "TWO\nAND MORE", 15: "FIFTEEN" }));
    expect(await commit()).toMatchObject({ success: true });
    expect(git("show", "HEAD:tide.ts")).toBe(withLines({ 15: "FIFTEEN" }));
  });

  it("makes no commit when a hook refuses, and leaves what was staged", async () => {
    const { root, git, write, deps, hunks } = repo();
    write("tide.ts", withLines({ 2: "TWO", 28: "x" }));
    write("c.ts", "2\n");
    git("add", "c.ts");
    const hook = path.join(root, ".git/hooks/pre-commit");
    writeFileSync(hook, "#!/bin/sh\necho no >&2\nexit 1\n");
    chmodSync(hook, 0o755);
    const [first] = await hunks();
    const refused = await commitFilesForUser(deps, {
      paths: ["tide.ts"],
      message: "m",
      parts: [{ path: "tide.ts", hunks: [first!.id] }]
    });
    expect(refused).toMatchObject({ success: false, error: expect.stringContaining("no") });
    expect(git("status", "--short").split("\n").filter(Boolean)).toEqual(["M  c.ts", " M tide.ts"]);
    expect(existsSync(path.join(root, ".git/index.lock"))).toBe(false);
  });

  it("keeps line endings and a missing last line break as they are", async () => {
    const { git, write, deps, hunks } = repo();
    const dos = withLines({}).replaceAll("\n", "\r\n");
    write("tide.ts", dos);
    git("commit", "-q", "-am", "dos");
    write("tide.ts", dos.replace("line 2\r\n", "TWO\r\n").replace(/line 30\r\n$/, "end"));
    const offered = await hunks();
    await commitFilesForUser(deps, {
      paths: ["tide.ts"],
      message: "end",
      parts: [{ path: "tide.ts", hunks: [offered[1]!.id] }]
    });
    expect(git("show", "HEAD:tide.ts")).toBe(dos.replace(/line 30\r\n$/, "end"));
  });

  it("starts a file somebody else changed too with the chat's hunks alone", async () => {
    const { root, write, deps, hunks, run } = repo();
    write("tide.ts", withLines({ 2: "somebody else" }));
    const checkpointManager = new CheckpointManager(root, "chat-1");
    checkpointManager.beginRun("fix the table");
    checkpointManager.recordBeforeWrite("tide.ts");
    write("tide.ts", withLines({ 2: "somebody else", 28: "the chat" }));
    checkpointManager.recordAfterWrite("tide.ts");
    Object.assign(deps, { checkpointManager });
    const offered = await hunks();
    expect(offered.map((hunk) => hunk.otherChanges ?? false)).toEqual([true, false]);
    const listed = await gitCommitFiles(deps);
    if (!listed.success) throw new Error(listed.error);
    expect(listed.files[0]).toMatchObject({
      path: "tide.ts",
      included: false,
      otherChanges: true,
      divisible: true,
      chatHunks: [offered[1]!.id]
    });
    await draftCommitMessage(deps, {
      paths: ["tide.ts"],
      parts: [{ path: "tide.ts", hunks: [offered[1]!.id] }]
    });
    const { brief } = run.mock.calls[0]![0];
    expect(brief).toContain("+the chat");
    expect(brief).toContain("tide.ts +1 -1");
    expect(brief).not.toContain("somebody else");
  });

  it("takes a file whole once nothing of somebody else is left in it", async () => {
    const { root, write, deps } = repo();
    write("tide.ts", withLines({ 2: "somebody else" }));
    const checkpointManager = new CheckpointManager(root, "chat-1");
    checkpointManager.beginRun("fix the table");
    checkpointManager.recordBeforeWrite("tide.ts");
    write("tide.ts", withLines({ 28: "the chat" }));
    checkpointManager.recordAfterWrite("tide.ts");
    Object.assign(deps, { checkpointManager });
    const listed = await gitCommitFiles(deps);
    if (!listed.success) throw new Error(listed.error);
    expect(listed.files[0]).toMatchObject({ path: "tide.ts", included: true });
    expect(listed.files[0]).not.toHaveProperty("otherChanges");
    expect(listed.files[0]).not.toHaveProperty("chatHunks");
  });
});
