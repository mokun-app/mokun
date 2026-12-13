// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ChatStore, ShellChatView } from "../application/chat-store.js";
import { AGENT_LINK_CONSENT_KEY } from "../application/agent-link-consent.js";
import type { StorageLike } from "../application/storage.js";
import type { DeepLinkBridge } from "../infrastructure/tauri/deep-link-bridge.js";
import { useAgentDeepLink, type AgentDeepLinkInput } from "./use-agent-deep-link.js";

const morning = {
  name: "morning",
  title: "Morning overview",
  description: "d",
  prompt: "p",
  source: "project",
  readOnly: false,
  triggers: [],
  grants: []
};

function memoryStorage(): StorageLike {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key)
  };
}

const LINK = "mokun://agent/run?name=morning&text=only%20the%20urgent";

function setup(
  options: {
    connection?: string;
    listFails?: boolean;
    runFails?: boolean;
    storage?: StorageLike;
    workspaceRoot?: string;
    projectId?: string | null;
    digest?: string;
    trust?: string;
    runBlocked?: boolean;
    source?: string;
  } = {}
) {
  const calls: Array<[string, unknown]> = [];
  const executeRaw = vi.fn((method: string, params?: unknown) => {
    calls.push([method, params]);
    const result =
      method === "listAgents"
        ? options.listFails
          ? { success: false, error: "offline" }
          : {
              success: true,
              projectId: options.projectId === undefined ? "p1" : options.projectId,
              agents: [
                {
                  ...morning,
                  ...(options.source ? { source: options.source } : {}),
                  ...(options.digest ? { trustDigest: options.digest } : {}),
                  ...(options.trust ? { trust: options.trust } : {})
                }
              ]
            }
        : method === "runAgent"
          ? options.runBlocked
            ? {
                success: false,
                error: "blocked: needs_trust:morning",
                blocked: { problems: [{ code: "needs_trust", subject: "morning" }] }
              }
            : options.runFails
              ? { success: false, error: "No model" }
              : { success: true, sessionId: "run1" }
          : { success: true };
    return Promise.resolve({ kind: "ok" as const, id: "1", result });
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
    view: { connection: options.connection ?? "ready" } as unknown as ShellChatView,
    projects: [{ id: "p1", name: "Alpha", workspaceRoot: "/a" }],
    activeProjectId: "p1",
    codeInFront: false,
    selectSession: vi.fn().mockResolvedValue(undefined),
    openChatProject: vi.fn(),
    workspaceRoot: options.workspaceRoot ?? "/work/a",
    leave: vi.fn(),
    reviewAgent: vi.fn(),
    bridge,
    storage: options.storage ?? memoryStorage()
  };
  return { input, calls, send: (url: string) => deliver(url) };
}

describe("useAgentDeepLink", () => {
  it("asks the first time per agent, then runs it as an external start and opens the chat", async () => {
    const { input, calls, send } = setup();
    const { result } = renderHook(() => useAgentDeepLink(input));
    await waitFor(() => expect(calls).toEqual([]));
    act(() => send(LINK));
    await waitFor(() => expect(result.current.pending?.agent.name).toBe("morning"));
    expect(result.current.pending?.text).toBe("only the urgent");
    expect(calls.some(([method]) => method === "runAgent")).toBe(false);

    act(() => result.current.confirm());
    await waitFor(() => expect(input.selectSession).toHaveBeenCalledWith("run1"));
    expect(calls.find(([method]) => method === "runAgent")?.[1]).toEqual({
      name: "morning",
      projectId: "p1",
      extraText: "only the urgent",
      external: true
    });
    expect(result.current.pending).toBeNull();
    // A yes to a link with text is a yes to that text only: nothing is remembered.
    expect(input.storage?.getItem(AGENT_LINK_CONSENT_KEY)).toBeNull();
  });

  it("keeps a second link waiting behind the first question instead of replacing it", async () => {
    const { input, calls, send } = setup();
    const { result } = renderHook(() => useAgentDeepLink(input));
    act(() => send("mokun://agent/run?name=morning&text=first"));
    await waitFor(() => expect(result.current.pending?.text).toBe("first"));
    act(() => send("mokun://agent/run?name=morning&text=second"));
    await waitFor(() =>
      expect(calls.filter(([method]) => method === "listAgents")).toHaveLength(2)
    );
    expect(result.current.pending?.text).toBe("first");
    act(() => result.current.cancel());
    await waitFor(() => expect(result.current.pending?.text).toBe("second"));
    act(() => result.current.confirm());
    await waitFor(() =>
      expect(calls.find(([method]) => method === "runAgent")?.[1]).toMatchObject({
        extraText: "second"
      })
    );
    expect(result.current.pending).toBeNull();
  });

  it("asks again for a link with text even when the agent is remembered", async () => {
    const storage = memoryStorage();
    const first = setup({ storage });
    const a = renderHook(() => useAgentDeepLink(first.input));
    act(() => first.send("mokun://agent/run?name=morning"));
    await waitFor(() => expect(a.result.current.pending).not.toBeNull());
    act(() => a.result.current.confirm());
    await waitFor(() => expect(first.input.selectSession).toHaveBeenCalled());
    act(() => first.send(LINK));
    await waitFor(() => expect(a.result.current.pending?.text).toBe("only the urgent"));
  });

  it("asks again for the same handle in another Code workspace or after the file changed", async () => {
    const storage = memoryStorage();
    const first = setup({ storage, projectId: null, workspaceRoot: "/work/a", digest: "d1" });
    const a = renderHook(() => useAgentDeepLink(first.input));
    act(() => first.send("mokun://agent/run?name=morning"));
    await waitFor(() => expect(a.result.current.pending).not.toBeNull());
    act(() => a.result.current.confirm());
    await waitFor(() => expect(first.input.selectSession).toHaveBeenCalled());
    a.unmount();

    for (const other of [
      { workspaceRoot: "/work/b", digest: "d1" },
      { workspaceRoot: "/work/a", digest: "d2" }
    ]) {
      const next = setup({ storage, projectId: null, ...other });
      const b = renderHook(() => useAgentDeepLink(next.input));
      act(() => next.send("mokun://agent/run?name=morning"));
      await waitFor(() => expect(b.result.current.pending).not.toBeNull());
      b.unmount();
    }
  });

  it("runs a remembered agent at once without asking", async () => {
    const storage = memoryStorage();
    const first = setup({ storage });
    const a = renderHook(() => useAgentDeepLink(first.input));
    act(() => first.send("mokun://agent/run?name=morning"));
    await waitFor(() => expect(a.result.current.pending).not.toBeNull());
    act(() => a.result.current.confirm());
    await waitFor(() => expect(first.input.selectSession).toHaveBeenCalled());
    a.unmount();

    const second = setup({ storage });
    const b = renderHook(() => useAgentDeepLink(second.input));
    act(() => second.send("mokun://agent/run?name=morning"));
    await waitFor(() => expect(second.input.selectSession).toHaveBeenCalledWith("run1"));
    expect(b.result.current.pending).toBeNull();
  });

  it("starts nothing when the user says no, and asks again next time", async () => {
    const { input, calls, send } = setup();
    const { result } = renderHook(() => useAgentDeepLink(input));
    act(() => send(LINK));
    await waitFor(() => expect(result.current.pending).not.toBeNull());
    act(() => result.current.cancel());
    expect(result.current.pending).toBeNull();
    expect(calls.some(([method]) => method === "runAgent")).toBe(false);
    expect(input.storage?.getItem(AGENT_LINK_CONSENT_KEY)).toBeNull();
  });

  it("explains an agent that does not exist and ignores links that are not agent runs", async () => {
    const { input, calls, send } = setup();
    const { result } = renderHook(() => useAgentDeepLink(input));
    act(() => send("mokun://agent/run?name=ghost"));
    await waitFor(() =>
      expect(result.current.notice).toBe("No automation named “ghost” was found.")
    );
    act(() => result.current.dismissNotice());
    expect(result.current.notice).toBeNull();
    const before = calls.length;
    act(() => send("mokun://settings/open"));
    await Promise.resolve();
    expect(calls).toHaveLength(before);
  });

  it("shows why the runtime refused the start", async () => {
    const { input, send } = setup({ runFails: true });
    const { result } = renderHook(() => useAgentDeepLink(input));
    act(() => send(LINK));
    await waitFor(() => expect(result.current.pending).not.toBeNull());
    act(() => result.current.confirm());
    await waitFor(() =>
      expect(result.current.notice).toBe("The run could not be started. No model")
    );
    expect(input.selectSession).not.toHaveBeenCalled();
  });

  it("sends a link to an untrusted agent to the trust card instead of a dead end", async () => {
    for (const trust of ["untrusted", "changed"]) {
      const storage = memoryStorage();
      const { input, calls, send } = setup({ trust, storage });
      const { result, unmount } = renderHook(() => useAgentDeepLink(input));
      act(() => send("mokun://agent/run?name=morning"));
      await waitFor(() => expect(result.current.pending?.needsTrust).toBe(true));
      act(() => result.current.confirm());
      expect(input.reviewAgent).toHaveBeenCalledWith("morning");
      expect(calls.some(([method]) => method === "runAgent")).toBe(false);
      // Reviewing is not consent to start from links.
      expect(storage.getItem(AGENT_LINK_CONSENT_KEY)).toBeNull();
      unmount();
    }
  });

  it("switches to the agent's project before opening its trust card", async () => {
    const { input, send } = setup({ trust: "untrusted", projectId: "p2" });
    input.projects = [
      { id: "p1", name: "Alpha", workspaceRoot: "/a" },
      { id: "p2", name: "Beta", workspaceRoot: "/b" }
    ];
    const { result, rerender } = renderHook(
      (props: AgentDeepLinkInput) => useAgentDeepLink(props),
      {
        initialProps: input
      }
    );
    act(() => send("mokun://agent/run?name=morning&project=Beta"));
    await waitFor(() => expect(result.current.pending?.needsTrust).toBe(true));
    act(() => result.current.confirm());
    expect(input.openChatProject).toHaveBeenCalledWith("/b", "Beta");
    expect(input.reviewAgent).not.toHaveBeenCalled();
    rerender({ ...input, activeProjectId: "p2" });
    expect(input.reviewAgent).toHaveBeenCalledWith("morning");
  });

  it("does not run an untrusted agent from a remembered link", async () => {
    const storage = memoryStorage();
    const first = setup({ storage, digest: "d1" });
    const a = renderHook(() => useAgentDeepLink(first.input));
    act(() => first.send("mokun://agent/run?name=morning"));
    await waitFor(() => expect(a.result.current.pending).not.toBeNull());
    act(() => a.result.current.confirm());
    await waitFor(() => expect(first.input.selectSession).toHaveBeenCalled());
    a.unmount();
    const second = setup({ storage, digest: "d1", trust: "changed" });
    const b = renderHook(() => useAgentDeepLink(second.input));
    act(() => second.send("mokun://agent/run?name=morning"));
    await waitFor(() => expect(b.result.current.pending?.needsTrust).toBe(true));
    expect(second.input.selectSession).not.toHaveBeenCalled();
  });

  it("offers the trust card when the runtime refuses a start for trust", async () => {
    const { input, send } = setup({ runBlocked: true });
    const { result } = renderHook(() => useAgentDeepLink(input));
    act(() => send("mokun://agent/run?name=morning"));
    await waitFor(() => expect(result.current.pending).not.toBeNull());
    act(() => result.current.confirm());
    await waitFor(() => expect(result.current.pending?.needsTrust).toBe(true));
    expect(result.current.notice).toBeNull();
    act(() => result.current.confirm());
    expect(input.reviewAgent).toHaveBeenCalledWith("morning");
  });

  it("keeps the same handle from another source apart from a remembered one", async () => {
    const storage = memoryStorage();
    const first = setup({ storage, digest: "d1" });
    const a = renderHook(() => useAgentDeepLink(first.input));
    act(() => first.send("mokun://agent/run?name=morning"));
    await waitFor(() => expect(a.result.current.pending).not.toBeNull());
    act(() => a.result.current.confirm());
    await waitFor(() => expect(first.input.selectSession).toHaveBeenCalled());
    a.unmount();
    const imported = setup({ storage, digest: "d1", source: "claude" });
    const b = renderHook(() => useAgentDeepLink(imported.input));
    act(() => imported.send("mokun://agent/run?name=morning"));
    await waitFor(() => expect(b.result.current.pending).not.toBeNull());
    expect(imported.input.selectSession).not.toHaveBeenCalled();
  });

  it("holds a link back until the runtime is connected", async () => {
    const waiting = setup({ connection: "connecting" });
    const { result, rerender } = renderHook(
      (props: AgentDeepLinkInput) => useAgentDeepLink(props),
      {
        initialProps: waiting.input
      }
    );
    act(() => waiting.send(LINK));
    await Promise.resolve();
    expect(waiting.calls).toEqual([]);
    rerender({ ...waiting.input, view: { connection: "ready" } as unknown as ShellChatView });
    await waitFor(() => expect(result.current.pending).not.toBeNull());
  });
});
