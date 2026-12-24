// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ChatStore } from "../application/chat-store.js";
import { useKeptWorktrees } from "./use-kept-worktrees.js";

const row = {
  id: "subagent-a",
  projectRoot: "/work/orchard",
  path: "/work/orchard/.mokun/worktrees/subagent-a",
  keptAt: "2026-12-20T09:30:00.000Z",
  reasons: [],
  sizeBytes: 10,
  sizeComplete: true
};

function store(discardResult: unknown) {
  const executeRaw = vi.fn(async (method: string) => ({
    kind: "ok" as const,
    result:
      method === "listKeptWorktrees"
        ? { success: true, worktrees: [row] }
        : (discardResult as object)
  }));
  return { executeRaw } as unknown as ChatStore & { executeRaw: typeof executeRaw };
}

const otherRoots: string[] = [];

describe("useKeptWorktrees", () => {
  it("lists only while the project's runtime is connected", async () => {
    const chatStore = store({ success: true });
    const { result, rerender } = renderHook(
      ({ connected }) =>
        useKeptWorktrees({ chatStore, connected, root: "/work/orchard", otherRoots }),
      { initialProps: { connected: true } }
    );
    await waitFor(() => expect(result.current.entries).toHaveLength(1));
    rerender({ connected: false });
    expect(result.current.entries).toEqual([]);
  });

  it("says why a running sub-agent's copy stays", async () => {
    const chatStore = store({ success: false, code: "running" });
    const { result } = renderHook(() =>
      useKeptWorktrees({ chatStore, connected: true, root: "/work/orchard", otherRoots })
    );
    await waitFor(() => expect(result.current.entries).toHaveLength(1));
    act(() => result.current.discard(result.current.entries[0]!));
    await waitFor(() =>
      expect(result.current.failure).toBe("The sub-agent is still working, so its copy stays.")
    );
    expect(chatStore.executeRaw).toHaveBeenCalledWith("discardKeptWorktree", { id: "subagent-a" });
  });
});
