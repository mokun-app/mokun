// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import type { ChatStore, ShellChatView } from "../application/chat-store.js";
import { INITIAL_INSPECTOR } from "../application/inspector-store.js";
import { useGitChanges } from "./use-git-changes.js";

const view = (changedFiles: number) =>
  ({
    connection: "ready",
    stream: {
      workspaceRoot: "/Users/me/garden",
      scalars: { gitStrip: { root: "/Users/me/garden", repoName: "garden", changedFiles } }
    }
  }) as unknown as ShellChatView;

describe("useGitChanges", () => {
  it("re-reads the list as soon as the git strip's counts move", async () => {
    const executeRaw = vi.fn(async () => ({ kind: "ok" as const, result: {} }));
    const chatStore = { executeRaw } as unknown as ChatStore;
    const setInspector = vi.fn();
    const hook = renderHook(
      ({ files }) => useGitChanges(chatStore, view(files), "code", INITIAL_INSPECTOR, setInspector),
      { initialProps: { files: 2 } }
    );
    // The probe for the workspace and the open panel's first load.
    await waitFor(() => expect(executeRaw).toHaveBeenCalledTimes(2));
    hook.rerender({ files: 2 });
    expect(executeRaw).toHaveBeenCalledTimes(2);
    hook.rerender({ files: 1 });
    await waitFor(() => expect(executeRaw).toHaveBeenCalledTimes(3));
  });
});
