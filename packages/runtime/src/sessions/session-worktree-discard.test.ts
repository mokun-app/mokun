import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { afterEach, describe, expect, it, vi } from "vitest";

import { getShellManager } from "../tools/shell/shell-task-registry.js";
import { KEPT_COPY_SUFFIX, subAgentWorktreeHomes } from "../tools/session-worktree-homes.js";
import { discardSessionWorktree } from "./session-worktree-discard.js";
import { createSessionWorktree } from "../tools/session-worktree.js";

const SESSION_ID = "aaaaaaaa-1111-4222-8333-444444444444";

afterEach(() => vi.unstubAllEnvs());

function makeRepo(): { repo: string; git: (...args: string[]) => string } {
  vi.stubEnv("HOME", makeTempDirSync("session-wt-home-"));
  const repo = makeTempDirSync("session-wt-discard-");
  const git = (...args: string[]) => execFileSync("git", args, { cwd: repo, encoding: "utf8" });
  git("init", "-q", "-b", "main");
  git("config", "user.email", "dev@example.invalid");
  git("config", "user.name", "Dev");
  writeFileSync(path.join(repo, "app.txt"), "one\n");
  git("add", ".");
  git("commit", "-q", "-m", "first");
  return { repo, git };
}

async function boundWorktree(repo: string) {
  const bound = await createSessionWorktree(repo, SESSION_ID);
  if ("error" in bound) throw new Error(bound.error);
  return { repoRoot: bound.repoRoot, worktreePath: bound.worktreePath, gitBranch: bound.gitBranch };
}

const branches = (git: (...args: string[]) => string) =>
  git("branch", "--format=%(refname:short)").split("\n").filter(Boolean);

describe("discardSessionWorktree", () => {
  it("removes a clean checkout and keeps its branch by default", async () => {
    const { repo, git } = makeRepo();
    const bound = await boundWorktree(repo);

    const outcome = await discardSessionWorktree({ sessionId: SESSION_ID, ...bound });

    expect(outcome).toMatchObject({ ok: true, worktreeRemoved: true, branchDeleted: false });
    expect(existsSync(bound.worktreePath)).toBe(false);
    expect(branches(git)).toContain(bound.gitBranch);
    expect(git("worktree", "list", "--porcelain")).not.toContain(".mokun/worktrees");
  });

  it("deletes the merged branch when asked", async () => {
    const { repo, git } = makeRepo();
    const bound = await boundWorktree(repo);

    const outcome = await discardSessionWorktree({
      sessionId: SESSION_ID,
      ...bound,
      deleteBranch: true
    });

    expect(outcome).toMatchObject({ ok: true, worktreeRemoved: true, branchDeleted: true });
    expect(branches(git)).not.toContain(bound.gitBranch);
  });

  it("refuses a worktree with uncommitted paths until forceDirty", async () => {
    const { repo } = makeRepo();
    const bound = await boundWorktree(repo);
    writeFileSync(path.join(bound.worktreePath, "app.txt"), "changed\n");
    writeFileSync(path.join(bound.worktreePath, "notes.txt"), "new\n");

    const refused = await discardSessionWorktree({ sessionId: SESSION_ID, ...bound });
    expect(refused).toMatchObject({ ok: false, code: "worktree_dirty", dirtyFiles: 2 });
    expect(existsSync(bound.worktreePath)).toBe(true);

    const forced = await discardSessionWorktree({
      sessionId: SESSION_ID,
      ...bound,
      forceDirty: true
    });
    expect(forced).toMatchObject({ ok: true, worktreeRemoved: true });
    expect(existsSync(bound.worktreePath)).toBe(false);
  });

  it("counts a sub-agent's unmerged copy as uncommitted work and removes it with the checkout", async () => {
    const { repo, git } = makeRepo();
    const bound = await boundWorktree(repo);
    const [home] = subAgentWorktreeHomes(bound.worktreePath);
    const copy = path.join(home!, "subagent-a");
    git("worktree", "add", "-q", "--detach", copy);
    writeFileSync(`${copy}${KEPT_COPY_SUFFIX}`, "{}");

    const refused = await discardSessionWorktree({ sessionId: SESSION_ID, ...bound });
    expect(refused).toMatchObject({ ok: false, code: "worktree_dirty", dirtyFiles: 1 });
    expect(existsSync(copy)).toBe(true);

    const forced = await discardSessionWorktree({
      sessionId: SESSION_ID,
      ...bound,
      forceDirty: true
    });
    expect(forced).toMatchObject({ ok: true, worktreeRemoved: true });
    expect(existsSync(home!)).toBe(false);
    expect(git("worktree", "list", "--porcelain")).not.toContain("subagent-a");
  });

  it("refuses to delete a branch with unmerged commits until forceUnmerged, reporting how many", async () => {
    const { repo, git } = makeRepo();
    const bound = await boundWorktree(repo);
    const inWorktree = (...args: string[]) =>
      execFileSync("git", args, { cwd: bound.worktreePath, encoding: "utf8" });
    writeFileSync(path.join(bound.worktreePath, "poc.txt"), "poc\n");
    inWorktree("add", ".");
    inWorktree("commit", "-q", "-m", "poc one");
    writeFileSync(path.join(bound.worktreePath, "poc.txt"), "poc two\n");
    inWorktree("commit", "-q", "-am", "poc two");

    const refused = await discardSessionWorktree({
      sessionId: SESSION_ID,
      ...bound,
      deleteBranch: true
    });
    expect(refused).toMatchObject({ ok: false, code: "branch_unmerged", unmergedCommits: 2 });
    expect(existsSync(bound.worktreePath)).toBe(true);

    // Keeping the branch needs no consent: the commits survive on it.
    const kept = await discardSessionWorktree({ sessionId: SESSION_ID, ...bound });
    expect(kept).toMatchObject({ ok: true, branchDeleted: false });
    expect(branches(git)).toContain(bound.gitBranch);
  });

  it("deletes an unmerged branch when forceUnmerged", async () => {
    const { repo, git } = makeRepo();
    const bound = await boundWorktree(repo);
    writeFileSync(path.join(bound.worktreePath, "poc.txt"), "poc\n");
    execFileSync("git", ["add", "."], { cwd: bound.worktreePath });
    execFileSync("git", ["commit", "-q", "-m", "poc"], { cwd: bound.worktreePath });

    const outcome = await discardSessionWorktree({
      sessionId: SESSION_ID,
      ...bound,
      deleteBranch: true,
      forceUnmerged: true
    });

    expect(outcome).toMatchObject({ ok: true, branchDeleted: true });
    expect(branches(git)).not.toContain(bound.gitBranch);
  });

  it("keeps the two overrides independent: each one lifts only its own refusal", async () => {
    const { repo, git } = makeRepo();
    const bound = await boundWorktree(repo);
    const inWorktree = (...args: string[]) =>
      execFileSync("git", args, { cwd: bound.worktreePath, encoding: "utf8" });
    writeFileSync(path.join(bound.worktreePath, "poc.txt"), "poc\n");
    inWorktree("add", ".");
    inWorktree("commit", "-q", "-m", "poc");
    writeFileSync(path.join(bound.worktreePath, "wip.txt"), "wip\n");
    const input = { sessionId: SESSION_ID, ...bound, deleteBranch: true };

    // Confirming the dirty files never discards the branch's commits.
    expect(await discardSessionWorktree({ ...input, forceDirty: true })).toMatchObject({
      ok: false,
      code: "branch_unmerged",
      unmergedCommits: 1
    });
    expect(existsSync(bound.worktreePath)).toBe(true);
    expect(branches(git)).toContain(bound.gitBranch);

    // Confirming the branch never discards the uncommitted files.
    expect(await discardSessionWorktree({ ...input, forceUnmerged: true })).toMatchObject({
      ok: false,
      code: "worktree_dirty",
      dirtyFiles: 1
    });
    expect(existsSync(bound.worktreePath)).toBe(true);

    expect(
      await discardSessionWorktree({ ...input, forceDirty: true, forceUnmerged: true })
    ).toMatchObject({ ok: true, worktreeRemoved: true, branchDeleted: true });
    expect(branches(git)).not.toContain(bound.gitBranch);
  });

  it("refuses a folder that is not this session's own slot, even a registered worktree", async () => {
    const { repo, git } = makeRepo();
    const other = path.join(repo, ".mokun", "worktrees", "someone-elses");
    mkdirSync(path.dirname(other), { recursive: true });
    git("worktree", "add", "-q", "-b", "feature/other", other);

    const outcome = await discardSessionWorktree({
      sessionId: SESSION_ID,
      repoRoot: repo,
      worktreePath: other,
      gitBranch: "feature/other"
    });
    expect(outcome).toMatchObject({ ok: false, code: "not_session_worktree" });
    expect(existsSync(other)).toBe(true);

    const outside = await discardSessionWorktree({
      sessionId: SESSION_ID,
      repoRoot: repo,
      worktreePath: repo,
      gitBranch: "main"
    });
    expect(outside).toMatchObject({ ok: false, code: "not_session_worktree" });
    expect(existsSync(path.join(repo, "app.txt"))).toBe(true);
  });

  it("refuses a plain folder at the slot that git does not list", async () => {
    const { repo } = makeRepo();
    const slot = path.join(repo, ".mokun", "worktrees", "mokun-aaaaaaaa");
    mkdirSync(slot, { recursive: true });
    writeFileSync(path.join(slot, "mine.txt"), "keep\n");

    const outcome = await discardSessionWorktree({
      sessionId: SESSION_ID,
      repoRoot: repo,
      worktreePath: slot,
      gitBranch: "mokun/session-aaaaaaaa"
    });

    expect(outcome).toMatchObject({ ok: false, code: "not_session_worktree" });
    expect(existsSync(path.join(slot, "mine.txt"))).toBe(true);
  });

  it("refuses an option-shaped branch name before git sees it", async () => {
    const { repo } = makeRepo();
    const bound = await boundWorktree(repo);

    const outcome = await discardSessionWorktree({
      sessionId: SESSION_ID,
      ...bound,
      gitBranch: "--force",
      deleteBranch: true
    });

    expect(outcome).toMatchObject({ ok: false, code: "not_session_worktree" });
    expect(existsSync(bound.worktreePath)).toBe(true);
  });

  it("refuses to delete a branch that is checked out in another worktree", async () => {
    const { repo, git } = makeRepo();
    const bound = await boundWorktree(repo);
    git(
      "worktree",
      "add",
      "-q",
      "--detach",
      path.join(makeTempDirSync("session-wt-elsewhere-"), "checkout")
    );
    // The session's branch is also checked out in the main checkout.
    execFileSync("git", ["checkout", "-q", "--detach"], { cwd: bound.worktreePath });
    git("checkout", "-q", bound.gitBranch);

    const outcome = await discardSessionWorktree({
      sessionId: SESSION_ID,
      ...bound,
      deleteBranch: true
    });

    expect(outcome).toMatchObject({ ok: false, code: "branch_checked_out" });
    expect(existsSync(bound.worktreePath)).toBe(true);
  });

  it("stops the model's background tasks inside the checkout and spares the rest", async () => {
    const { repo } = makeRepo();
    const bound = await boundWorktree(repo);
    const manager = getShellManager(repo);
    const owner = { orchestrator: {}, submit: {} };
    const server = manager.start("sleep 30", 60_000, { cwd: bound.worktreePath, owner });
    const main = manager.start("sleep 30", 60_000, { owner });

    const outcome = await discardSessionWorktree({ sessionId: SESSION_ID, ...bound });

    expect(outcome).toMatchObject({ ok: true, stoppedBackgroundTasks: 1 });
    expect(manager.get(server.id)?.status).toBe("killed");
    expect(manager.get(main.id)?.status).toBe("running");
    manager.killAll();
  });

  it("leaves tasks running when a refusal comes first", async () => {
    const { repo } = makeRepo();
    const bound = await boundWorktree(repo);
    writeFileSync(path.join(bound.worktreePath, "wip.txt"), "wip\n");
    const manager = getShellManager(repo);
    const server = manager.start("sleep 30", 60_000, {
      cwd: bound.worktreePath,
      owner: { orchestrator: {}, submit: {} }
    });

    const outcome = await discardSessionWorktree({ sessionId: SESSION_ID, ...bound });

    expect(outcome).toMatchObject({ ok: false, code: "worktree_dirty" });
    expect(manager.get(server.id)?.status).toBe("running");
    manager.killAll();
  });

  it("finishes a discard whose checkout is already gone", async () => {
    const { repo, git } = makeRepo();
    const bound = await boundWorktree(repo);
    execFileSync("rm", ["-rf", bound.worktreePath]);

    const outcome = await discardSessionWorktree({
      sessionId: SESSION_ID,
      ...bound,
      deleteBranch: true
    });

    expect(outcome).toMatchObject({ ok: true, worktreeRemoved: false, branchDeleted: true });
    expect(git("worktree", "list", "--porcelain")).not.toContain("mokun-aaaaaaaa");
    expect(branches(git)).not.toContain(bound.gitBranch);
  });
});
