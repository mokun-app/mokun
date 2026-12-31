// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { composerDraftOf } from "../application/composer-drafts.js";
import type { ChatStore, ShellChatView } from "../application/chat-store.js";
import { useSessionCommands } from "./use-session-commands.js";

type Call = { method: string; params: unknown };

function fakeStore(rows: Record<string, unknown[]>) {
  const calls: Call[] = [];
  const store = {
    executeRaw: vi.fn(async (method: string, params?: unknown) => {
      calls.push({ method, params });
      if (method === "listSessions") {
        const scope = (params as { scope?: string } | undefined)?.scope ?? "focused";
        return { kind: "ok", id: "1", result: { sessions: rows[scope] ?? [] } };
      }
      if (method === "moveSessionToProject") {
        return {
          kind: "ok",
          id: "1",
          result: {
            success: true,
            sessionId: "a",
            projectId: "kitchen",
            projectRoot: "/d/kitchen",
            movedFiles: true,
            droppedFolders: [],
            keptFilesLeft: []
          }
        };
      }
      if (method === "forkSession") {
        const result = { success: true, sessionId: "copy", draft: "sort the seeds" };
        return { kind: "ok", id: "1", result };
      }
      return { kind: "ok", id: "1", result: { success: true } };
    }),
    command: vi.fn(async (method: string, params?: unknown) => {
      calls.push({ method, params });
      return { kind: "done", result: { sessionId: "fresh" } };
    }),
    execute: vi.fn(async () => true),
    adoptCreatedSession: vi.fn()
  };
  return { store: store as unknown as ChatStore, calls };
}

const view = {
  connection: "ready",
  sessionListRevision: 0,
  focusedSessionId: null
} as unknown as ShellChatView;
const row = (id: string, projectId: string) => ({ id, title: id, updatedAt: 1, projectId });

describe("useSessionCommands", () => {
  it("lists every project's chats for the chat tree and keeps the focused list apart", async () => {
    const { store, calls } = fakeStore({
      all: [row("a", "garden"), row("b", "default-chat")],
      focused: [{ id: "x", title: "x", updatedAt: 1 }]
    });
    const { result, rerender } = renderHook(({ tree }) => useSessionCommands(store, view, tree), {
      initialProps: { tree: true }
    });
    await act(() => result.current.refreshSessions());
    expect(calls.find((c) => c.method === "listSessions")?.params).toEqual({ scope: "all" });
    expect(result.current.sessions.sessions.map((s) => s.id)).toEqual(["a", "b"]);

    rerender({ tree: false });
    await waitFor(() => expect(result.current.sessions.sessions.map((s) => s.id)).toEqual(["x"]));
    expect(calls.filter((c) => c.method === "listSessions").at(-1)?.params).toBeUndefined();

    // The all-projects list is still there, untouched by the focused refresh.
    rerender({ tree: true });
    expect(result.current.sessions.sessions.map((s) => s.id)).toEqual(["a", "b"]);
  });

  it("starts a chat of the tree in the shared space, or in the project that asks", async () => {
    const { store, calls } = fakeStore({ all: [] });
    const { result } = renderHook(() => useSessionCommands(store, view, true));
    await act(() => result.current.createSession());
    await act(() => result.current.createSession({ chatProjectId: "garden" }));
    await act(() => result.current.createSession({ incognito: true }));
    const created = calls.filter((c) => c.method === "createSession").map((c) => c.params);
    expect(created).toEqual([
      { chatProjectId: "default-chat" },
      { chatProjectId: "garden" },
      { incognito: true }
    ]);
    expect(result.current.sessions.sessions.find((s) => s.id === "fresh")?.projectId).toBe(
      "garden"
    );
  });

  it("leaves a forked message's text in the new chat's composer", async () => {
    const { store, calls } = fakeStore({});
    const { result } = renderHook(() => useSessionCommands(store, view, false));
    await act(() => result.current.forkSession("u2"));
    expect(calls[0]).toEqual({ method: "forkSession", params: { messageId: "u2" } });
    expect(composerDraftOf("copy")).toBe("sort the seeds");
  });

  it("leaves Code's chat to the runtime's default", async () => {
    const { store, calls } = fakeStore({});
    const { result } = renderHook(() => useSessionCommands(store, view, false));
    await act(() => result.current.createSession());
    expect(calls.find((c) => c.method === "createSession")?.params).toBeUndefined();
  });

  it("moves a chat: sends the ids, keeps the selection and re-lists", async () => {
    const { store, calls } = fakeStore({ all: [row("a", "garden")] });
    const { result } = renderHook(() => useSessionCommands(store, view, true));
    await act(() => result.current.refreshSessions());
    await act(() => result.current.selectSession("a"));
    let outcome: Awaited<ReturnType<typeof result.current.moveSession>> | undefined;
    await act(async () => {
      outcome = await result.current.moveSession("a", "kitchen", true);
    });
    expect(outcome?.kind).toBe("moved");
    expect(calls.find((c) => c.method === "moveSessionToProject")?.params).toEqual({
      sessionId: "a",
      projectId: "kitchen",
      copyMemories: true
    });
    expect(result.current.sessions.selectedSessionId).toBe("a");
  });
});
