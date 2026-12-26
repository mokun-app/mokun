import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { handleKeptWorktreesAction } from "../../ipc/processors/kept-worktrees-processor.js";
import type { IpcServerDeps } from "../../ipc/ipc-server-deps.js";
import { runWithShellTaskOwner } from "../../tools/shell/shell-task-owner.js";
import { discardKeptWorktree, listKeptWorktrees } from "./sub-agent-kept-worktrees.js";
import {
  createSubAgentWorktree,
  keepSubAgentWorktree,
  type SubAgentWorktree
} from "./sub-agent-worktree.js";
import { mergeSubAgentWorktree } from "./sub-agent-worktree-merge.js";

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", args, { cwd, stdio: "pipe" }).toString();

function repo(): string {
  const root = makeTempDirSync("mokun-kept-wt-");
  git(root, "init", "-q");
  git(root, "config", "user.name", "t");
  git(root, "config", "user.email", "t@example.com");
  writeFileSync(path.join(root, "a.txt"), "committed\n");
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "init");
  return root;
}

async function spawned(root: string): Promise<SubAgentWorktree> {
  const owner = { orchestrator: {}, submit: {}, sessionId: "chat-7" };
  const created = await runWithShellTaskOwner(owner, () =>
    createSubAgentWorktree(root, "agent-123")
  );
  if ("skipped" in created) throw new Error(created.skipped);
  return created;
}

/** A run whose merge leaves `a.txt` out because the parent changed it too. */
async function kept(root: string): Promise<SubAgentWorktree> {
  const worktree = await spawned(root);
  writeFileSync(path.join(worktree.root, "a.txt"), "agent edit\n");
  writeFileSync(path.join(root, "a.txt"), "parent edit\n");
  const merge = await mergeSubAgentWorktree(worktree, {});
  keepSubAgentWorktree(
    worktree,
    merge.conflicts.map((conflict) => conflict.path)
  );
  return worktree;
}

const registered = (root: string) => git(root, "worktree", "list", "--porcelain");

describe("kept sub-agent worktrees", () => {
  it("lists a kept worktree with its chat, reason and size, also after a restart", async () => {
    const root = repo();
    const worktree = await kept(root);

    vi.resetModules();
    const restarted = await import("./sub-agent-kept-worktrees.js");
    const [entry, ...rest] = await restarted.listKeptWorktrees([root]);

    expect(rest).toEqual([]);
    expect(entry).toMatchObject({
      id: path.basename(worktree.root),
      origin: "kept",
      sessionId: "chat-7",
      agentId: "agent-123",
      reasons: [{ path: "a.txt", reason: "parent-changed" }],
      sizeComplete: true
    });
    expect(entry!.sizeBytes).toBeGreaterThanOrEqual("agent edit\n".length);
    expect(Date.parse(entry!.keptAt)).not.toBeNaN();
  });

  it("discards folder, registration, branch and record, and again without complaint", async () => {
    const root = repo();
    const worktree = await kept(root);
    const id = path.basename(worktree.root);

    expect(await discardKeptWorktree([root], id)).toEqual({ success: true });

    expect(existsSync(worktree.root)).toBe(false);
    expect(existsSync(`${worktree.root}.unmerged.json`)).toBe(false);
    expect(existsSync(`${worktree.root}.owner.json`)).toBe(false);
    expect(registered(root)).not.toContain(id);
    expect(git(root, "branch")).not.toContain(id);
    expect(await discardKeptWorktree([root], id)).toEqual({ success: true, alreadyGone: true });
  });

  it("neither lists nor discards the worktree of a running sub-agent", async () => {
    const root = repo();
    const worktree = await spawned(root);

    expect(await listKeptWorktrees([root])).toEqual([]);
    expect(await discardKeptWorktree([root], path.basename(worktree.root))).toEqual({
      success: false,
      code: "running"
    });
    expect(existsSync(worktree.root)).toBe(true);
  });

  it("refuses a path, a plain folder and a link posing as a worktree", async () => {
    const root = repo();
    const worktrees = path.join(root, ".mokun", "worktrees");
    const plain = path.join(worktrees, "subagent-notes");
    mkdirSync(plain, { recursive: true });
    const outside = makeTempDirSync("mokun-kept-wt-outside-");
    writeFileSync(path.join(outside, ".git"), "gitdir: elsewhere\n");
    symlinkSync(outside, path.join(worktrees, "subagent-link"));

    for (const id of [outside, "../..", "subagent-notes", "subagent-link"]) {
      expect(await discardKeptWorktree([root], id)).toEqual({ success: false, code: "not_kept" });
    }
    expect(await listKeptWorktrees([root])).toEqual([]);
    expect(existsSync(plain)).toBe(true);
    expect(existsSync(path.join(outside, ".git"))).toBe(true);
  });

  it("lists a worktree left without any record and drops records of removed ones", async () => {
    const root = repo();
    const old = await spawned(root);
    rmSync(`${old.root}.owner.json`);
    const removed = await kept(root);
    git(root, "worktree", "remove", "--force", removed.root);

    const listed = await listKeptWorktrees([root]);

    expect(listed.map((entry) => [entry.id, entry.origin])).toEqual([
      [path.basename(old.root), "found"]
    ]);
    expect(existsSync(`${removed.root}.unmerged.json`)).toBe(false);
  });

  it("answers the two actions from the runtime's own project roots", async () => {
    const root = repo();
    const worktree = await kept(root);
    const deps = { workspaceRoot: root } as unknown as IpcServerDeps;
    const call = async (method: string, params?: unknown) => {
      const answer = await handleKeptWorktreesAction({ deps }, method, params);
      return answer.handled ? (answer.result as Record<string, unknown>) : null;
    };

    const listed = await call("listKeptWorktrees");
    const id = path.basename(worktree.root);
    expect(listed).toMatchObject({ success: true, worktrees: [{ id }] });
    expect(await call("discardKeptWorktree", { id })).toEqual({ success: true });
    expect(await call("listKeptWorktrees")).toEqual({ success: true, worktrees: [] });
    expect(await call("listSessions")).toBeNull();
  });
});
