// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ChatStore, ShellChatView } from "../application/chat-store.js";
import type { StorageLike } from "../application/storage.js";
import type { DeepLinkBridge } from "../infrastructure/tauri/deep-link-bridge.js";
import { useAgentDeepLink, type AgentDeepLinkInput } from "./use-agent-deep-link.js";

const background = vi.hoisted(() => ({
  execute: vi.fn(),
  status: vi.fn()
}));
vi.mock("../infrastructure/tauri/desktop-bridge.js", () => ({
  backgroundChatExecute: background.execute,
  backgroundChatStatus: background.status
}));

const digest = {
  name: "digest",
  title: "Morning digest",
  description: "d",
  prompt: "p",
  source: "project",
  readOnly: false,
  triggers: [],
  grants: []
};

const ok = (result: unknown) => Promise.resolve({ kind: "ok" as const, id: "1", result });

function memoryStorage(): StorageLike {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key)
  };
}

/** A code project is in front: the runtime serving the window is a code runtime. */
function setup(foreground: (method: string) => unknown) {
  const calls: string[] = [];
  const executeRaw = vi.fn((method: string) => {
    calls.push(method);
    return ok(foreground(method));
  });
  let deliver: (url: string) => void = () => {};
  const bridge: DeepLinkBridge = {
    subscribe: (handler) => {
      deliver = handler;
      return Promise.resolve(() => {});
    }
  };
  const input: AgentDeepLinkInput = {
    enabled: true,
    chatStore: { executeRaw } as unknown as ChatStore,
    view: { connection: "ready" } as unknown as ShellChatView,
    projects: [{ id: "p1", name: "Alpha", workspaceRoot: "/a" }],
    activeProjectId: null,
    codeInFront: true,
    selectSession: vi.fn().mockResolvedValue(undefined),
    openChatProject: vi.fn(),
    workspaceRoot: "/work/code",
    leave: vi.fn(),
    reviewAgent: vi.fn(),
    bridge,
    storage: memoryStorage()
  };
  return { input, calls, send: (url: string) => deliver(url) };
}

beforeEach(() => {
  background.execute.mockReset();
  background.status.mockReset();
});

describe("a link on the Code tab", () => {
  it("starts a chat project's agent through the background chat runtime, never in the workspace", async () => {
    background.status.mockResolvedValue({ keepAlive: true });
    background.execute.mockImplementation((method: string) =>
      ok(
        method === "listAgents"
          ? { success: true, projectId: "p1", agents: [digest] }
          : { success: true, sessionId: "bg-run" }
      )
    );
    const { input, calls, send } = setup(() => ({ success: true, agents: [] }));
    const { result } = renderHook(() => useAgentDeepLink(input));
    act(() => send("mokun://agent/run?name=digest&project=Alpha"));
    await waitFor(() => expect(result.current.pending?.agent.name).toBe("digest"));
    act(() => result.current.confirm());
    await waitFor(() =>
      expect(result.current.notice).toMatch(/“Morning digest” was started in the background/)
    );
    expect(background.execute).toHaveBeenCalledWith(
      "runAgent",
      expect.objectContaining({ name: "digest", projectId: "p1", external: true })
    );
    // The code runtime saw neither the listing nor the start; its chat cannot be opened from here.
    expect(calls).toEqual([]);
    expect(input.selectSession).not.toHaveBeenCalled();
  });

  it("says so when no chat runtime can be reached, and starts nothing", async () => {
    background.status.mockResolvedValue(null);
    background.execute.mockImplementation(() =>
      ok({ success: true, projectId: "p1", agents: [digest] })
    );
    const { input, send } = setup(() => ({ success: true, agents: [] }));
    const { result } = renderHook(() => useAgentDeepLink(input));
    act(() => send("mokun://agent/run?name=digest&project=Alpha"));
    await waitFor(() => expect(result.current.pending).not.toBeNull());
    act(() => result.current.confirm());
    await waitFor(() => expect(result.current.notice).toMatch(/belongs to the chat space/));
    expect(background.execute).not.toHaveBeenCalledWith("runAgent", expect.anything());
  });

  it("finds an app-wide agent in the chat runtime when the workspace has none of that name", async () => {
    background.status.mockResolvedValue({});
    background.execute.mockImplementation((method: string) =>
      ok(
        method === "listAgents"
          ? { success: true, projectId: "shared", agents: [{ ...digest, source: "user" }] }
          : { success: true, sessionId: "bg-run" }
      )
    );
    const { input, calls, send } = setup(() => ({ success: true, projectId: null, agents: [] }));
    const { result } = renderHook(() => useAgentDeepLink(input));
    act(() => send("mokun://agent/run?name=digest"));
    await waitFor(() => expect(result.current.pending?.agent.name).toBe("digest"));
    act(() => result.current.confirm());
    await waitFor(() => expect(result.current.notice).toMatch(/started in the background/));
    expect(calls).toEqual(["listAgents"]);
  });

  it("starts the workspace's own agent in the code runtime, and sends a wrong_runtime refusal on", async () => {
    background.status.mockResolvedValue({});
    background.execute.mockImplementation(() => ok({ success: true, sessionId: "bg-run" }));
    const own = setup((method) =>
      method === "listAgents"
        ? { success: true, projectId: null, agents: [digest] }
        : { success: true, sessionId: "code-run" }
    );
    const first = renderHook(() => useAgentDeepLink(own.input));
    act(() => own.send("mokun://agent/run?name=digest"));
    await waitFor(() => expect(first.result.current.pending).not.toBeNull());
    act(() => first.result.current.confirm());
    await waitFor(() => expect(own.input.selectSession).toHaveBeenCalledWith("code-run"));
    first.unmount();

    const refused = setup((method) =>
      method === "listAgents"
        ? { success: true, projectId: null, agents: [digest] }
        : { success: false, error: "belongs to the chat runtime", errorCode: "wrong_runtime" }
    );
    const second = renderHook(() => useAgentDeepLink(refused.input));
    act(() => refused.send("mokun://agent/run?name=digest"));
    await waitFor(() => expect(second.result.current.pending).not.toBeNull());
    act(() => second.result.current.confirm());
    await waitFor(() => expect(second.result.current.notice).toMatch(/started in the background/));
    expect(refused.input.selectSession).not.toHaveBeenCalled();
  });
});
