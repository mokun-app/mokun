import { describe, expect, it } from "vitest";
import {
  proposeSessionWorktreeSlot,
  resolveSessionEffectiveWorkspace,
  resolveSessionRepoRoot,
  validateWorktreeBranchName
} from "./session-worktree.js";

describe("session-worktree", () => {
  it("proposes stable slot and branch from session id", () => {
    const slot = proposeSessionWorktreeSlot("aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee");
    expect(slot.worktreeSlot).toBe(".mokun/worktrees/mokun-aaaaaaaa");
    expect(slot.gitBranch).toBe("mokun/session-aaaaaaaa");
  });

  it("prefers worktree path as effective workspace", () => {
    expect(
      resolveSessionEffectiveWorkspace({
        workspaceRoot: "/repo",
        worktreePath: "/repo/.mokun/worktrees/feat"
      })
    ).toBe("/repo/.mokun/worktrees/feat");
  });

  it("falls back to workspace root", () => {
    expect(resolveSessionEffectiveWorkspace({ workspaceRoot: "/repo" })).toBe("/repo");
  });

  it("resolveSessionRepoRoot prefers repoRoot stamp", () => {
    expect(
      resolveSessionRepoRoot({
        repoRoot: "/repo",
        workspaceRoot: "/repo/.mokun/worktrees/x",
        worktreePath: "/repo/.mokun/worktrees/x"
      })
    ).toBe("/repo");
  });

  it("accepts ordinary branch names", async () => {
    expect(await validateWorktreeBranchName("feature/login-fix")).toBeUndefined();
  });

  it("refuses option-shaped and malformed branch names", async () => {
    expect(await validateWorktreeBranchName("--force")).toMatch(/Invalid branch name/);
    expect(await validateWorktreeBranchName("-b")).toMatch(/Invalid branch name/);
    expect(await validateWorktreeBranchName("bad..name")).toMatch(/Invalid branch name/);
    expect(await validateWorktreeBranchName("")).toMatch(/Invalid branch name/);
  });
});
