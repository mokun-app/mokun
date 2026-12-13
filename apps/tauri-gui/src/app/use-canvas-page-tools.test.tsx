// @vitest-environment jsdom
import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ChatStore } from "../application/chat-store.js";
import { useCanvasPageTools } from "./use-canvas-page-tools.js";

function fakeStore(listing: unknown, liveSteps: unknown[] = [], messages: unknown[] = []) {
  const executeRaw = vi.fn(async () => ({ kind: "ok" as const, id: "1", result: listing }));
  const view = {
    focusedSessionId: "s1",
    stream: { liveTurn: liveSteps.length > 0 ? { steps: liveSteps } : null, messages }
  };
  const store = {
    executeRaw,
    getSnapshot: () => view,
    subscribe: () => () => undefined
  } as unknown as ChatStore;
  return { store, executeRaw };
}

const listing = {
  units: [
    {
      sessionId: "s1",
      unit: "artifacts/deck",
      pages: [{ ref: "artifacts/deck/index.html", absolutePath: "/d/index.html" }],
      exports: ["pdf", "pptx"]
    }
  ]
};

describe("useCanvasPageTools", () => {
  it("reads the chat's page listing again when the file or the run changes", async () => {
    const { store, executeRaw } = fakeStore(listing);
    const exportArtifact = vi.fn(async () => null);
    const { result, rerender } = renderHook(
      (props: { revision: number; generating: boolean }) =>
        useCanvasPageTools({
          chatStore: store,
          sessionId: "s1",
          listsUnits: true,
          exportArtifact,
          ...props
        }),
      { initialProps: { revision: 1, generating: false } }
    );
    await waitFor(() => expect(result.current.units).toHaveLength(1));
    expect(executeRaw).toHaveBeenCalledWith("listChatArtifactPreviews", { sessionId: "s1" });
    expect(result.current.units[0]?.exports).toEqual(["pdf", "pptx"]);
    expect(result.current.exportArtifact).toBe(exportArtifact);
    rerender({ revision: 2, generating: false });
    rerender({ revision: 2, generating: true });
    await waitFor(() => expect(executeRaw).toHaveBeenCalledTimes(3));
  });

  it("hands over the page the focused chat is writing", () => {
    const { store } = fakeStore(listing, [
      {
        phase: "running",
        designDraft: { ref: "artifacts/deck/index.html", revision: 3, startedAt: 1 }
      }
    ]);
    const { result } = renderHook(() =>
      useCanvasPageTools({
        chatStore: store,
        sessionId: "s1",
        revision: 0,
        generating: true,
        listsUnits: true,
        exportArtifact: async () => null
      })
    );
    expect(result.current.draft).toEqual({
      sessionId: "s1",
      ref: "artifacts/deck/index.html",
      revision: 3
    });
  });

  it("names no units without a chat, and no draft while nothing is written", () => {
    const { store, executeRaw } = fakeStore(listing);
    const { result } = renderHook(() =>
      useCanvasPageTools({
        chatStore: store,
        sessionId: null,
        revision: 0,
        generating: false,
        listsUnits: true,
        exportArtifact: async () => null
      })
    );
    expect(result.current.units).toEqual([]);
    expect(result.current.draft).toBeNull();
    expect(executeRaw).not.toHaveBeenCalled();
  });

  it("reads no chat listing for a code session, and still hands over its draft", () => {
    const { store, executeRaw } = fakeStore(listing, [
      {
        phase: "running",
        designDraft: { ref: ".mokun/mockups/home/index.html", revision: 2, startedAt: 1 }
      }
    ]);
    const { result } = renderHook(() =>
      useCanvasPageTools({
        chatStore: store,
        sessionId: "s1",
        revision: 0,
        generating: true,
        listsUnits: false,
        exportArtifact: async () => null
      })
    );
    expect(executeRaw).not.toHaveBeenCalled();
    expect(result.current.units).toEqual([]);
    expect(result.current.draft).toEqual({
      sessionId: "s1",
      ref: ".mokun/mockups/home/index.html",
      revision: 2
    });
  });

  it("follows a sub-agent's page when it is the pinned one, else the first being written", () => {
    const childRun = {
      id: "run",
      order: 2,
      role: "system",
      subAgentRun: {
        agentId: "a",
        status: "running",
        steps: [
          {
            id: "w1",
            phase: "running",
            designDraft: { ref: "artifacts/dir/a.html", revision: 2, startedAt: 1 }
          },
          {
            id: "w2",
            phase: "running",
            designDraft: { ref: "artifacts/dir/b.html", revision: 5, startedAt: 1 }
          }
        ]
      }
    };
    const { store } = fakeStore(listing, [], [childRun]);
    const draftFor = (pinnedRef: string | null) =>
      renderHook(() =>
        useCanvasPageTools({
          chatStore: store,
          sessionId: "s1",
          revision: 0,
          generating: true,
          listsUnits: false,
          exportArtifact: async () => null,
          pinnedRef
        })
      ).result.current.draft;
    // Newest step first: the pinned page's own draft wins over it.
    expect(draftFor("artifacts/dir/a.html")).toMatchObject({
      ref: "artifacts/dir/a.html",
      revision: 2
    });
    expect(draftFor("artifacts/dir/b.html")).toMatchObject({
      ref: "artifacts/dir/b.html",
      revision: 5
    });
    expect(draftFor(null)).toMatchObject({ ref: "artifacts/dir/b.html" });
  });
});
