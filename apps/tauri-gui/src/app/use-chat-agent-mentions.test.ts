// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ChatStore } from "../application/chat-store.js";
import { useChatAgentMentions, type ChatAgentMentionsInput } from "./use-chat-agent-mentions.js";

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

function setup(overrides: Partial<ChatAgentMentionsInput> = {}, runFails = false) {
  const calls: Array<[string, unknown]> = [];
  const executeRaw = vi.fn((method: string, params?: unknown) => {
    calls.push([method, params]);
    const result =
      method === "listAgents"
        ? { success: true, projectId: "p1", agents: [morning] }
        : method === "runAgent"
          ? runFails
            ? { success: false, error: "No model" }
            : { success: true, sessionId: "run1" }
          : { success: true };
    return Promise.resolve({ kind: "ok" as const, id: "1", result });
  });
  const input: ChatAgentMentionsInput = {
    chatStore: { executeRaw } as unknown as ChatStore,
    ready: true,
    statusValue: undefined,
    focusedSessionId: "s1",
    activeProjectId: "p1",
    projects: [{ id: "p1", name: "Alpha", workspaceRoot: "/a" }],
    selectSession: vi.fn().mockResolvedValue(undefined),
    openChatProject: vi.fn(),
    ...overrides
  };
  return { input, calls };
}

describe("useChatAgentMentions", () => {
  it("lists the catalog once connected, not before", async () => {
    const idle = setup({ ready: false });
    renderHook(() => useChatAgentMentions(idle.input));
    expect(idle.calls).toEqual([]);
    const live = setup();
    const { result } = renderHook(() => useChatAgentMentions(live.input));
    await waitFor(() => expect(result.current.agents).toHaveLength(1));
  });

  it("offers only the served project's catalog: nothing from the old one while the new loads", async () => {
    const first = setup();
    let release: () => void = () => {};
    const { result, rerender } = renderHook(
      (props: ChatAgentMentionsInput) => useChatAgentMentions(props),
      { initialProps: first.input }
    );
    await waitFor(() => expect(result.current.agents).toHaveLength(1));
    // The next project's list is still on its way.
    (
      first.input.chatStore as unknown as { executeRaw: ReturnType<typeof vi.fn> }
    ).executeRaw.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = () =>
            resolve({
              kind: "ok",
              id: "2",
              result: { success: true, projectId: "p2", agents: [{ ...morning, name: "other" }] }
            });
        })
    );
    rerender({ ...first.input, activeProjectId: "p2" });
    expect(result.current.agents).toHaveLength(0);
    expect(result.current.intercept("@morning hi")).toBeNull();
    await act(async () => {
      release();
    });
    await waitFor(() =>
      expect(result.current.agents.map((agent) => agent.name)).toEqual(["other"])
    );
  });

  it("leaves a message that is not an @agent start to the chat", async () => {
    const { input } = setup();
    const { result } = renderHook(() => useChatAgentMentions(input));
    await waitFor(() => expect(result.current.agents).toHaveLength(1));
    expect(result.current.intercept("hello @morning")).toBeNull();
    expect(result.current.intercept("@stranger hi")).toBeNull();
  });

  it("starts the run with the rest as extra input, the drafts and the chat it was typed in", async () => {
    const { input, calls } = setup();
    const { result } = renderHook(() => useChatAgentMentions(input));
    await waitFor(() => expect(result.current.agents).toHaveLength(1));
    const attachments = {
      prepareSend: vi.fn(() => ({ ok: true as const, ids: ["att1"] })),
      settleSend: vi.fn()
    };

    let outcome: unknown;
    await act(async () => {
      outcome = await result.current.intercept("@morning only the urgent ones", attachments);
    });
    expect(outcome).toEqual({ ok: true, queued: false });
    expect(calls.find(([method]) => method === "runAgent")?.[1]).toEqual({
      name: "morning",
      projectId: "p1",
      extraText: "only the urgent ones",
      attachments: ["att1"],
      fromSessionId: "s1"
    });
    expect(attachments.settleSend).toHaveBeenCalledWith(["att1"], { ok: true, queued: false });
    // The runtime's notice takes over: nothing stays behind.
    expect(result.current.starting).toBeNull();
  });

  it("shows Starting… in the chat the message was typed in, until the run is accepted", async () => {
    const { input } = setup();
    let release: (value: unknown) => void = () => {};
    const pending = new Promise((resolve) => {
      release = resolve;
    });
    const slow = vi.fn((method: string) =>
      method === "runAgent"
        ? pending
        : Promise.resolve({
            kind: "ok" as const,
            id: "1",
            result: { success: true, projectId: "p1", agents: [morning] }
          })
    );
    const { result, rerender } = renderHook(
      (props: ChatAgentMentionsInput) => useChatAgentMentions(props),
      { initialProps: { ...input, chatStore: { executeRaw: slow } as unknown as ChatStore } }
    );
    await waitFor(() => expect(result.current.agents).toHaveLength(1));
    let sent: Promise<unknown> | null = null;
    act(() => {
      sent = result.current.intercept("@morning");
    });
    expect(result.current.starting).toEqual(expect.objectContaining({ title: "Morning overview" }));
    rerender({
      ...input,
      chatStore: { executeRaw: slow } as unknown as ChatStore,
      focusedSessionId: "s2"
    });
    expect(result.current.starting).toBeNull();
    await act(async () => {
      release({ kind: "ok", id: "2", result: { success: true, sessionId: "run1" } });
      await sent;
    });
    expect(result.current.starting).toBeNull();
  });

  it("opens the run chat a started notice names, in the agent's own project", async () => {
    const { input } = setup();
    const { result } = renderHook(() => useChatAgentMentions(input));
    await waitFor(() => expect(result.current.agents).toHaveLength(1));
    let failure: string | null = "x";
    await act(async () => {
      failure = await result.current.openStarted("run1", "Morning overview");
    });
    expect(failure).toBeNull();
    expect(input.selectSession).toHaveBeenCalledWith("run1");
  });

  it("keeps the drafts and refuses the start while an upload is still running", async () => {
    const { input, calls } = setup();
    const { result } = renderHook(() => useChatAgentMentions(input));
    await waitFor(() => expect(result.current.agents).toHaveLength(1));
    let outcome: unknown;
    await act(async () => {
      outcome = await result.current.intercept("@morning", {
        prepareSend: () => ({ ok: false, reason: "Still uploading" }),
        settleSend: vi.fn()
      });
    });
    expect(outcome).toEqual({ ok: false, queued: false, reason: "Still uploading" });
    expect(calls.some(([method]) => method === "runAgent")).toBe(false);
  });

  it("reports a refused start so the draft is kept", async () => {
    const { input } = setup({}, true);
    const { result } = renderHook(() => useChatAgentMentions(input));
    await waitFor(() => expect(result.current.agents).toHaveLength(1));
    const attachments = {
      prepareSend: () => ({ ok: true as const, ids: [] }),
      settleSend: vi.fn()
    };
    let outcome: unknown;
    await act(async () => {
      outcome = await result.current.intercept("@morning", attachments);
    });
    expect(outcome).toEqual({
      ok: false,
      queued: false,
      reason: "The run could not be started. No model"
    });
    expect(result.current.starting).toBeNull();
    expect(attachments.settleSend).toHaveBeenCalledWith([], {
      ok: false,
      queued: false,
      reason: "The run could not be started. No model"
    });
  });
});
