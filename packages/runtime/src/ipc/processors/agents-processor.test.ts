import { beforeEach, describe, expect, it, vi } from "vitest";

import { clearServingSlotsCache } from "../../provider/serving-slots.js";

import { defaultSettings } from "../../settings/default-settings.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import type { AgentsHost } from "../../agent/agent-runs/agents-ipc-wire.js";
import { IPC_AGENT_METHODS, assertIpcMethodParams } from "../protocol.js";
import { handleAgentsAction } from "./agents-processor.js";

beforeEach(clearServingSlotsCache);

function host(overrides: Partial<AgentsHost> = {}): AgentsHost {
  return {
    listAgents: vi.fn(() => ({ success: true, agents: [] })),
    saveAgent: vi.fn(() => ({ success: true, path: "/p/a.md" })),
    deleteAgent: vi.fn(() => ({ success: true, deleted: true })),
    moveAgent: vi.fn(() => ({ success: true, path: "/q/a.md" })),
    runAgent: vi.fn(async () => ({ success: true, sessionId: "s1" })),
    listAgentRuns: vi.fn(() => ({ success: true, runs: [] })),
    addAgentGrant: vi.fn(() => ({ success: true, grants: ["Read"] })),
    trustAgentDefinition: vi.fn(() => ({ success: true, trust: "trusted" as const })),
    listAgentInbox: vi.fn(() => ({ success: true, runs: [] })),
    setAgentPaused: vi.fn(() => ({ success: true })),
    setAgentsPaused: vi.fn(() => ({ success: true, paused: true })),
    getChatAgentSeed: vi.fn(() => ({ success: true, toolNames: [] })),
    draftAgent: vi.fn(() => ({ success: true, warnings: [] })),
    listAgentPermissionCatalog: vi.fn(() => ({ servers: [] })),
    listScheduledWorkspaces: vi.fn(() => ({
      success: true,
      workspaces: [{ path: "/work/a", keepAlive: true, nextRunAt: "2026-11-08T08:00:00.000Z" }],
      plan: { keep: ["/work/a"], dropped: [] }
    })),
    suggestAgentName: vi.fn(() => ({ success: true, name: "digest" })),
    agentMode: vi.fn((): "agent" | "script" | undefined => "agent"),
    checkAgent: vi.fn(() => ({ success: true, ok: true, problems: [], checkedAt: 1 })),
    getAgentsStatus: vi.fn(() => ({
      waiting: [],
      unreadCount: 0,
      paused: false,
      nextRuns: [],
      agents: [],
      keepAlive: true,
      tray: { waiting: [], agents: [], pausedAll: false }
    })),
    ...overrides
  };
}

const withHost = (agents?: AgentsHost) => ({ deps: { agents } as unknown as IpcServerDeps });

describe("agents processor", () => {
  it("previews a trigger without a host (pure: no cron parser in the client)", async () => {
    const out = await handleAgentsAction(withHost(undefined), "previewAgentTrigger", {
      trigger: { kind: "schedule", every: "cron", cron: "0 7 * * 1-5" },
      count: 2,
      locale: "de"
    });
    expect(out).toMatchObject({
      handled: true,
      result: { success: true, valid: true, summary: "Werktags um 07:00" }
    });
    const result = (out as { result: { next: string[] } }).result;
    expect(result.next).toHaveLength(2);
    const bad = await handleAgentsAction(withHost(undefined), "previewAgentTrigger", {
      trigger: { kind: "schedule", every: "cron", cron: "99 * * * *" }
    });
    expect(bad).toMatchObject({ result: { success: true, valid: false, next: [] } });
  });

  it("forwards listScheduledWorkspaces to the host and checks its params", async () => {
    const agents = host();
    const out = await handleAgentsAction(withHost(agents), "listScheduledWorkspaces", {
      paths: ["/work/a"]
    });
    expect(out).toMatchObject({
      handled: true,
      result: { success: true, workspaces: [{ path: "/work/a", keepAlive: true }] }
    });
    expect(agents.listScheduledWorkspaces).toHaveBeenCalledWith({ paths: ["/work/a"] });
    expect(() => assertIpcMethodParams("listScheduledWorkspaces", { paths: "x" })).toThrow();
  });

  it("leaves other methods alone", async () => {
    expect(await handleAgentsAction(withHost(host()), "getSettings", undefined)).toEqual({
      handled: false
    });
  });

  it.each([
    ["listAgents", { projectId: "p" }, "listAgents"],
    ["listAgents", { allProjects: true }, "listAgents"],
    ["listAgents", { projectId: null }, "listAgents"],
    [
      "moveAgent",
      {
        name: "a",
        from: { scope: "project", projectId: "p" },
        to: { scope: "project", projectId: null }
      },
      "moveAgent"
    ],
    ["saveAgent", { scope: "user", definition: { name: "a", description: "d" } }, "saveAgent"],
    ["deleteAgent", { scope: "project", name: "a" }, "deleteAgent"],
    ["runAgent", { name: "a", extraText: "hi", test: true }, "runAgent"],
    ["listAgentRuns", { name: "a" }, "listAgentRuns"],
    ["addAgentGrant", { name: "a", scope: "user", rule: "Read" }, "addAgentGrant"],
    ["trustAgentDefinition", { name: "a", digest: "sha256:abc" }, "trustAgentDefinition"],
    ["listAgentInbox", { filter: "unread", limit: 20 }, "listAgentInbox"],
    ["setAgentPaused", { name: "a", scope: "user", paused: true }, "setAgentPaused"],
    ["setAgentsPaused", { paused: true }, "setAgentsPaused"],
    ["draftAgent", { text: "watch my invoices folder", locale: "de" }, "draftAgent"]
  ] as const)("forwards %s to the host with its params", async (method, params, key) => {
    const agents = host();
    const out = await handleAgentsAction(withHost(agents), method, params);
    expect(out).toMatchObject({ handled: true, result: { success: true } });
    expect(agents[key]).toHaveBeenCalledWith(params);
  });

  it("refuses a companion starting a script agent, and only that", async () => {
    const agents = host({ agentMode: vi.fn(() => "script" as const) });
    const phone = { ...withHost(agents), clientAuthTier: "companion" as const };
    await expect(handleAgentsAction(phone, "runAgent", { name: "job" })).rejects.toMatchObject({
      status: 403
    });
    expect(agents.runAgent).not.toHaveBeenCalled();
    expect(await handleAgentsAction(withHost(agents), "runAgent", { name: "job" })).toMatchObject({
      result: { success: true }
    });
    const plain = host();
    await handleAgentsAction({ ...withHost(plain), clientAuthTier: "companion" }, "runAgent", {
      name: "a"
    });
    expect(plain.runAgent).toHaveBeenCalled();
  });

  it("lists the bundled templates in the asked language without a host", async () => {
    const out = await handleAgentsAction({ deps: {} as IpcServerDeps }, "listAgentTemplates", {
      locale: "de"
    });
    const templates = (out as { result: { templates: Array<{ id: string; title: string }> } })
      .result.templates;
    expect(templates.length).toBeGreaterThanOrEqual(16);
    expect(templates.find((t) => t.id === "textprofi")?.title).toBe("Textprofi");
    expect(() => assertIpcMethodParams("listAgentTemplates", { locale: 3 })).toThrow();
  });

  it("answers the status from the cached host value", async () => {
    const out = await handleAgentsAction(withHost(host()), "getAgentsStatus", undefined);
    expect(out).toEqual({
      handled: true,
      result: {
        waiting: [],
        unreadCount: 0,
        paused: false,
        nextRuns: [],
        agents: [],
        keepAlive: true,
        tray: { waiting: [], agents: [], pausedAll: false }
      }
    });
  });

  it("reports a host failure as an error result, not a throw", async () => {
    const agents = host({
      saveAgent: () => {
        throw new Error('agents from "claude-user" are read-only');
      }
    });
    const out = await handleAgentsAction(withHost(agents), "saveAgent", {
      scope: "user",
      definition: {}
    });
    expect(out).toEqual({
      handled: true,
      result: { success: false, error: 'agents from "claude-user" are read-only' }
    });
  });

  it("degrades without a host", async () => {
    expect(await handleAgentsAction(withHost(), "listAgents", {})).toMatchObject({
      result: { success: false }
    });
    expect(await handleAgentsAction(withHost(), "getAgentsStatus", undefined)).toEqual({
      handled: true,
      result: {
        waiting: [],
        unreadCount: 0,
        paused: false,
        nextRuns: [],
        agents: [],
        keepAlive: false,
        tray: { waiting: [], agents: [], pausedAll: false }
      }
    });
  });

  it("tells local from remote models and reads the slots", async () => {
    const getSettings = () => ({ ...defaultSettings });
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async () => new Response(JSON.stringify({ total_slots: 2 })));
    try {
      const deps = { getSettings } as unknown as IpcServerDeps;
      const local = await handleAgentsAction({ deps }, "getModelServingSlots", {
        provider: "lmstudio",
        model: "m"
      });
      expect(local).toEqual({
        handled: true,
        result: { locality: "local", slots: 2, warn: false, gated: false }
      });
      const remote = await handleAgentsAction({ deps }, "getModelServingSlots", {
        provider: "anthropic",
        model: "m"
      });
      expect(remote).toEqual({
        handled: true,
        result: { locality: "remote", slots: null, warn: false, gated: false }
      });
    } finally {
      fetchSpy.mockRestore();
    }
  });
});

describe("grant editor routes", () => {
  const catalog = {
    servers: [
      {
        id: "notes",
        label: "Notes",
        connected: true,
        rule: "mcp__notes",
        tools: [
          {
            name: "mcp_notes_list",
            label: "Notes: List",
            hint: "reads" as const,
            rule: "mcp__notes__list"
          },
          {
            name: "mcp_notes_write",
            label: "Notes: Write",
            rule: "mcp__notes__write"
          },
          {
            name: "mcp_notes_drop",
            label: "Notes: Drop",
            hint: "destructive" as const,
            rule: "mcp__notes__drop"
          }
        ]
      }
    ]
  };
  const edit = async (grants: string[], change: unknown) => {
    const out = await handleAgentsAction(
      withHost(host({ listAgentPermissionCatalog: () => catalog })),
      "editAgentGrants",
      { grants, change }
    );
    return (out as { result: { success: boolean; grants?: string[]; error?: string } }).result;
  };

  it("maps connection edits to rules: individual tools, the server-wide rule, removal", async () => {
    expect(
      (await edit([], { kind: "tool", server: "notes", tool: "list", allowed: true })).grants
    ).toEqual(["mcp__notes__list"]);
    expect(
      (
        await edit(["mcp__notes__list", "Read(src/**)"], {
          kind: "serverWide",
          server: "notes",
          on: true
        })
      ).grants
    ).toEqual(["Read(src/**)", "mcp__notes"]);
    expect(
      (await edit(["mcp__notes", "WebSearch"], { kind: "serverWide", server: "notes", on: false }))
        .grants
    ).toEqual(["WebSearch"]);
    expect(
      (await edit(["mcp__notes__list", "WebSearch"], { kind: "removeServer", server: "notes" }))
        .grants
    ).toEqual(["WebSearch"]);
    // One tool out of a server-wide grant turns into the others, one by one.
    expect(
      (
        await edit(["mcp__notes"], {
          kind: "tool",
          server: "notes",
          tool: "mcp_notes_drop",
          allowed: false
        })
      ).grants
    ).toEqual(["mcp__notes__list", "mcp__notes__write"]);
    const unknown = await edit([], { kind: "serverWide", server: "ghost", on: true });
    expect(unknown).toMatchObject({ success: false, error: expect.stringContaining("ghost") });
  });

  it("writes folders in the grammar's spelling and websites, commands and raw rules exactly", async () => {
    expect(
      (await edit([], { kind: "folder", path: "/Users/me/My [x]/", level: "readWrite" })).grants
    ).toEqual(["Read(//Users/me/My [[]x[]]/**)", "Edit(//Users/me/My [[]x[]]/**)"]);
    expect(
      (
        await edit(["Read(~/Docs/**)", "Edit(~/Docs/**)"], {
          kind: "folder",
          path: "~/Docs",
          level: null
        })
      ).grants
    ).toEqual([]);
    expect((await edit([], { kind: "webSearch", on: true })).grants).toEqual(["WebSearch"]);
    expect(
      (await edit([], { kind: "domain", mode: "fetch", host: "Example.com", add: true })).grants
    ).toEqual(["WebFetch(domain:example.com)"]);
    expect((await edit([], { kind: "domain", mode: "browser", add: true })).grants).toEqual([
      "browser"
    ]);
    expect(
      (await edit(["WebFetch"], { kind: "domain", mode: "fetch", add: false })).grants
    ).toEqual([]);
    expect(
      (await edit([], { kind: "commandPattern", text: "npm test:*", add: true })).grants
    ).toEqual(["Bash(npm test:*)"]);
    expect((await edit([], { kind: "command", text: "rm *.log", add: true })).grants).toEqual([
      "Bash(rm \\*.log)"
    ]);
    expect(await edit([], { kind: "command", text: "a && b", add: true })).toMatchObject({
      success: false,
      error: expect.stringContaining("one plain command")
    });
    expect((await edit(["Bash(ls)"], { kind: "removeRule", rule: "Bash(ls)" })).grants).toEqual([]);
    expect(
      (await edit([], { kind: "domain", mode: "fetch", host: "co.uk", add: true })).success
    ).toBe(false);
    expect((await edit([], { kind: "addRules", rules: ["(("] })).success).toBe(false);
  });

  it("describes sections: connections, folders, web, commands, other and the unused verdict", async () => {
    const now = Date.now();
    const out = (await handleAgentsAction(
      withHost(host({ listAgentPermissionCatalog: () => catalog })),
      "describeAgentGrants",
      {
        grants: [
          "mcp__notes__list",
          "Read(//Users/me/a/**)",
          "Edit(//Users/me/a/**)",
          "WebSearch",
          "WebFetch(domain:example.com)",
          "browser(domain:example.org)",
          "Bash(npm test:*)",
          "Read"
        ],
        lastUsed: { WebSearch: now - 40 * 86_400_000, "Bash(npm test:*)": now - 1000 }
      }
    )) as { result: { sections: any; items: Array<{ rule: string; unused: boolean }> } };
    const { sections, items } = out.result;
    expect(sections.connections[0]).toMatchObject({
      server: "notes",
      connected: true,
      allTools: false,
      rules: ["mcp__notes__list"]
    });
    expect(sections.connections[0].tools.map((t: any) => [t.allowed, t.hint])).toEqual([
      [true, "reads"],
      [false, undefined],
      [false, "destructive"]
    ]);
    expect(sections.folders).toMatchObject([{ path: "/Users/me/a", level: "readWrite" }]);
    expect(sections.web).toMatchObject({
      search: { rowId: "search", rules: ["WebSearch"], unused: true },
      sites: [
        { mode: "fetch", host: "example.com" },
        { mode: "browser", host: "example.org" }
      ]
    });
    expect(sections.commands).toEqual([
      {
        rowId: "command:npm test:*",
        command: "npm test:*",
        pattern: true,
        rules: ["Bash(npm test:*)"],
        restore: { kind: "addRules", rules: ["Bash(npm test:*)"] },
        unused: false
      }
    ]);
    expect(sections.other).toMatchObject([{ rowId: "other:Read", rule: "Read", rules: ["Read"] }]);
    expect(items.find((i) => i.rule === "WebSearch")?.unused).toBe(true);
    expect(items.find((i) => i.rule === "Bash(npm test:*)")?.unused).toBe(false);
  });
});

describe("agent route params", () => {
  it("are all declared and validated", () => {
    expect(IPC_AGENT_METHODS.size).toBe(22);
    expect(() => assertIpcMethodParams("runAgent", { name: "a", test: true })).not.toThrow();
    expect(() => assertIpcMethodParams("runAgent", { test: true })).toThrow();
    expect(() =>
      assertIpcMethodParams("saveAgent", { scope: "claude-user", definition: {} })
    ).toThrow();
    expect(() =>
      assertIpcMethodParams("saveAgent", { scope: "user", definition: {} })
    ).not.toThrow();
    expect(() =>
      assertIpcMethodParams("addAgentGrant", { name: "a", scope: "user", rule: "" })
    ).toThrow();
    expect(() => assertIpcMethodParams("getModelServingSlots", { provider: "x" })).toThrow();
    expect(() => assertIpcMethodParams("listAgents", {})).not.toThrow();
  });
});
