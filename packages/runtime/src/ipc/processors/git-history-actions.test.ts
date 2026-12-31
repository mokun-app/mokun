import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it, vi } from "vitest";

import type { IpcServerDeps } from "../ipc-server-deps.js";
import { splitPatches, type GitHistoryCommit } from "../workspace-git-history.js";
import { gitHistory, gitHistoryCommit, revertCommitForUser } from "./git-history-actions.js";

function repo() {
  const root = makeTempDirSync("git-history-");
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: "pipe" }).trim();
  const write = (name: string, text: string) => writeFileSync(path.join(root, name), text);
  git("init", "-q", "-b", "main");
  git("config", "user.email", "dev@example.invalid");
  git("config", "user.name", "Dev");
  git("config", "commit.gpgsign", "false");
  const commit = (title: string, files: Record<string, string>, author = "Dev") => {
    for (const [name, text] of Object.entries(files)) write(name, text);
    git("add", ".");
    git(
      "commit",
      "-q",
      "-m",
      title,
      `--author=${author} <${author.toLowerCase()}@example.invalid>`
    );
    return git("rev-parse", "HEAD");
  };
  const state = { generating: false };
  const noteHistoryFact = vi.fn((_content: string) => true);
  const deps = {
    store: { getState: () => state },
    agentController: { workspaceRoot: root, warmSideCallLane: () => ({ noteHistoryFact }) },
    refreshGitStrip: vi.fn()
  } as unknown as IpcServerDeps;
  const list = async (params?: unknown): Promise<GitHistoryCommit[]> => {
    const result = await gitHistory(deps, params);
    if (!result.success) throw new Error(result.error);
    return result.commits;
  };
  const read = (name: string) => readFileSync(path.join(root, name), "utf8");
  return { root, git, write, commit, deps, list, read, state, noteHistoryFact };
}

describe("the commits of a branch", () => {
  it("lists them newest first and marks what no remote has", async () => {
    const { git, commit, list } = repo();
    commit("tint: first palette", { "a.ts": "1\n" });
    const pushed = commit("tint: warm it up", { "a.ts": "2\n" }, "Mira");
    expect((await list()).map((entry) => entry.unpushed)).toEqual([false, false]);
    git("update-ref", "refs/remotes/origin/main", pushed);
    commit("läuft — “quoted”", { "a.ts": "3\n" });
    expect(await list()).toMatchObject([
      { title: "läuft — “quoted”", author: "Dev", unpushed: true },
      { id: pushed, shortId: pushed.slice(0, 7), author: "Mira", unpushed: false },
      { title: "tint: first palette", unpushed: false }
    ]);
  });

  it("finds a title, a name and the start of an id", async () => {
    const { commit, list } = repo();
    const first = commit("Palette for maps", { "a.ts": "1\n" });
    const second = commit("Warm it up", { "a.ts": "2\n" }, "Mira");
    expect((await list({ query: "PALETTE" })).map((entry) => entry.id)).toEqual([first]);
    expect((await list({ query: "mir" })).map((entry) => entry.id)).toEqual([second]);
    expect((await list({ query: first.slice(0, 8) })).map((entry) => entry.id)).toEqual([first]);
    expect(await list({ query: "nowhere" })).toEqual([]);
  });

  it("goes on after the first page", async () => {
    const { git, commit, deps, list } = repo();
    commit("first", { "a.ts": "1\n" });
    const tree = git("rev-parse", "HEAD^{tree}");
    let tip = git("rev-parse", "HEAD");
    for (let i = 0; i < 100; i += 1) tip = git("commit-tree", tree, "-p", tip, "-m", `step ${i}`);
    git("update-ref", "HEAD", tip);
    expect(await gitHistory(deps, {})).toMatchObject({ more: true });
    expect(await gitHistory(deps, { skip: 100 })).toMatchObject({ more: false });
    expect((await list({ skip: 100 })).map((entry) => entry.title)).toEqual(["first"]);
  });

  it("tells an empty repository from a folder without one", async () => {
    const { deps } = repo();
    expect(await gitHistory(deps, {})).toMatchObject({ repo: true, commits: [] });
    const plain = {
      agentController: { workspaceRoot: makeTempDirSync("no-repo-") }
    } as unknown as IpcServerDeps;
    expect(await gitHistory(plain, {})).toMatchObject({ repo: false, commits: [] });
  });
});

describe("one commit", () => {
  it("gives each file its own patch, also in the first commit and for odd names", async () => {
    const { commit, deps } = repo();
    const first = commit("first", { "a b.ts": "1\n", "ü.md": "diff --git a/x b/x\n" });
    const detail = await gitHistoryCommit(deps, { id: first });
    if (!detail.success) throw new Error(detail.error);
    expect(detail.files).toMatchObject([
      { path: "a b.ts", status: "A", insertions: 1, deletions: 0 },
      { path: "ü.md", status: "A", insertions: 1 }
    ]);
    expect(detail.files[1]!.patch).toContain("+diff --git a/x b/x");
    expect(detail.about).toContain(`Commit ${first}`);
    expect(detail.about).toContain("A a b.ts +1 -0");
  });

  it("shows what a merge brought in", async () => {
    const { git, commit, deps } = repo();
    commit("first", { "a.ts": "1\n" });
    git("checkout", "-q", "-b", "side");
    commit("side", { "b.ts": "1\n" });
    git("checkout", "-q", "main");
    commit("main goes on", { "c.ts": "1\n" });
    git("merge", "-q", "--no-ff", "-m", "merge side", "side");
    const detail = await gitHistoryCommit(deps, { id: git("rev-parse", "HEAD") });
    expect(detail).toMatchObject({ success: true, files: [{ path: "b.ts" }] });
  });

  it("names a file too large to show", async () => {
    const { commit, deps } = repo();
    const id = commit("big", { "a.txt": "line\n".repeat(100_000), "b.ts": "1\n" });
    const detail = await gitHistoryCommit(deps, { id });
    expect(detail).toMatchObject({
      files: [
        { path: "a.txt", patch: "", tooLarge: true, insertions: 100_000 },
        { path: "b.ts", insertions: 1 }
      ]
    });
  });

  it("takes only a commit id", async () => {
    const { commit, deps } = repo();
    commit("first", { "a.ts": "1\n" });
    for (const id of ["HEAD", "--output=x", "", undefined]) {
      expect(await gitHistoryCommit(deps, { id })).toMatchObject({ success: false });
    }
  });

  it("splits a patch only where a file begins", () => {
    expect(splitPatches("diff --git a/x b/x\n@@ -1 +1 @@\n-diff --git a b\n")).toHaveLength(1);
  });
});

describe("undoing a commit", () => {
  it("makes a new commit that takes it back and tells the chat", async () => {
    const { git, commit, deps, read, noteHistoryFact } = repo();
    commit("first", { "a.ts": "1\n" });
    const id = commit("second", { "a.ts": "2\n" });
    commit("third", { "b.ts": "1\n" });
    const result = await revertCommitForUser(deps, { id });
    expect(result).toEqual({ success: true, hash: git("rev-parse", "HEAD") });
    expect(read("a.ts")).toBe("1\n");
    expect(read("b.ts")).toBe("1\n");
    expect(git("rev-list", "--count", "HEAD")).toBe("4");
    expect(noteHistoryFact.mock.calls[0]![0]).toContain(id.slice(0, 10));
  });

  it("leaves everything as it was when later commits changed the same lines", async () => {
    const { git, commit, write, deps, read } = repo();
    commit("first", { "a.ts": "1\n", "note.md": "x\n" });
    const id = commit("second", { "a.ts": "2\n" });
    const head = commit("third", { "a.ts": "3\n" });
    write("note.md", "mine\n");
    expect(await revertCommitForUser(deps, { id })).toMatchObject({
      reason: "conflict",
      files: ["a.ts"]
    });
    expect(git("rev-parse", "HEAD")).toBe(head);
    expect(read("a.ts")).toBe("3\n");
    expect(read("note.md")).toBe("mine\n");
    expect(git("status", "--short")).toBe("M note.md");
  });

  it("does not touch uncommitted or staged work in its way", async () => {
    const { git, commit, write, deps, read } = repo();
    commit("first", { "a.ts": "1\n" });
    const id = commit("second", { "a.ts": "2\n" });
    write("a.ts", "mine\n");
    expect(await revertCommitForUser(deps, { id })).toMatchObject({ reason: "local_changes" });
    git("add", "a.ts");
    expect(await revertCommitForUser(deps, { id })).toMatchObject({ reason: "local_changes" });
    expect(read("a.ts")).toBe("mine\n");
  });

  it("says when nothing of it is left", async () => {
    const { git, commit, deps } = repo();
    commit("first", { "a.ts": "1\n" });
    const id = commit("second", { "a.ts": "2\n" });
    await revertCommitForUser(deps, { id });
    expect(await revertCommitForUser(deps, { id })).toMatchObject({ reason: "nothing_left" });
    expect(git("status", "--short")).toBe("");
  });

  it("does not end a merge the user has open", async () => {
    const { git, commit, deps } = repo();
    commit("first", { "a.ts": "1\n" });
    git("checkout", "-q", "-b", "side");
    commit("side", { "a.ts": "2\n" });
    git("checkout", "-q", "main");
    const id = commit("main", { "a.ts": "3\n" });
    expect(() => git("merge", "side")).toThrow();
    expect(await revertCommitForUser(deps, { id })).toMatchObject({ reason: "unfinished" });
    expect(git("rev-parse", "MERGE_HEAD")).not.toBe("");
  });

  it("waits for a running turn, and refuses a commit of another branch", async () => {
    const { git, commit, deps, state } = repo();
    const base = commit("first", { "a.ts": "1\n" });
    git("checkout", "-q", "-b", "side");
    const id = commit("side", { "b.ts": "2\n" });
    git("checkout", "-q", "main");
    expect(await revertCommitForUser(deps, { id })).toMatchObject({ reason: "not_on_branch" });
    state.generating = true;
    expect(await revertCommitForUser(deps, { id: base })).toMatchObject({ reason: "running" });
  });

  it("undoes a merge against the branch it went into", async () => {
    const { git, commit, deps } = repo();
    commit("first", { "a.ts": "1\n" });
    git("checkout", "-q", "-b", "side");
    commit("side", { "b.ts": "1\n" });
    git("checkout", "-q", "main");
    git("merge", "-q", "--no-ff", "-m", "merge side", "side");
    const result = await revertCommitForUser(deps, { id: git("rev-parse", "HEAD") });
    expect(result).toMatchObject({ success: true });
    expect(git("ls-files")).toBe("a.ts");
  });
});
