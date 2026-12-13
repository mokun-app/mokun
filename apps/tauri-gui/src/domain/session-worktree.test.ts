import { describe, expect, it } from "vitest";
import {
  acceptRisk,
  discardParams,
  hasOwnWorktree,
  NO_ACCEPTED_RISKS,
  readCreatedSession,
  readDiscardOutcome,
  worktreeSessionParams
} from "./session-worktree.js";

describe("readDiscardOutcome", () => {
  it("reads a discard and a branch git refused to delete", () => {
    expect(
      readDiscardOutcome({
        success: true,
        worktreeRemoved: true,
        branch: "mokun/a",
        branchDeleted: true,
        stoppedBackgroundTasks: 1
      })
    ).toEqual({
      kind: "discarded",
      branch: "mokun/a",
      branchDeleted: true,
      branchDeleteError: null
    });
    expect(
      readDiscardOutcome({
        success: true,
        branch: "mokun/a",
        branchDeleted: false,
        branchDeleteError: "checked out elsewhere"
      })
    ).toMatchObject({ kind: "discarded", branchDeleteError: "checked out elsewhere" });
  });

  it("turns the two would-lose-work refusals into a question with a count", () => {
    expect(
      readDiscardOutcome({ success: false, code: "worktree_dirty", error: "x", dirtyFiles: 3 })
    ).toEqual({ kind: "needsForce", risk: { kind: "uncommittedFiles", count: 3 } });
    expect(
      readDiscardOutcome({
        success: false,
        code: "branch_unmerged",
        error: "x",
        unmergedCommits: 2
      })
    ).toEqual({ kind: "needsForce", risk: { kind: "unmergedCommits", count: 2 } });
  });

  it("keeps every other refusal's code and text", () => {
    expect(readDiscardOutcome({ success: false, code: "session_running", error: "busy" })).toEqual({
      kind: "refused",
      code: "session_running",
      message: "busy"
    });
    expect(readDiscardOutcome(null)).toMatchObject({ kind: "refused" });
  });
});

describe("request shapes", () => {
  it("sends deleteBranch and each force flag only when asked for", () => {
    const none = { deleteBranch: false, ...NO_ACCEPTED_RISKS };
    expect(discardParams("s1", none)).toEqual({ sessionId: "s1" });
    expect(discardParams("s1", { ...none, deleteBranch: true, forceDirty: true })).toEqual({
      sessionId: "s1",
      deleteBranch: true,
      forceDirty: true
    });
    expect(discardParams("s1", { ...none, forceUnmerged: true })).toEqual({
      sessionId: "s1",
      forceUnmerged: true
    });
  });

  it("accepts a risk by its own flag only", () => {
    expect(acceptRisk(NO_ACCEPTED_RISKS, { kind: "uncommittedFiles", count: 1 })).toEqual({
      forceDirty: true,
      forceUnmerged: false
    });
    expect(
      acceptRisk({ forceDirty: true, forceUnmerged: false }, { kind: "unmergedCommits", count: 1 })
    ).toEqual({ forceDirty: true, forceUnmerged: true });
  });

  it("asks for a worktree chat, with the branch only when named", () => {
    expect(worktreeSessionParams("  ")).toEqual({ useWorktree: true });
    expect(worktreeSessionParams(" feature/x ")).toEqual({
      useWorktree: true,
      branchName: "feature/x"
    });
  });

  it("reads the created chat and why its worktree is missing", () => {
    expect(readCreatedSession({ sessionId: "s1", gitBranch: "b" })).toEqual({
      sessionId: "s1",
      worktreeError: null
    });
    expect(readCreatedSession({ sessionId: "s1", worktreeError: "not a git repository" })).toEqual({
      sessionId: "s1",
      worktreeError: "not a git repository"
    });
    expect(readCreatedSession({})).toBeNull();
  });

  it("offers a discard only to a chat bound to a worktree", () => {
    expect(hasOwnWorktree({ worktreePath: "/p/.mokun/worktrees/a" })).toBe(true);
    expect(hasOwnWorktree({})).toBe(false);
    expect(hasOwnWorktree({ worktreePath: "" })).toBe(false);
  });
});
