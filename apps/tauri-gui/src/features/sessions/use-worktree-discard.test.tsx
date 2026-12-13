// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import type { SessionSummary } from "../../application/session-store.js";
import type { DiscardOptions, DiscardOutcome } from "../../domain/session-worktree.js";
import { discardNotice, useWorktreeDiscard } from "./use-worktree-discard.js";

const SESSION: SessionSummary = {
  id: "s1",
  title: "Alpha",
  updatedAt: 1,
  gitBranch: "mokun/a",
  worktreePath: "/p/.mokun/worktrees/a"
};

const NONE = { forceDirty: false, forceUnmerged: false };

const DISCARDED: DiscardOutcome = {
  kind: "discarded",
  branch: "mokun/a",
  branchDeleted: true,
  branchDeleteError: null
};

describe("useWorktreeDiscard", () => {
  it("confirms once, sends no force flag and keeps the branch unless asked", async () => {
    const send = vi.fn(async () => DISCARDED);
    const { result } = renderHook(() => useWorktreeDiscard(send));
    act(() => result.current.begin(SESSION));
    expect(result.current.prompt).toEqual({ kind: "confirm" });
    expect(result.current.deleteBranch).toBe(false);

    await act(() => result.current.submit());

    expect(send).toHaveBeenCalledWith("s1", {
      deleteBranch: false,
      forceDirty: false,
      forceUnmerged: false
    });
    expect(result.current.prompt).toBeNull();
    expect(result.current.candidate).toBeNull();
    expect(result.current.notice).toBeNull();
  });

  it("asks again for uncommitted files, then resends with forceDirty only and the chosen branch", async () => {
    const send = vi
      .fn<(id: string, o: DiscardOptions) => Promise<DiscardOutcome>>()
      .mockResolvedValueOnce({
        kind: "needsForce",
        risk: { kind: "uncommittedFiles", count: 4 }
      })
      .mockResolvedValueOnce(DISCARDED);
    const { result } = renderHook(() => useWorktreeDiscard(send));
    act(() => result.current.begin(SESSION));
    act(() => result.current.setDeleteBranch(true));

    await act(() => result.current.submit());
    expect(result.current.prompt).toEqual({
      kind: "force",
      risk: { kind: "uncommittedFiles", count: 4 }
    });
    expect(send).toHaveBeenCalledTimes(1);

    await act(() => result.current.submit());
    expect(send).toHaveBeenNthCalledWith(1, "s1", { deleteBranch: true, ...NONE });
    expect(send).toHaveBeenNthCalledWith(2, "s1", {
      deleteBranch: true,
      forceDirty: true,
      forceUnmerged: false
    });
    expect(result.current.prompt).toBeNull();
  });

  it("asks again for unmerged commits before forcing the branch away, without forcing the files", async () => {
    const send = vi
      .fn<(id: string, o: DiscardOptions) => Promise<DiscardOutcome>>()
      .mockResolvedValueOnce({
        kind: "needsForce",
        risk: { kind: "unmergedCommits", count: 2 }
      })
      .mockResolvedValueOnce(DISCARDED);
    const { result } = renderHook(() => useWorktreeDiscard(send));
    act(() => result.current.begin(SESSION));
    act(() => result.current.setDeleteBranch(true));
    await act(() => result.current.submit());
    expect(result.current.prompt).toEqual({
      kind: "force",
      risk: { kind: "unmergedCommits", count: 2 }
    });
    await act(() => result.current.submit());
    expect(send).toHaveBeenLastCalledWith("s1", {
      deleteBranch: true,
      forceDirty: false,
      forceUnmerged: true
    });
  });

  it("needs a confirm of its own for the unmerged branch after the dirty files were confirmed", async () => {
    const send = vi
      .fn<(id: string, o: DiscardOptions) => Promise<DiscardOutcome>>()
      .mockResolvedValueOnce({ kind: "needsForce", risk: { kind: "uncommittedFiles", count: 4 } })
      .mockResolvedValueOnce({ kind: "needsForce", risk: { kind: "unmergedCommits", count: 2 } })
      .mockResolvedValueOnce(DISCARDED);
    const { result } = renderHook(() => useWorktreeDiscard(send));
    act(() => result.current.begin(SESSION));
    act(() => result.current.setDeleteBranch(true));
    await act(() => result.current.submit());

    // Confirming the dirty files sends forceDirty and never forceUnmerged.
    await act(() => result.current.submit());
    expect(send).toHaveBeenNthCalledWith(2, "s1", {
      deleteBranch: true,
      forceDirty: true,
      forceUnmerged: false
    });
    expect(result.current.prompt).toEqual({
      kind: "force",
      risk: { kind: "unmergedCommits", count: 2 }
    });
    expect(send).toHaveBeenCalledTimes(2);

    // Only the branch's own confirm adds forceUnmerged, keeping forceDirty.
    await act(() => result.current.submit());
    expect(send).toHaveBeenNthCalledWith(3, "s1", {
      deleteBranch: true,
      forceDirty: true,
      forceUnmerged: true
    });
    expect(result.current.prompt).toBeNull();
  });

  it("works in the other order: unmerged first, then the dirty files", async () => {
    const send = vi
      .fn<(id: string, o: DiscardOptions) => Promise<DiscardOutcome>>()
      .mockResolvedValueOnce({ kind: "needsForce", risk: { kind: "unmergedCommits", count: 2 } })
      .mockResolvedValueOnce({ kind: "needsForce", risk: { kind: "uncommittedFiles", count: 4 } })
      .mockResolvedValueOnce(DISCARDED);
    const { result } = renderHook(() => useWorktreeDiscard(send));
    act(() => result.current.begin(SESSION));
    act(() => result.current.setDeleteBranch(true));
    await act(() => result.current.submit());
    await act(() => result.current.submit());
    expect(send).toHaveBeenNthCalledWith(2, "s1", {
      deleteBranch: true,
      forceDirty: false,
      forceUnmerged: true
    });
    await act(() => result.current.submit());
    expect(send).toHaveBeenNthCalledWith(3, "s1", {
      deleteBranch: true,
      forceDirty: true,
      forceUnmerged: true
    });
  });

  it("forgets accepted risks when a flow ends, so the next one starts without flags", async () => {
    const send = vi
      .fn<(id: string, o: DiscardOptions) => Promise<DiscardOutcome>>()
      .mockResolvedValueOnce({ kind: "needsForce", risk: { kind: "uncommittedFiles", count: 1 } })
      .mockResolvedValueOnce({ kind: "refused", code: "git_failed", message: "no" })
      .mockResolvedValueOnce(DISCARDED);
    const { result } = renderHook(() => useWorktreeDiscard(send));
    act(() => result.current.begin(SESSION));
    await act(() => result.current.submit());
    await act(() => result.current.submit());
    act(() => result.current.dismissNotice());
    act(() => result.current.begin(SESSION));
    await act(() => result.current.submit());
    expect(send).toHaveBeenLastCalledWith("s1", { deleteBranch: false, ...NONE });
  });

  it("sends nothing more when the second confirm is cancelled", async () => {
    const send = vi.fn(
      async (): Promise<DiscardOutcome> => ({
        kind: "needsForce",
        risk: { kind: "uncommittedFiles", count: 1 }
      })
    );
    const { result } = renderHook(() => useWorktreeDiscard(send));
    act(() => result.current.begin(SESSION));
    await act(() => result.current.submit());
    act(() => result.current.cancel());
    await act(() => result.current.submit());
    expect(send).toHaveBeenCalledTimes(1);
    expect(result.current.candidate).toBeNull();
  });

  it("reports a running turn and any other refusal as a notice", async () => {
    const send = vi
      .fn<(id: string, o: DiscardOptions) => Promise<DiscardOutcome>>()
      .mockResolvedValueOnce({ kind: "refused", code: "session_running", message: "busy" })
      .mockResolvedValueOnce({ kind: "refused", code: "git_failed", message: "git exploded" });
    const { result } = renderHook(() => useWorktreeDiscard(send));
    act(() => result.current.begin(SESSION));
    await act(() => result.current.submit());
    expect(result.current.notice).toBe("Stop the running turn first.");
    act(() => result.current.begin(SESSION));
    await act(() => result.current.submit());
    expect(result.current.notice).toBe("Could not discard the worktree — git exploded");
    act(() => result.current.dismissNotice());
    expect(result.current.notice).toBeNull();
  });

  it("turns a thrown request into a notice instead of hanging", async () => {
    const send = vi.fn(async (): Promise<DiscardOutcome> => {
      throw new Error("socket closed");
    });
    const { result } = renderHook(() => useWorktreeDiscard(send));
    act(() => result.current.begin(SESSION));
    await act(() => result.current.submit());
    expect(result.current.busy).toBe(false);
    expect(result.current.notice).toContain("socket closed");
  });
});

describe("discardNotice", () => {
  it("is silent for a clean discard and names a branch git kept", () => {
    expect(discardNotice(DISCARDED)).toBeNull();
    expect(
      discardNotice({
        kind: "discarded",
        branch: "mokun/a",
        branchDeleted: false,
        branchDeleteError: "checked out elsewhere"
      })
    ).toBe(
      "Worktree discarded, but the branch mokun/a could not be deleted — checked out elsewhere"
    );
  });
});
