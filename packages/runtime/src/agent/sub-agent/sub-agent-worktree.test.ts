import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync,
  linkSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { listKeptWorktrees } from "./sub-agent-kept-worktrees.js";
import {
  createSubAgentWorktree,
  keepSubAgentWorktree,
  removeSubAgentWorktree,
  sweepSubAgentWorktrees,
  type SubAgentWorktree
} from "./sub-agent-worktree.js";
import { subAgentWorktreeHomes } from "../../tools/session-worktree-homes.js";
import { formatSubAgentMerge, mergeSubAgentWorktree } from "./sub-agent-worktree-merge.js";

function repo(): string {
  const root = makeTempDirSync("mokun-subagent-wt-");
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, stdio: "pipe" });
  git("init", "-q");
  git("config", "user.name", "t");
  git("config", "user.email", "t@t");
  writeFileSync(path.join(root, "a.txt"), "committed\n");
  writeFileSync(path.join(root, "b.txt"), "b\n");
  writeFileSync(path.join(root, ".gitignore"), "node_modules/\n*.local\nbuild/\n");
  git("add", "-A");
  git("commit", "-q", "-m", "init");
  return root;
}

const branches = (root: string): string[] =>
  execFileSync("git", ["branch", "--format=%(refname:short)"], { cwd: root })
    .toString()
    .split("\n")
    .filter(Boolean);

const read = (root: string, rel: string) => readFileSync(path.join(root, rel), "utf8");

async function worktreeOf(root: string): Promise<SubAgentWorktree> {
  const created = await createSubAgentWorktree(root, "agent-123");
  if ("skipped" in created) throw new Error(created.skipped);
  return created;
}

describe("sub-agent worktree", () => {
  it("starts from the parent's uncommitted state and links dependency folders", async () => {
    const root = repo();
    writeFileSync(path.join(root, "a.txt"), "parent edit\n");
    writeFileSync(path.join(root, "new.txt"), "untracked\n");
    mkdirSync(path.join(root, "node_modules", "dep"), { recursive: true });

    const wt = await worktreeOf(root);
    expect(read(wt.root, "a.txt")).toBe("parent edit\n");
    expect(read(wt.root, "new.txt")).toBe("untracked\n");
    expect(existsSync(path.join(wt.root, "node_modules", "dep"))).toBe(true);
    await removeSubAgentWorktree(wt);
    expect(existsSync(wt.root)).toBe(false);
  });

  it("merges the agent's changes through the checkpoint hook and keeps parent edits", async () => {
    const root = repo();
    const wt = await worktreeOf(root);
    writeFileSync(path.join(wt.root, "a.txt"), "agent edit\n");
    writeFileSync(path.join(wt.root, "b.txt"), "agent b\n");
    writeFileSync(path.join(wt.root, "created.txt"), "made by agent\n");
    // The parent touched b.txt while the agent worked.
    writeFileSync(path.join(root, "b.txt"), "parent b\n");

    const snapshots: string[] = [];
    const merge = await mergeSubAgentWorktree(wt, {
      recordBeforeWrite: (rel) => {
        snapshots.push(rel);
        return { status: "captured" };
      }
    });

    expect(merge.applied.sort()).toEqual(["a.txt", "created.txt"]);
    expect(snapshots.sort()).toEqual(["a.txt", "created.txt"]);
    expect(read(root, "a.txt")).toBe("agent edit\n");
    expect(read(root, "created.txt")).toBe("made by agent\n");
    expect(read(root, "b.txt")).toBe("parent b\n");
    expect(merge.conflicts.map((c) => c.path)).toEqual(["b.txt"]);
    expect(formatSubAgentMerge(merge)).toContain("b.txt");
    await removeSubAgentWorktree(wt);
  });

  it("does not write a file whose undo snapshot failed", async () => {
    const root = repo();
    const wt = await worktreeOf(root);
    writeFileSync(path.join(wt.root, "a.txt"), "agent edit\n");
    const merge = await mergeSubAgentWorktree(wt, {
      recordBeforeWrite: () => ({ status: "failed" })
    });
    expect(merge.applied).toEqual([]);
    expect(merge.conflicts[0]?.reason).toBe("checkpoint");
    expect(read(root, "a.txt")).toBe("committed\n");
    await removeSubAgentWorktree(wt);
  });

  it("reports a worktree git can no longer read instead of throwing", async () => {
    const root = repo();
    const wt = await worktreeOf(root);
    rmSync(wt.root, { recursive: true, force: true });

    const merge = await mergeSubAgentWorktree(wt, {});

    expect(merge.applied).toEqual([]);
    expect(merge.conflicts.map((c) => c.reason)).toEqual(["error"]);
    await removeSubAgentWorktree(wt);
  });

  it("gives two creates for the same agent id distinct roots and keeps the first intact", async () => {
    const root = repo();
    const first = await worktreeOf(root);
    writeFileSync(path.join(first.root, "a.txt"), "unmerged agent version\n");

    const second = await worktreeOf(root);

    expect(second.root).not.toBe(first.root);
    expect(second.branch).not.toBe(first.branch);
    expect(read(first.root, "a.txt")).toBe("unmerged agent version\n");
    expect(branches(root)).toEqual(expect.arrayContaining([first.branch, second.branch]));
    await removeSubAgentWorktree(second);
    expect(read(first.root, "a.txt")).toBe("unmerged agent version\n");
    await removeSubAgentWorktree(first);
  });

  it.skipIf(process.getuid?.() === 0)(
    "leaves no worktree or branch behind when creation fails after the worktree was added",
    async () => {
      const root = repo();
      const unreadable = path.join(root, "unreadable.txt");
      writeFileSync(unreadable, "parent only\n");
      chmodSync(unreadable, 0o000);
      try {
        await expect(createSubAgentWorktree(root, "agent-123")).rejects.toThrow();
      } finally {
        chmodSync(unreadable, 0o644);
      }
      expect(
        execFileSync("git", ["worktree", "list", "--porcelain"], { cwd: root }).toString()
      ).not.toContain("/subagent-");
      expect(branches(root).filter((name) => name.startsWith("mokun/subagent-"))).toEqual([]);
      const [home] = subAgentWorktreeHomes(root);
      expect(readdirSync(home!)).toEqual([]);
      expect(existsSync(path.join(root, ".mokun"))).toBe(false);
    }
  );

  it("skips a workspace that is not a git repository", async () => {
    const plain = makeTempDirSync("mokun-subagent-plain-");
    expect(await createSubAgentWorktree(plain, "x")).toEqual({
      skipped: "the workspace is not a git repository"
    });
  });

  it("never dereferences a symlink that points outside the workspace", async () => {
    const root = repo();
    const outside = makeTempDirSync("mokun-subagent-secret-");
    const secret = path.join(outside, "id_rsa");
    writeFileSync(secret, "PRIVATE KEY\n");
    // An untracked parent link is mirrored as a link, never as the target's bytes.
    symlinkSync(secret, path.join(root, "mirrored.txt"));
    const wt = await worktreeOf(root);
    expect(readlinkSync(path.join(wt.root, "mirrored.txt"))).toBe(secret);
    symlinkSync(secret, path.join(wt.root, "leak.txt"));
    symlinkSync("../../../../..", path.join(wt.root, "up"));
    symlinkSync("a.txt", path.join(wt.root, "alias.txt"));

    const merge = await mergeSubAgentWorktree(wt, {});

    expect(existsSync(path.join(root, "leak.txt"))).toBe(false);
    expect(existsSync(path.join(root, "up"))).toBe(false);
    expect(merge.conflicts.map((c) => [c.path, c.reason]).sort()).toEqual([
      ["leak.txt", "unsafe-link"],
      ["up", "unsafe-link"]
    ]);
    // A link that stays inside the workspace merges as a link, not as content.
    expect(merge.applied).toEqual(["alias.txt"]);
    expect(lstatSync(path.join(root, "alias.txt")).isSymbolicLink()).toBe(true);
    expect(readlinkSync(path.join(root, "alias.txt"))).toBe("a.txt");
    expect(formatSubAgentMerge(merge)).toContain("leak.txt");
    expect(JSON.stringify(merge)).not.toContain("PRIVATE KEY");
    await removeSubAgentWorktree(wt);
  });

  it("does not write through a symlinked parent directory that leaves the workspace", async () => {
    const root = repo();
    const outside = makeTempDirSync("mokun-subagent-out-");
    const wt = await worktreeOf(root);
    // The parent replaced a folder with a link outside after the spawn.
    mkdirSync(path.join(wt.root, "docs"), { recursive: true });
    writeFileSync(path.join(wt.root, "docs", "x.md"), "agent\n");
    symlinkSync(outside, path.join(root, "docs"));

    const merge = await mergeSubAgentWorktree(wt, {});
    expect(existsSync(path.join(outside, "x.md"))).toBe(false);
    expect(merge.conflicts.map((c) => [c.path, c.reason])).toEqual([["docs/x.md", "unsafe-link"]]);
    await removeSubAgentWorktree(wt);
  });

  it("refuses a hard-linked file and replaces a parent link instead of writing through it", async () => {
    const root = repo();
    const outside = makeTempDirSync("mokun-subagent-hard-");
    const secret = path.join(outside, "token");
    writeFileSync(secret, "TOKEN\n");
    symlinkSync(secret, path.join(root, "cfg"));
    execFileSync("git", ["add", "cfg"], { cwd: root });
    execFileSync("git", ["commit", "-q", "-m", "link"], { cwd: root });
    const wt = await worktreeOf(root);
    const hardSource = path.join(wt.root, ".mokun-hard-source");
    writeFileSync(hardSource, "HARD SECRET\n");
    linkSync(hardSource, path.join(wt.root, "hard.txt"));
    // The sub-agent replaced the tracked link with a regular file.
    execFileSync("rm", [path.join(wt.root, "cfg")]);
    writeFileSync(path.join(wt.root, "cfg"), "plain\n");

    const merge = await mergeSubAgentWorktree(wt, {});
    expect(merge.conflicts.find((c) => c.path === "hard.txt")?.reason).toBe("unsafe-link");
    expect(existsSync(path.join(root, "hard.txt"))).toBe(false);
    expect(merge.applied).toContain("cfg");
    expect(lstatSync(path.join(root, "cfg")).isSymbolicLink()).toBe(false);
    expect(read(root, "cfg")).toBe("plain\n");
    expect(readFileSync(secret, "utf8")).toBe("TOKEN\n");
    await removeSubAgentWorktree(wt);
  });

  it("merges gitignored files the agent created and reports the ones it cannot", async () => {
    const root = repo();
    writeFileSync(path.join(root, "parent.local"), "parent secret\n");
    const wt = await worktreeOf(root);
    // Ignored parent files are not mirrored into the worktree.
    expect(existsSync(path.join(wt.root, "parent.local"))).toBe(false);
    writeFileSync(path.join(wt.root, "made.local"), "agent config\n");
    writeFileSync(path.join(wt.root, "parent.local"), "agent version\n");

    const merge = await mergeSubAgentWorktree(wt, {});
    expect(merge.applied).toEqual(["made.local"]);
    expect(read(root, "made.local")).toBe("agent config\n");
    expect(read(root, "parent.local")).toBe("parent secret\n");
    expect(merge.conflicts.map((c) => [c.path, c.reason])).toEqual([
      ["parent.local", "ignored-exists"]
    ]);
    await removeSubAgentWorktree(wt);
  });

  it("merges an edit under core.autocrlf and still sees a parent edit", async () => {
    const root = repo();
    execFileSync("git", ["config", "core.autocrlf", "true"], { cwd: root });
    writeFileSync(path.join(root, "a.txt"), "one\r\ntwo\r\n");
    writeFileSync(path.join(root, "b.txt"), "b\r\n");
    execFileSync("git", ["commit", "-q", "-a", "-m", "crlf"], { cwd: root });
    const wt = await worktreeOf(root);
    writeFileSync(path.join(wt.root, "a.txt"), "one\r\nTWO\r\n");
    writeFileSync(path.join(wt.root, "b.txt"), "agent b\r\n");
    writeFileSync(path.join(root, "b.txt"), "parent b\r\n");

    const merge = await mergeSubAgentWorktree(wt, {});

    expect(merge.applied).toEqual(["a.txt"]);
    expect(read(root, "a.txt")).toBe("one\r\nTWO\r\n");
    expect(merge.conflicts.map((c) => [c.path, c.reason])).toEqual([["b.txt", "parent-changed"]]);
    expect(read(root, "b.txt")).toBe("parent b\r\n");
    await removeSubAgentWorktree(wt);
  });

  it("never drops an ignored file because it cites the worktree path", async () => {
    const root = repo();
    writeFileSync(path.join(root, "parent.local"), "parent notes\n");
    const wt = await worktreeOf(root);
    const note = `DATA_DIR=${wt.root}/data\n`;
    const binary = Buffer.concat([Buffer.from([0, 1, 2]), Buffer.from(wt.root), Buffer.from([0])]);
    writeFileSync(path.join(wt.root, "made.local"), note);
    writeFileSync(path.join(wt.root, "blob.local"), binary);
    writeFileSync(path.join(wt.root, "parent.local"), note);

    const merge = await mergeSubAgentWorktree(wt, {});

    expect(read(root, "made.local")).toBe(note);
    expect(readFileSync(path.join(root, "blob.local")).equals(binary)).toBe(true);
    expect(read(root, "parent.local")).toBe("parent notes\n");
    // A conflict is what keeps the worktree, and with it the version left out.
    expect(merge.conflicts.map((c) => [c.path, c.reason])).toEqual([
      ["parent.local", "ignored-exists"]
    ]);
    expect(merge.skipped).toEqual([]);
    await removeSubAgentWorktree(wt);
  });

  it("leaves behind a folder tagged as a cache, however large", async () => {
    const root = repo();
    const wt = await worktreeOf(root);
    const tag = "Signature: 8a477f597d28d172789f06886806bc55\n";
    mkdirSync(path.join(wt.root, "build", "v"), { recursive: true });
    writeFileSync(path.join(wt.root, "build", "CACHEDIR.TAG"), tag);
    writeFileSync(path.join(wt.root, "build", "v", "last"), "{}\n");

    const small = await mergeSubAgentWorktree(wt, {});
    for (let i = 0; i < 300; i += 1) writeFileSync(path.join(wt.root, "build", `f${i}.js`), "x");
    const large = await mergeSubAgentWorktree(wt, {});

    expect([small.conflicts, small.applied, large.conflicts, large.applied]).toEqual([
      [],
      [],
      [],
      []
    ]);
    expect(small.skipped.map((entry) => entry.path).sort()).toEqual([
      "build/CACHEDIR.TAG",
      "build/v/last"
    ]);
    expect(large.skipped.map((entry) => [entry.path, entry.reason])).toEqual([
      ["build/", "cache-tagged"]
    ]);
    expect(existsSync(path.join(root, "build"))).toBe(false);
    expect(formatSubAgentMerge(large)).toContain("build/ (git-ignored cache folder");
    await removeSubAgentWorktree(wt);
  });

  const buildOutput = (folder: string) => {
    mkdirSync(path.join(folder, "build"), { recursive: true });
    for (let i = 0; i < 300; i += 1) {
      writeFileSync(path.join(folder, "build", `f${i}.js`), `chunk ${i}\n`);
    }
  };

  it("holds nothing to merge in a large ignored folder the parent already has", async () => {
    const root = repo();
    buildOutput(root);
    writeFileSync(path.join(root, "build", "extra.js"), "only the parent\n");
    const wt = await worktreeOf(root);
    buildOutput(wt.root);

    const merge = await mergeSubAgentWorktree(wt, {});

    expect(merge).toEqual({ applied: [], conflicts: [], skipped: [] });
    expect(formatSubAgentMerge(merge)).toBe("");
    await removeSubAgentWorktree(wt);
  });

  it("names the file of a large ignored folder that differs from the parent's", async () => {
    const root = repo();
    buildOutput(root);
    const wt = await worktreeOf(root);
    buildOutput(wt.root);
    // Same size, other bytes.
    writeFileSync(path.join(wt.root, "build", "f7.js"), "CHUNK 7\n");

    const merge = await mergeSubAgentWorktree(wt, {});

    expect(merge.conflicts.map((c) => [c.path, c.reason, c.detail])).toEqual([
      ["build/", "ignored-bulk", "build/f7.js differs from your copy"]
    ]);
    expect(read(root, "build/f7.js")).toBe("chunk 7\n");
    const report = formatSubAgentMerge(merge);
    expect(report).toContain("worktree is kept");
    expect(report).toContain("build/f7.js differs");
    expect(report).not.toContain("merge them yourself");
    await removeSubAgentWorktree(wt);
  });

  it("reports bulk ignored output as not applied instead of merging or dropping it", async () => {
    const root = repo();
    const wt = await worktreeOf(root);
    mkdirSync(path.join(wt.root, "build"), { recursive: true });
    for (let i = 0; i < 300; i += 1) writeFileSync(path.join(wt.root, "build", `f${i}.js`), "x");
    const merge = await mergeSubAgentWorktree(wt, {});
    expect(existsSync(path.join(root, "build"))).toBe(false);
    expect(merge.conflicts.map((c) => [c.path, c.reason])).toEqual([["build/", "ignored-bulk"]]);
    expect(formatSubAgentMerge(merge)).toContain("is not in your workspace");
    await removeSubAgentWorktree(wt);
  });

  it.skipIf(process.getuid?.() === 0)(
    "keeps merging when one entry fails and reports that entry",
    async () => {
      const root = repo();
      const wt = await worktreeOf(root);
      writeFileSync(path.join(wt.root, "a.txt"), "agent edit\n");
      const locked = path.join(wt.root, "locked.txt");
      writeFileSync(locked, "unreadable\n");
      chmodSync(locked, 0o000);
      try {
        const merge = await mergeSubAgentWorktree(wt, {});
        expect(merge.applied).toEqual(["a.txt"]);
        expect(read(root, "a.txt")).toBe("agent edit\n");
        expect(merge.conflicts.map((c) => [c.path, c.reason])).toEqual([["locked.txt", "error"]]);
      } finally {
        chmodSync(locked, 0o644);
        await removeSubAgentWorktree(wt);
      }
    }
  );

  describe("leftover sweep", () => {
    const ownerFile = (wt: SubAgentWorktree) => `${wt.root}.owner.json`;
    const keptFile = (wt: SubAgentWorktree) => `${wt.root}.unmerged.json`;
    /** A pid that belonged to a process which has exited. */
    const deadPid = (): number => {
      const child = spawnSync(process.execPath, ["-e", ""]);
      return child.pid;
    };
    const setOwner = (wt: SubAgentWorktree, owner: object) =>
      writeFileSync(ownerFile(wt), JSON.stringify(owner));

    it("records this process as the owner and merges neither file back", async () => {
      const root = repo();
      const wt = await worktreeOf(root);
      const owner = JSON.parse(read(path.dirname(wt.root), `${path.basename(wt.root)}.owner.json`));
      expect(owner.pid).toBe(process.pid);
      writeFileSync(path.join(wt.root, "a.txt"), "agent edit\n");
      keepSubAgentWorktree(wt, ["a.txt"]);
      expect(existsSync(keptFile(wt))).toBe(true);

      const merge = await mergeSubAgentWorktree(wt, {});

      expect(merge.applied).toEqual(["a.txt"]);
      expect(
        execFileSync("git", ["status", "--porcelain"], { cwd: wt.root }).toString()
      ).not.toMatch(/owner|kept/);
      await removeSubAgentWorktree(wt);
      expect(existsSync(ownerFile(wt))).toBe(false);
      expect(existsSync(keptFile(wt))).toBe(false);
    });

    it("removes the worktree and branch of a dead owner", async () => {
      const root = repo();
      const wt = await worktreeOf(root);
      setOwner(wt, { pid: deadPid() });

      expect(await sweepSubAgentWorktrees(root)).toEqual([path.basename(wt.root)]);

      expect(existsSync(wt.root)).toBe(false);
      expect(existsSync(ownerFile(wt))).toBe(false);
      expect(branches(root)).not.toContain(wt.branch);
    });

    it("removes the worktree of a recycled pid (start time differs)", async () => {
      const root = repo();
      const wt = await worktreeOf(root);
      setOwner(wt, { pid: process.pid, startTime: "Thu Jan  1 00:00:00 1970" });

      expect(await sweepSubAgentWorktrees(root)).toHaveLength(1);
      expect(existsSync(wt.root)).toBe(false);
    });

    it("keeps a kept-marked worktree even when its owner is gone", async () => {
      const root = repo();
      const wt = await worktreeOf(root);
      setOwner(wt, { pid: deadPid() });
      keepSubAgentWorktree(wt, ["b.txt"]);

      expect(await sweepSubAgentWorktrees(root)).toEqual([]);

      expect(existsSync(wt.root)).toBe(true);
      expect(JSON.parse(readFileSync(`${wt.root}.unmerged.json`, "utf8"))).toMatchObject({
        agentId: "agent-123",
        reasons: [{ path: "b.txt" }]
      });
      expect(branches(root)).toContain(wt.branch);
    });

    /** A run that ended without merging, its owner gone, followed by the next spawn's sweep. */
    const crashed = async (root: string, work: (wt: SubAgentWorktree) => void) => {
      const wt = await worktreeOf(root);
      work(wt);
      setOwner(wt, { pid: deadPid() });
      return { wt, removed: await sweepSubAgentWorktrees(root) };
    };
    const reasonsOf = (wt: SubAgentWorktree) =>
      (JSON.parse(readFileSync(keptFile(wt), "utf8")) as { reasons: unknown[] }).reasons;

    it("keeps and lists the unmerged work of a run that ended without merging", async () => {
      const root = repo();
      const { wt, removed } = await crashed(root, (run) => {
        writeFileSync(path.join(run.root, "a.txt"), "agent edit\n");
        rmSync(path.join(run.root, "b.txt"));
        writeFileSync(path.join(run.root, "made.local"), "agent config\n");
      });

      expect(removed).toEqual([]);
      expect(read(wt.root, "a.txt")).toBe("agent edit\n");
      expect(read(root, "a.txt")).toBe("committed\n");
      expect(reasonsOf(wt)).toEqual(
        ["a.txt", "b.txt", "made.local"].map((entry) => ({
          path: entry,
          reason: "run-ended-unmerged"
        }))
      );
      const listed = await listKeptWorktrees([root]);
      expect(listed.map((entry) => [entry.id, entry.origin])).toEqual([
        [path.basename(wt.root), "kept"]
      ]);
      await removeSubAgentWorktree(wt);
    });

    it("removes a crashed run's worktree that holds nothing the parent lacks", async () => {
      const root = repo();
      writeFileSync(path.join(root, "a.txt"), "parent edit\n");
      const { wt, removed } = await crashed(root, (run) => {
        // The same change on both sides, and the same ignored file.
        writeFileSync(path.join(run.root, "b.txt"), "both\n");
        writeFileSync(path.join(root, "b.txt"), "both\n");
        writeFileSync(path.join(run.root, "same.local"), "x\n");
        writeFileSync(path.join(root, "same.local"), "x\n");
      });

      expect(removed).toEqual([path.basename(wt.root)]);
      expect(existsSync(wt.root)).toBe(false);
    });

    it("keeps a crashed run's worktree it cannot compare", async () => {
      const root = repo();
      const { wt, removed } = await crashed(root, (run) => {
        execFileSync("git", ["checkout", "-q", "--detach"], { cwd: run.root });
      });

      expect(removed).toEqual([]);
      expect(reasonsOf(wt)).toEqual([
        { path: ".", reason: "run-ended-unmerged", detail: expect.any(String) }
      ]);
      await removeSubAgentWorktree(wt);
    });

    it("keeps the worktree of a live owner", async () => {
      const root = repo();
      const wt = await worktreeOf(root);

      expect(await sweepSubAgentWorktrees(root)).toEqual([]);
      expect(existsSync(wt.root)).toBe(true);
    });

    it("keeps a worktree without an owner record", async () => {
      const root = repo();
      const wt = await worktreeOf(root);
      rmSync(ownerFile(wt));

      expect(await sweepSubAgentWorktrees(root)).toEqual([]);
      expect(existsSync(wt.root)).toBe(true);
      expect(branches(root)).toContain(wt.branch);
    });

    it("notes a failing sweep and does not throw", async () => {
      const root = repo();
      const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
      try {
        mkdirSync(path.join(root, ".mokun"), { recursive: true });
        writeFileSync(path.join(root, ".mokun", "worktrees"), "not a folder");

        await expect(sweepSubAgentWorktrees(root)).resolves.toEqual([]);

        expect(warn.mock.calls.flat().join(" ")).toContain("sub-agent-worktree.sweep");
      } finally {
        warn.mockRestore();
      }
    });

    it("sweeps once, when the first worktree of a workspace is created", async () => {
      const root = repo();
      const old = await worktreeOf(root);
      setOwner(old, { pid: deadPid() });
      // The first creation above already swept this workspace in this process.
      await worktreeOf(root);
      expect(existsSync(old.root)).toBe(true);
    });
  });
});
