import { execFileSync } from "node:child_process";
import { access, mkdir, readFile, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";

import {
  discardWorkspaceGitFile,
  discardWorkspaceGitHunk,
  loadWorkspaceGitChanges
} from "./workspace-git-inspector.js";
import { validateHunkBody } from "./workspace-git-hunk.js";
import { makeTempDir } from "@mokun/core/test-support";

describe("discardWorkspaceGitHunk", () => {
  it("refuses a body that carries its own file header", async () => {
    const root = await makeTempDir("mokun-git-");
    const body =
      "@@ -1,1 +1,1 @@\n-a\n+b\ndiff --git a/../x b/../x\n--- a/../x\n+++ b/../x\n@@ -1 +1 @@\n-a\n+b\n";
    const result = await discardWorkspaceGitHunk(root, "a.txt", body);
    expect(result.success).toBe(false);
    expect(result.error).toContain("hunks only");
  });

  it("refuses an oversized body and applies a well-formed hunk", async () => {
    const root = await makeTempDir("mokun-git-");
    expect((await discardWorkspaceGitHunk(root, "a.txt", "x".repeat(2_000_000))).error).toContain(
      "too large"
    );
    expect(validateHunkBody("@@ -1,2 +1,2 @@\n ctx\n-old\n+new\n")).toBeNull();
    expect(validateHunkBody("@@ -1 +1 @@\n-old\n+new")).toBeNull();
    expect(validateHunkBody("@@ -1,3 +1,3 @@\n-old\n+new")).toContain("ends inside");
  });

  it.each([
    ["with its line break", "\n"],
    ["without one", ""]
  ])("takes back each listed hunk, sent %s", async (_name, end) => {
    const root = await makeTempDir("mokun-git-");
    const git = (...args: string[]) => execFileSync("git", args, { cwd: root });
    git("init", "-q");
    git("config", "user.email", "dev@example.invalid");
    git("config", "user.name", "Dev");
    const lines = Array.from({ length: 30 }, (_, index) => `line ${index + 1}`);
    const write = (list: string[]) => writeFile(path.join(root, "a.txt"), `${list.join("\n")}\n`);
    await write(lines);
    git("add", ".");
    git("-c", "commit.gpgsign=false", "commit", "-q", "-m", "add a");
    await write(["first", ...lines.slice(1), "last"]);

    for (const left of [2, 1]) {
      const changes = await loadWorkspaceGitChanges(root);
      const hunks = changes.success && "files" in changes ? changes.files[0]!.hunks : [];
      expect(hunks).toHaveLength(left);
      const body = [hunks[0]!.header, ...hunks[0]!.lines.map((line) => line.raw)].join("\n") + end;
      expect(await discardWorkspaceGitHunk(root, "a.txt", body)).toEqual({ success: true });
    }
    expect(await readFile(path.join(root, "a.txt"), "utf8")).toBe(`${lines.join("\n")}\n`);
  });
});

describe("discardWorkspaceGitFile", () => {
  it("refuses to delete untracked files outside the workspace", async () => {
    const workspaceRoot = await makeTempDir("mokun-git-");
    const outsideDir = await makeTempDir("mokun-outside-");
    const outsideFile = path.join(outsideDir, "secret.txt");
    await writeFile(outsideFile, "keep me", "utf8");

    const result = await discardWorkspaceGitFile(
      workspaceRoot,
      path.join("..", path.basename(outsideDir), "secret.txt"),
      true
    );

    expect(result.success).toBe(false);
    await expect(access(outsideFile)).resolves.toBeUndefined();
  });

  it("refuses to delete an untracked file reached through a symlink out of the workspace", async () => {
    const workspaceRoot = await makeTempDir("mokun-git-");
    const outsideDir = await makeTempDir("mokun-outside-");
    const outsideFile = path.join(outsideDir, "secret.txt");
    await writeFile(outsideFile, "keep me", "utf8");
    await symlink(outsideDir, path.join(workspaceRoot, "linked"));

    const result = await discardWorkspaceGitFile(workspaceRoot, "linked/secret.txt", true);

    expect(result.success).toBe(false);
    await expect(access(outsideFile)).resolves.toBeUndefined();
  });
});

function gitSync(cwd: string, ...args: string[]): void {
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], {
    cwd,
    stdio: "ignore"
  });
}

describe("loadWorkspaceGitChanges", () => {
  async function repoWithChanges(): Promise<string> {
    const repo = await makeTempDir("mokun-git-changes-");
    gitSync(repo, "init", "-q", "-b", "main");
    for (let i = 0; i < 8; i += 1) await writeFile(path.join(repo, `f${i}.txt`), "one\n", "utf8");
    gitSync(repo, "add", ".");
    gitSync(repo, "commit", "-q", "-m", "init");
    for (let i = 0; i < 8; i += 1) await writeFile(path.join(repo, `f${i}.txt`), "two\n", "utf8");
    await writeFile(path.join(repo, "new.txt"), "fresh\n", "utf8");
    return repo;
  }

  it("answers every changed file in status order with its patch and a revision", async () => {
    const repo = await repoWithChanges();
    const result = await loadWorkspaceGitChanges(repo);
    if (!result.success || "unchanged" in result) throw new Error("expected a full answer");
    expect(result.files.map((file) => file.path)).toEqual([
      "f0.txt",
      "f1.txt",
      "f2.txt",
      "f3.txt",
      "f4.txt",
      "f5.txt",
      "f6.txt",
      "f7.txt",
      "new.txt"
    ]);
    expect(result.files[0]?.patch).toContain("+two");
    expect(result.files[0]).toMatchObject({ insertions: 1, deletions: 1, isUntracked: false });
    expect(result.files[8]).toMatchObject({ insertions: 1, isUntracked: true });
    expect(result.revision).toMatch(/^[0-9a-f]{64}$/);
  });

  it("answers unchanged without patches while the tree is the same", async () => {
    const repo = await repoWithChanges();
    const first = await loadWorkspaceGitChanges(repo);
    if (!first.success) throw new Error("expected success");
    const second = await loadWorkspaceGitChanges(repo, first.revision);
    expect(second).toEqual({
      success: true,
      repo: true,
      unchanged: true,
      revision: first.revision
    });
  });

  it("answers in full again after an edit that keeps the line counts", async () => {
    const repo = await repoWithChanges();
    const first = await loadWorkspaceGitChanges(repo);
    if (!first.success) throw new Error("expected success");
    await writeFile(path.join(repo, "f3.txt"), "twoo\n", "utf8");
    const second = await loadWorkspaceGitChanges(repo, first.revision);
    if (!second.success || "unchanged" in second) throw new Error("expected a full answer");
    expect(second.revision).not.toBe(first.revision);
    expect(second.files.find((file) => file.path === "f3.txt")?.patch).toContain("+twoo");
  });
});

describe("loadWorkspaceGitChanges with awkward paths", () => {
  async function awkwardRepo(): Promise<string> {
    const repo = await makeTempDir("mokun-git-awkward-");
    gitSync(repo, "init", "-q", "-b", "main");
    await writeFile(path.join(repo, "tracked doc.md"), "one\n", "utf8");
    await writeFile(path.join(repo, "Größe.txt"), "one\n", "utf8");
    gitSync(repo, "add", ".");
    gitSync(repo, "commit", "-q", "-m", "init");
    return repo;
  }

  it("reports names with spaces and non-ASCII letters verbatim, with patches and counts", async () => {
    const repo = await awkwardRepo();
    await writeFile(path.join(repo, "tracked doc.md"), "two\n", "utf8");
    await writeFile(path.join(repo, "Größe.txt"), "two\nthree\n", "utf8");
    await writeFile(path.join(repo, "a b.md"), "fresh\n", "utf8");
    await writeFile(path.join(repo, "Grüße.md"), "neu\n", "utf8");
    const result = await loadWorkspaceGitChanges(repo);
    if (!result.success || "unchanged" in result) throw new Error("expected a full answer");
    const byPath = new Map(result.files.map((file) => [file.path, file]));
    expect([...byPath.keys()].sort()).toEqual(
      ["Größe.txt", "Grüße.md", "a b.md", "tracked doc.md"].sort()
    );
    expect(byPath.get("tracked doc.md")).toMatchObject({ insertions: 1, deletions: 1 });
    expect(byPath.get("tracked doc.md")?.patch).toContain("+two");
    expect(byPath.get("Größe.txt")).toMatchObject({ insertions: 2, deletions: 1 });
    expect(byPath.get("a b.md")?.patch).toContain("+fresh");
    expect(byPath.get("Grüße.md")?.patch).toContain("+neu");
  });

  it("sees an in-place edit of an untracked file inside a new directory", async () => {
    const repo = await awkwardRepo();
    await mkdir(path.join(repo, "notes dir"));
    await writeFile(path.join(repo, "notes dir", "Grüße.md"), "aaaa\n", "utf8");
    const first = await loadWorkspaceGitChanges(repo);
    if (!first.success || "unchanged" in first) throw new Error("expected a full answer");
    expect(first.files.map((file) => file.path)).toEqual(["notes dir/Grüße.md"]);
    await writeFile(path.join(repo, "notes dir", "Grüße.md"), "bbbb\n", "utf8");
    const second = await loadWorkspaceGitChanges(repo, first.revision);
    if (!second.success || "unchanged" in second) throw new Error("expected a full answer");
    expect(second.revision).not.toBe(first.revision);
  });

  it("names renames by their new path, and lists a subfolder's own files from there", async () => {
    const repo = await awkwardRepo();
    gitSync(repo, "mv", "tracked doc.md", "renamed doc.md");
    await mkdir(path.join(repo, "sub"));
    await writeFile(path.join(repo, "sub", "inner.txt"), "x\n", "utf8");
    const pathsIn = async (folder: string) => {
      const result = await loadWorkspaceGitChanges(folder);
      if (!result.success || "unchanged" in result) throw new Error("expected a full answer");
      return result.files.map((file) => file.path);
    };
    expect(await pathsIn(repo)).toContain("renamed doc.md");
    expect(await pathsIn(path.join(repo, "sub"))).toEqual(["inner.txt"]);
  });
});

describe("discardWorkspaceGitFile directories", () => {
  async function repoWithDirs(): Promise<string> {
    const repo = await makeTempDir("mokun-git-discard-");
    gitSync(repo, "init", "-q", "-b", "main");
    await mkdir(path.join(repo, "src"));
    await writeFile(path.join(repo, "src", "a.ts"), "x\n", "utf8");
    gitSync(repo, "add", ".");
    gitSync(repo, "commit", "-q", "-m", "init");
    return repo;
  }

  it("removes an untracked directory with its contents", async () => {
    const repo = await repoWithDirs();
    await mkdir(path.join(repo, "scratch", "deep"), { recursive: true });
    await writeFile(path.join(repo, "scratch", "deep", "n.txt"), "n\n", "utf8");
    const result = await discardWorkspaceGitFile(repo, "scratch", true);
    expect(result).toEqual({ success: true });
    await expect(access(path.join(repo, "scratch"))).rejects.toThrow();
  });

  it("refuses a directory that holds tracked files, the root and .git", async () => {
    const repo = await repoWithDirs();
    for (const target of ["src", ".", ".git"]) {
      const result = await discardWorkspaceGitFile(repo, target, true);
      expect(result.success).toBe(false);
    }
    await expect(access(path.join(repo, "src", "a.ts"))).resolves.toBeUndefined();
    await expect(access(path.join(repo, ".git"))).resolves.toBeUndefined();
  });
});

describe("repo verdict", () => {
  async function repoWithEdit(): Promise<string> {
    const repo = await makeTempDir("mokun-git-target-");
    gitSync(repo, "init", "-q", "-b", "main");
    await writeFile(path.join(repo, "a.txt"), "one\n", "utf8");
    gitSync(repo, "add", ".");
    gitSync(repo, "commit", "-q", "-m", "init");
    await writeFile(path.join(repo, "a.txt"), "two\n", "utf8");
    return repo;
  }

  it("answers repo:false with no files for a folder outside any work tree", async () => {
    const plain = await makeTempDir("mokun-no-repo-");
    expect(await loadWorkspaceGitChanges(plain)).toEqual({
      success: true,
      repo: false,
      files: [],
      revision: ""
    });
  });

  it("marks a repository answer repo:true", async () => {
    const repo = await repoWithEdit();
    expect(await loadWorkspaceGitChanges(repo)).toMatchObject({ success: true, repo: true });
  });

  it("discards a file edit", async () => {
    const repo = await repoWithEdit();
    const result = await discardWorkspaceGitFile(repo, "a.txt", false);
    expect(result).toEqual({ success: true });
    await expect(readFile(path.join(repo, "a.txt"), "utf8")).resolves.toBe("one\n");
  });
});

describe("loadWorkspaceGitChanges", () => {
  it("joins a poll that arrives while the same load runs", async () => {
    const repo = await makeTempDir("mokun-untracked-join-");
    gitSync(repo, "init", "-q", "-b", "main");
    await writeFile(path.join(repo, "a.txt"), "x\n", "utf8");
    const first = loadWorkspaceGitChanges(repo);
    const second = loadWorkspaceGitChanges(repo);
    expect(second).toBe(first);
    await first;
    const third = loadWorkspaceGitChanges(repo);
    expect(third).not.toBe(first);
    await third;
  });
});

describe("loadWorkspaceGitChanges before the first commit", () => {
  it("compares staged files with the empty tree instead of failing", async () => {
    const root = await makeTempDir("mokun-git-");
    execFileSync("git", ["init", "-q"], { cwd: root });
    await writeFile(path.join(root, "staged.txt"), "one\ntwo\n", "utf8");
    await writeFile(path.join(root, "new.txt"), "three\n", "utf8");
    execFileSync("git", ["add", "staged.txt"], { cwd: root });

    const changes = await loadWorkspaceGitChanges(root);

    if (!changes.success || !changes.repo || !("files" in changes)) throw new Error("no changes");
    const staged = changes.files.find((file) => file.path === "staged.txt");
    expect(staged?.insertions).toBe(2);
    expect(staged?.patch).toContain("+two");
    expect(changes.files.map((file) => file.path).sort()).toEqual(["new.txt", "staged.txt"]);
  });
});
