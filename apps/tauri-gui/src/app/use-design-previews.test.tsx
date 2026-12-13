// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ChatStore } from "../application/chat-store.js";
import type { ShellChatView } from "../application/chat-store-view.js";
import { useDesignPreviews } from "./use-design-previews.js";

const PAGE = { ref: "artifacts/site/index.html", absolutePath: "/c/s1/index.html", modifiedAt: 1 };

function store(listing: { pages: unknown[] }) {
  const executeRaw = vi.fn(async () => ({
    kind: "ok" as const,
    result: {
      success: true,
      units: [{ sessionId: "s1", unit: "artifacts/site", modifiedAt: 1, pages: listing.pages }]
    }
  }));
  return { chatStore: { executeRaw } as unknown as ChatStore, executeRaw };
}

const view = (revision: number) =>
  ({
    focusedSessionId: "s1",
    connection: "ready",
    stream: { workspaceFilesRevision: revision }
  }) as unknown as ShellChatView;

function mount(chatStore: ChatStore, projectId: string | null = "p1") {
  return renderHook(
    (props: { revision: number; projectId: string | null }) =>
      useDesignPreviews({
        chatStore,
        view: view(props.revision),
        active: true,
        projectId: props.projectId
      }),
    { initialProps: { revision: 0, projectId } }
  );
}

describe("useDesignPreviews focus", () => {
  it("wishes for the keyboard when a project opens on pages", async () => {
    const { chatStore } = store({ pages: [PAGE] });
    const hook = mount(chatStore);
    await waitFor(() => expect(hook.result.current.focus.wish).toBe(true));
    act(() => hook.result.current.focus.onTaken());
    expect(hook.result.current.focus.wish).toBe(false);
  });

  it("leaves the composer its focus for a page written into a project that opened empty", async () => {
    const empty = store({ pages: [] });
    const hook = mount(empty.chatStore);
    await waitFor(() => expect(empty.executeRaw).toHaveBeenCalledTimes(1));
    await act(async () => undefined);
    empty.executeRaw.mockImplementation(async () => ({
      kind: "ok" as const,
      result: {
        success: true,
        units: [{ sessionId: "s1", unit: "artifacts/site", modifiedAt: 1, pages: [PAGE] }]
      }
    }));
    hook.rerender({ revision: 1, projectId: "p1" });
    await waitFor(() => expect(hook.result.current.units).toHaveLength(1));
    expect(hook.result.current.selected).not.toBeNull();
    expect(hook.result.current.focus.wish).toBe(false);
  });

  it("wishes again when the user picks another page, and drops the wish on a project switch", async () => {
    const { chatStore } = store({ pages: [PAGE] });
    const hook = mount(chatStore);
    await waitFor(() => expect(hook.result.current.focus.wish).toBe(true));
    act(() => hook.result.current.focus.onTaken());
    act(() => hook.result.current.selectPage(hook.result.current.selectedPageId ?? ""));
    expect(hook.result.current.focus.wish).toBe(true);
    hook.rerender({ revision: 0, projectId: null });
    await waitFor(() => expect(hook.result.current.focus.wish).toBe(false));
  });
});
