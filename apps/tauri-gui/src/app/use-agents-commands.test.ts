// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ChatStore, ChatStoreView } from "../application/chat-store.js";
import { blankAgentDraft } from "../domain/agent-editor.js";
import {
  runProjectIdOf,
  useAgentsCommands,
  type AgentsCommandsInput
} from "./use-agents-commands.js";

const agent = {
  name: "morning",
  description: "d",
  prompt: "p",
  source: "project",
  readOnly: false,
  triggers: [],
  grants: []
};

function view(agentsStatus?: unknown): ChatStoreView {
  return {
    connection: "ready",
    focusedSessionId: "s1",
    stream: { scalars: agentsStatus === undefined ? {} : { agentsStatus } }
  } as unknown as ChatStoreView;
}

function setup(
  overrides: Partial<AgentsCommandsInput> = {},
  options: { agents?: unknown[]; saveTrust?: string; serving?: unknown } = {}
) {
  const calls: Array<[string, unknown, unknown]> = [];
  const executeRaw = vi.fn((method: string, params?: unknown, callOptions?: unknown) => {
    calls.push([method, params, callOptions]);
    const result =
      method === "listAgents"
        ? { success: true, projectId: "p1", agents: options.agents ?? [agent] }
        : method === "runAgent"
          ? { success: true, sessionId: "run1" }
          : method === "saveAgent"
            ? { success: true, ...(options.saveTrust ? { trust: options.saveTrust } : {}) }
            : method === "getModelServingSlots"
              ? (options.serving ?? { success: true, locality: "local", slots: 1 })
              : { success: true };
    return Promise.resolve({ kind: "ok" as const, id: "1", result });
  });
  const input: AgentsCommandsInput = {
    chatStore: { executeRaw } as unknown as ChatStore,
    view: view(),
    active: true,
    triggersHidden: false,
    activeProjectId: "p1",
    projects: [
      { id: "p1", name: "Alpha", workspaceRoot: "/a" },
      { id: "shared", name: "Chat", workspaceRoot: "/c", isSharedChatSpace: true }
    ],
    selectSession: vi.fn().mockResolvedValue(undefined),
    openChatProject: vi.fn(),
    leave: vi.fn(),
    openLibrary: vi.fn(),
    openConnectors: vi.fn(),
    ...overrides
  };
  return { input, calls, executeRaw };
}

describe("useAgentsCommands", () => {
  it("lists while the page is on screen and not before", async () => {
    const idle = setup({ active: false });
    renderHook(() => useAgentsCommands(idle.input));
    expect(idle.calls).toEqual([]);
    const live = setup();
    const { result } = renderHook(() => useAgentsCommands(live.input));
    await waitFor(() => expect(result.current.listing?.agents).toHaveLength(1));
    expect(live.calls[0]?.[0]).toBe("listAgents");
  });

  it("reloads when the runtime's agentsStatus moves", async () => {
    const { input, calls } = setup();
    const { result, rerender } = renderHook(
      (props: AgentsCommandsInput) => useAgentsCommands(props),
      {
        initialProps: input
      }
    );
    await waitFor(() => expect(result.current.listing).not.toBeNull());
    const before = calls.length;
    rerender({ ...input, view: view({ waiting: [], nextRuns: [], keepAlive: true }) });
    await waitFor(() => expect(calls.length).toBeGreaterThan(before));
    expect(result.current.status.keepAlive).toBe(true);
  });

  it("test run saves the draft, starts a test run and opens its chat", async () => {
    const { input, calls } = setup();
    const { result } = renderHook(() => useAgentsCommands(input));
    await waitFor(() => expect(result.current.listing).not.toBeNull());
    const draft = {
      ...blankAgentDraft("project", { homeProjectId: "p1" }),
      handle: "morning",
      prompt: "Do it"
    };
    let failure: string | null = "x";
    await act(async () => {
      failure = await result.current.onTestRun(draft);
    });
    expect(failure).toBeNull();
    const methods = calls.map(([method]) => method);
    expect(methods.indexOf("saveAgent")).toBeGreaterThan(-1);
    expect(methods.indexOf("runAgent")).toBeGreaterThan(methods.indexOf("saveAgent"));
    expect(calls.find(([method]) => method === "runAgent")?.[1]).toEqual({
      name: "morning",
      projectId: "p1",
      test: true
    });
    expect(input.leave).toHaveBeenCalled();
    expect(input.selectSession).toHaveBeenCalledWith("run1");
  });

  it("keeps the code tab's triggers out of the saved definition", async () => {
    const { input, calls } = setup({ triggersHidden: true });
    const { result } = renderHook(() => useAgentsCommands(input));
    await waitFor(() => expect(result.current.listing).not.toBeNull());
    await act(async () => {
      await result.current.onSave({ ...blankAgentDraft("project"), handle: "a", prompt: "p" });
    });
    const save = calls.find(([method]) => method === "saveAgent")?.[1] as {
      definition: Record<string, unknown>;
    };
    expect("triggers" in save.definition).toBe(false);
  });

  it("answers a waiting run in its own chat: once, always (grant first), end", async () => {
    const { input, calls } = setup();
    const { result } = renderHook(() => useAgentsCommands(input));
    await waitFor(() => expect(result.current.listing).not.toBeNull());
    const waiting = {
      sessionId: "w1",
      agent: "morning",
      title: "Morning",
      projectId: "p1",
      askId: "c1",
      rememberRule: "read_file"
    };
    await act(async () => {
      await result.current.onAnswerWaiting(waiting, "once");
    });
    expect(calls.at(-1)).toEqual([
      "resolvePermission",
      { allowed: true, toolCallId: "c1" },
      { sessionId: "w1" }
    ]);

    calls.length = 0;
    await act(async () => {
      await result.current.onAnswerWaiting(waiting, "always");
    });
    expect(calls.map(([method]) => method)).toEqual(["addAgentGrant", "resolvePermission"]);
    expect(calls[0]?.[1]).toEqual({
      name: "morning",
      scope: "project",
      projectId: "p1",
      rule: "read_file"
    });

    calls.length = 0;
    await act(async () => {
      await result.current.onAnswerWaiting(waiting, "end");
    });
    expect(calls).toEqual([
      ["resolvePermission", { allowed: false, toolCallId: "c1" }, { sessionId: "w1" }],
      ["cancel", undefined, { sessionId: "w1" }]
    ]);
  });

  it("asks the serving slots once per model", async () => {
    const { input, calls } = setup();
    const { result } = renderHook(() => useAgentsCommands(input));
    await act(async () => {
      await result.current.servingFor({ provider: "lmstudio", id: "qwen" });
      await result.current.servingFor({ provider: "lmstudio", id: "qwen" });
    });
    expect(calls.filter(([method]) => method === "getModelServingSlots")).toHaveLength(1);
  });

  it("asks again for a model whose serving lookup failed", async () => {
    const { input, calls } = setup({}, { serving: { success: false, error: "offline" } });
    const { result } = renderHook(() => useAgentsCommands(input));
    await act(async () => {
      await result.current.servingFor({ provider: "lmstudio", id: "qwen" });
    });
    await act(async () => {
      expect(await result.current.servingFor({ provider: "lmstudio", id: "qwen" })).toBeNull();
    });
    expect(calls.filter(([method]) => method === "getModelServingSlots")).toHaveLength(2);
  });
});

describe("useAgentsCommands rounds 3", () => {
  it("answers the ask the user saw (askId as toolCallId) and says so when it went stale", async () => {
    const { input, calls, executeRaw } = setup();
    const { result } = renderHook(() => useAgentsCommands(input));
    await waitFor(() => expect(result.current.listing).not.toBeNull());
    const waiting = { sessionId: "w1", agent: "morning", title: "M", projectId: "p1", askId: "c9" };
    await act(async () => {
      await result.current.onAnswerWaiting(waiting, "once");
    });
    expect(calls.at(-1)).toEqual([
      "resolvePermission",
      { allowed: true, toolCallId: "c9" },
      { sessionId: "w1" }
    ]);

    executeRaw.mockImplementationOnce(() =>
      Promise.resolve({
        kind: "ok" as const,
        id: "2",
        result: { success: false, error: "stale_ask" }
      })
    );
    let failure: string | null = null;
    await act(async () => {
      failure = await result.current.onAnswerWaiting(waiting, "once");
    });
    expect(failure).toBe("That question has already moved on. Look at the run again.");
  });

  it("lets one answer per run through at a time", async () => {
    const { input, executeRaw } = setup();
    const { result } = renderHook(() => useAgentsCommands(input));
    await waitFor(() => expect(result.current.listing).not.toBeNull());
    let release: () => void = () => {};
    executeRaw.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = () => resolve({ kind: "ok", id: "3", result: { success: true } } as never);
        })
    );
    const waiting = {
      sessionId: "w2",
      agent: "morning",
      title: "M",
      projectId: "p1",
      askId: "c2"
    };
    let first: Promise<string | null> = Promise.resolve(null);
    await act(async () => {
      first = result.current.onAnswerWaiting(waiting, "once");
      await result.current.onAnswerWaiting(waiting, "once");
    });
    expect(executeRaw.mock.calls.filter(([method]) => method === "resolvePermission")).toHaveLength(
      1
    );
    await act(async () => {
      release();
      await first;
    });
  });

  it("lists again when another project is served, and drops the old project's answer", async () => {
    const { input, calls } = setup();
    const { result, rerender } = renderHook(
      (props: AgentsCommandsInput) => useAgentsCommands(props),
      { initialProps: input }
    );
    await waitFor(() => expect(result.current.listing).not.toBeNull());
    const before = calls.filter(([method]) => method === "listAgents").length;
    rerender({ ...input, activeProjectId: "p2" });
    await waitFor(() =>
      expect(calls.filter(([method]) => method === "listAgents").length).toBeGreaterThan(before)
    );
  });

  it("tells the editor the agent exists once the save went through, even if the run then fails", async () => {
    const { input, executeRaw } = setup();
    const { result } = renderHook(() => useAgentsCommands(input));
    await waitFor(() => expect(result.current.listing).not.toBeNull());
    executeRaw.mockImplementation((method: string) =>
      Promise.resolve({
        kind: "ok" as const,
        id: "1",
        result:
          method === "runAgent"
            ? { success: false, error: "blocked: no model" }
            : { success: true, projectId: "p1", agents: [agent] }
      })
    );
    const saved = vi.fn();
    let failure: string | null = null;
    await act(async () => {
      failure = await result.current.onTestRun(
        { ...blankAgentDraft("project"), handle: "fresh", prompt: "p" },
        saved
      );
    });
    expect(saved).toHaveBeenCalledTimes(1);
    expect(failure).toBe("The run could not be started.");
  });

  it("trusts with the digest it showed and refuses without one", async () => {
    const { input, calls } = setup();
    const { result } = renderHook(() => useAgentsCommands(input));
    await waitFor(() => expect(result.current.listing).not.toBeNull());
    const view = { ...agent, title: "Morning", trust: "untrusted", trustDigest: "d1" } as never;
    await act(async () => {
      expect(await result.current.onTrust(view)).toBeNull();
    });
    expect(calls.find(([method]) => method === "trustAgentDefinition")?.[1]).toEqual({
      name: "morning",
      projectId: "p1",
      digest: "d1"
    });
    await act(async () => {
      expect(
        await result.current.onTrust({ ...(view as object), trustDigest: undefined } as never)
      ).toBe("The automation could not be trusted.");
    });
  });
});

describe("runProjectIdOf", () => {
  it("puts app-wide agents in the shared chat space", () => {
    const projects = [{ id: "shared", name: "Chat", isSharedChatSpace: true }];
    const listing = { projectId: "p1", agents: [] };
    expect(runProjectIdOf({ source: "user" }, listing, projects)).toBe("shared");
    expect(runProjectIdOf({ source: "project" }, listing, projects)).toBe("p1");
    expect(runProjectIdOf({ source: "project" }, null, projects)).toBeNull();
  });

  it("refuses Always allow for an imported agent and names where it comes from", async () => {
    const { input, calls } = setup(
      {},
      { agents: [{ ...agent, source: "claude", readOnly: true }] }
    );
    const { result } = renderHook(() => useAgentsCommands(input));
    await waitFor(() => expect(result.current.listing).not.toBeNull());
    const waiting = {
      sessionId: "w1",
      agent: "morning",
      title: "M",
      projectId: "p1",
      askId: "c3",
      rememberRule: "r"
    };
    let message: string | null = null;
    await act(async () => {
      message = await result.current.onAnswerWaiting(waiting, "always");
    });
    expect(message).toContain("comes from claude");
    expect(calls.some(([method]) => method === "addAgentGrant")).toBe(false);
    expect(calls.some(([method]) => method === "resolvePermission")).toBe(false);
  });

  it("looks the agent of a waiting run up in the project the run lives in", async () => {
    const { input, calls } = setup();
    const { result } = renderHook(() => useAgentsCommands(input));
    await waitFor(() => expect(result.current.listing).not.toBeNull());
    calls.length = 0;
    const waiting = {
      sessionId: "w1",
      agent: "morning",
      title: "M",
      projectId: "p2",
      askId: "c4",
      rememberRule: "r"
    };
    await act(async () => {
      await result.current.onAnswerWaiting(waiting, "always");
    });
    // The page's listing covers every project: no second listing is needed.
    expect(calls[0]?.[0]).toBe("addAgentGrant");
    expect(calls[0]?.[1]).toMatchObject({ projectId: "p2", scope: "project" });
  });

  it("addresses each command to the agent's own project", async () => {
    const own = { ...agent, projectId: "p7" };
    const { input, calls } = setup({}, { agents: [own] });
    const { result } = renderHook(() => useAgentsCommands(input));
    await waitFor(() => expect(result.current.listing?.agents).toHaveLength(1));
    const listed = result.current.listing?.agents[0];
    if (!listed) throw new Error("no agent");
    await act(async () => {
      await result.current.onSetPaused(listed, true);
      await result.current.onDelete(listed);
    });
    expect(calls.find(([method]) => method === "setAgentPaused")?.[1]).toMatchObject({
      projectId: "p7"
    });
    expect(calls.find(([method]) => method === "deleteAgent")?.[1]).toMatchObject({
      projectId: "p7"
    });
  });

  it("asks for the trust card after a save that left powers untrusted, and only then", async () => {
    for (const [trust, expected] of [
      ["untrusted", "fresh"],
      ["changed", "fresh"],
      ["trusted", null],
      [undefined, null]
    ] as const) {
      const { input } = setup({}, trust ? { saveTrust: trust } : {});
      const { result, unmount } = renderHook(() => useAgentsCommands(input));
      await waitFor(() => expect(result.current.listing).not.toBeNull());
      await act(async () => {
        await result.current.onSave({
          ...blankAgentDraft("project"),
          handle: "fresh",
          prompt: "p"
        });
      });
      expect(result.current.trustReview).toBe(expected);
      unmount();
    }
  });

  it("creates and simulates: saves, starts a dry run and opens its chat", async () => {
    const { input, calls } = setup();
    const { result } = renderHook(() => useAgentsCommands(input));
    await waitFor(() => expect(result.current.listing).not.toBeNull());
    const report = vi.fn();
    await act(async () => {
      await result.current.onCreateAndSimulate(
        { ...blankAgentDraft("project", { homeProjectId: "p1" }), handle: "fresh", prompt: "p" },
        report
      );
    });
    expect(calls.find(([method]) => method === "runAgent")?.[1]).toMatchObject({
      name: "fresh",
      dryRun: true,
      test: true
    });
    expect(input.selectSession).toHaveBeenCalledWith("run1");
    expect(report).not.toHaveBeenCalled();
  });

  it("dry-runs the form as it is: the definition travels with dryRun and nothing is saved", async () => {
    const { input, calls } = setup();
    const { result } = renderHook(() => useAgentsCommands(input));
    await waitFor(() => expect(result.current.listing).not.toBeNull());
    let started: unknown;
    await act(async () => {
      started = await result.current.onDryRun({
        ...blankAgentDraft("user"),
        handle: "fresh",
        prompt: "Do it",
        description: "d"
      });
    });
    expect(started).toEqual({ ok: true, value: "run1" });
    expect(calls.some(([method]) => method === "saveAgent")).toBe(false);
    // A draft with no home project runs in the chats without a project.
    expect(calls.find(([method]) => method === "runAgent")?.[1]).toMatchObject({
      name: "fresh",
      projectId: "shared",
      dryRun: true,
      test: true,
      scope: "user",
      definition: { name: "fresh", prompt: "Do it" }
    });
  });

  it("saves under the editor's precondition and reports the digest of what it wrote", async () => {
    const { input, calls } = setup({}, { agents: [{ ...agent, trustDigest: "written-1" }] });
    const { result } = renderHook(() => useAgentsCommands(input));
    await waitFor(() => expect(result.current.listing).not.toBeNull());
    const onSaved = vi.fn();
    await act(async () => {
      await result.current.onSave(
        { ...blankAgentDraft("project"), handle: "morning", prompt: "p" },
        onSaved,
        { expectedDigest: "loaded-0" }
      );
    });
    expect(calls.find(([method]) => method === "saveAgent")?.[1]).toMatchObject({
      expectedDigest: "loaded-0"
    });
    expect(onSaved).toHaveBeenCalledWith("written-1");
  });

  it("tells the caller which precondition the runtime refused, and returns the runtime's message", async () => {
    const refusing = setup();
    refusing.executeRaw.mockImplementation((method: string) =>
      Promise.resolve({
        kind: "ok" as const,
        id: "1",
        result:
          method === "saveAgent"
            ? { success: false, error: "The file changed.", errorCode: "agent_changed" }
            : { success: true, projectId: "p1", agents: [agent] }
      })
    );
    const { result } = renderHook(() => useAgentsCommands(refusing.input));
    await waitFor(() => expect(result.current.listing).not.toBeNull());
    const onRefused = vi.fn();
    const onSaved = vi.fn();
    let failure: string | null = null;
    await act(async () => {
      failure = await result.current.onSave(
        { ...blankAgentDraft("project"), handle: "morning", prompt: "p" },
        onSaved,
        { expectedDigest: "old", onRefused }
      );
    });
    expect(onRefused).toHaveBeenCalledWith("agent_changed");
    expect(failure).toMatch(/The file changed/);
    expect(onSaved).not.toHaveBeenCalled();
  });

  it("creates a described agent with create: true", async () => {
    const { input, calls } = setup();
    const { result } = renderHook(() => useAgentsCommands(input));
    await waitFor(() => expect(result.current.listing).not.toBeNull());
    await act(async () => {
      await result.current.onCreateAndSimulate(
        { ...blankAgentDraft("project"), handle: "fresh", prompt: "p" },
        vi.fn()
      );
    });
    expect(calls.find(([method]) => method === "saveAgent")?.[1]).toMatchObject({ create: true });
  });

  describe("home project", () => {
    it("lists every project's automations on the Chat tab, the workspace's own in the code runtime", async () => {
      const chat = setup();
      renderHook(() => useAgentsCommands(chat.input));
      await waitFor(() => expect(chat.calls.length).toBeGreaterThan(0));
      expect(chat.calls[0]?.[1]).toEqual({ allProjects: true, locale: "en" });
      const code = setup({ triggersHidden: true });
      const { result } = renderHook(() => useAgentsCommands(code.input));
      await waitFor(() => expect(result.current.listing).not.toBeNull());
      expect(code.calls[0]?.[1]).toEqual({ locale: "en" });
      expect(result.current.homes).toBeNull();
    });

    it("saves a new automation to the chosen home, and to no project as an explicit null", async () => {
      const { input, calls } = setup();
      const { result } = renderHook(() => useAgentsCommands(input));
      await waitFor(() => expect(result.current.listing).not.toBeNull());
      const base = { handle: "fresh", prompt: "p" };
      await act(async () => {
        await result.current.onSave({
          ...blankAgentDraft("project", { homeProjectId: "p1" }),
          ...base
        });
        await result.current.onSave({ ...blankAgentDraft("project"), ...base });
        await result.current.onSave({ ...blankAgentDraft("user"), ...base });
      });
      const saves = calls.filter(([method]) => method === "saveAgent").map(([, params]) => params);
      expect(saves[0]).toMatchObject({ scope: "project", projectId: "p1" });
      expect(saves[1]).toMatchObject({ scope: "project", projectId: null });
      expect(saves[2]).toMatchObject({ scope: "user", projectId: null });
    });

    it("moves a saved automation to its new home before saving the edits there", async () => {
      const { input, calls } = setup();
      const { result } = renderHook(() => useAgentsCommands(input));
      await waitFor(() => expect(result.current.listing).not.toBeNull());
      const saved = {
        ...blankAgentDraft("project", { homeProjectId: "p1" }),
        isNew: false,
        handle: "morning",
        prompt: "p",
        placed: { scope: "project" as const, homeProjectId: "p1" }
      };
      await act(async () => {
        await result.current.onSave({ ...saved, homeProjectId: null, scope: "user" }, undefined, {
          expectedDigest: "old"
        });
      });
      const methods = calls.map(([method]) => method);
      expect(methods.indexOf("moveAgent")).toBeLessThan(methods.indexOf("saveAgent"));
      expect(calls.find(([method]) => method === "moveAgent")?.[1]).toEqual({
        name: "morning",
        from: { scope: "project", projectId: "p1" },
        to: { scope: "user", projectId: null }
      });
      // The digest described the old place.
      expect(calls.find(([method]) => method === "saveAgent")?.[1]).not.toHaveProperty(
        "expectedDigest"
      );
    });

    it("saves nothing when the move is refused, and says why", async () => {
      const refusing = setup();
      refusing.executeRaw.mockImplementation((method: string) =>
        Promise.resolve({
          kind: "ok" as const,
          id: "1",
          result:
            method === "moveAgent"
              ? { success: false, error: "A run is live", errorCode: "agent_running" }
              : { success: true, projectId: "p1", agents: [agent] }
        })
      );
      const { result } = renderHook(() => useAgentsCommands(refusing.input));
      await waitFor(() => expect(result.current.listing).not.toBeNull());
      let failure: string | null = null;
      await act(async () => {
        failure = await result.current.onSave({
          ...blankAgentDraft("project", { homeProjectId: "p2" }),
          isNew: false,
          handle: "morning",
          prompt: "p",
          placed: { scope: "project", homeProjectId: "p1" }
        });
      });
      expect(failure).toBe(
        "This automation is running or waiting for you. Move it when the run is over."
      );
      expect(refusing.executeRaw.mock.calls.some(([method]) => method === "saveAgent")).toBe(false);
    });

    it("keeps the code runtime's save as it was: the listing's project, never a null home", async () => {
      const { input, calls } = setup({ triggersHidden: true });
      const { result } = renderHook(() => useAgentsCommands(input));
      await waitFor(() => expect(result.current.listing).not.toBeNull());
      await act(async () => {
        await result.current.onSave({ ...blankAgentDraft("project"), handle: "a", prompt: "p" });
      });
      const save = calls.find(([method]) => method === "saveAgent")?.[1] as Record<string, unknown>;
      expect(save.projectId).toBe("p1");
    });
  });
});
