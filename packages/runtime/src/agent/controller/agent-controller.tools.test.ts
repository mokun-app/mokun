import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AgentController } from "./agent-controller.js";
import { AgentStore } from "../store/agent-store.js";
import { createSubAgentToolDescriptors } from "../spawn-sub-agent-tool.js";
import { clearServingSlotsCache } from "../../provider/serving-slots.js";
import type { ChatCompletionChunk } from "../../provider/openai-compatible-gateway.js";
import { makeTempDirSync } from "@mokun/core/test-support";

type TestTool = { name: string; description?: string; execute: (args: string) => Promise<string> };

let testWorkspaceRoot: string;

beforeEach(() => {
  testWorkspaceRoot = makeTempDirSync("mokun-controller-test-");
});

function contentChunk(content: string): ChatCompletionChunk {
  return {
    choices: [{ index: 0, delta: { content }, finish_reason: null }]
  };
}

function finishChunk(): ChatCompletionChunk {
  return {
    choices: [{ index: 0, delta: {}, finish_reason: "stop" }]
  };
}

function createController(
  workspaceSummary: string,
  mcpTools: TestTool[] = [],
  pinnedMcpToolNames = mcpTools.map((tool: any) => tool.name),
  options?: {
    mcpConfiguredServerNames?: string[];
    mcpDisabledServerNames?: string[];
    getMcpUnavailableServers?: () => string[];
  }
) {
  const store = new AgentStore({
    activeModel: "test",
    providerHealth: "healthy",
    mcpConnected: mcpTools.length > 0 ? 1 : 0,
    mcpTotal: mcpTools.length > 0 ? 1 : 0
  });

  return new AgentController(store, {
    gateway: {} as any,
    selectionStore: {} as any,
    workspaceRoot: testWorkspaceRoot,
    getWorkspaceSummary: () => workspaceSummary,
    docsyncManager: {} as any,
    executeBuiltinTool: async () => "",
    mcpTools,
    pinnedMcpToolNames,
    ...(options?.mcpConfiguredServerNames
      ? { mcpConfiguredServerNames: options.mcpConfiguredServerNames }
      : {}),
    ...(options?.mcpDisabledServerNames
      ? { mcpDisabledServerNames: options.mcpDisabledServerNames }
      : {}),
    ...(options?.getMcpUnavailableServers
      ? { getMcpUnavailableServers: options.getMcpUnavailableServers }
      : {})
  });
}

async function prepareTools(controller: AgentController, query: string) {
  await (controller as any).prepareTools(query);
}

describe("AgentController design project tool profile", () => {
  it("latches the design profile per session; a session switch re-reads it", async () => {
    let summary =
      '[MOKUN_CHAT_MODE]\n[MOKUN_CHAT_PROJECT name="Landing"]\n[MOKUN_DESIGN_PROJECT output="website"]';
    const controller = new AgentController(new AgentStore({ activeModel: "test" }), {
      gateway: {} as any,
      selectionStore: {} as any,
      workspaceRoot: testWorkspaceRoot,
      getWorkspaceSummary: () => summary,
      docsyncManager: {} as any,
      executeBuiltinTool: async () => ""
    });
    const exposed = (): string[] => (controller as any).toolSurface.sessionExposedToolNames;

    await prepareTools(controller, "a landing page for a note app");
    expect(exposed()).toContain("artifact");
    expect(exposed()).not.toContain("create_presentation");

    // The summary changing mid-session never reshapes the warm tool block.
    summary = '[MOKUN_CHAT_MODE]\n[MOKUN_CHAT_PROJECT name="Landing"]';
    await prepareTools(controller, "and now?");
    expect(exposed()).not.toContain("create_presentation");

    (controller as any).toolSurface.resetForSession();
    await prepareTools(controller, "next chat");
    expect(exposed()).toContain("create_presentation");
  });
});

/** The controller internals the project-facts tests drive. */
type ToolSurfaceInternals = {
  prepareTools(query: string): Promise<{ routerTools: Array<{ name: string }> }>;
  toolSurface: { resetForSession(): void; deferredBuiltinTools: ReadonlyArray<{ name: string }> };
};
const internalsOf = (controller: AgentController): ToolSurfaceInternals =>
  controller as unknown as ToolSurfaceInternals;

describe("AgentController project tool facts", () => {
  const SHARED = "[MOKUN_CHAT_MODE]";
  const PROJECT = `${SHARED}\n[MOKUN_CHAT_PROJECT_HISTORY]\n[MOKUN_CHAT_PROJECT_MANIFEST]`;
  const DOCS = ["list_project_documents", "save_project_document", "update_project_instructions"];
  const CHATS = ["list_project_chats", "read_project_chat"];

  function build(initial: string, switchedOff: string[] = []) {
    const state = { summary: initial };
    const controller = new AgentController(new AgentStore({ activeModel: "test" }), {
      gateway: {} as any,
      selectionStore: {} as any,
      workspaceRoot: testWorkspaceRoot,
      getWorkspaceSummary: () => state.summary,
      getChatToolOverrides: () => ({ switchedOff }),
      docsyncManager: {} as any,
      executeBuiltinTool: async () => ""
    });
    const wire = async (): Promise<string[]> =>
      (await internalsOf(controller).prepareTools("hi")).routerTools.map((t) => t.name);
    return { state, controller, wire };
  }

  it("keeps the wire unchanged when memory or a manifest appears mid-session", async () => {
    const { state, wire } = build(SHARED);
    const cold = await wire();
    state.summary = PROJECT;
    expect(await wire()).toEqual(cold);
    expect(cold).not.toContain("list_project_chats");
  });

  it("keeps the wire unchanged when the sentinels vanish mid-session", async () => {
    const { state, wire } = build(PROJECT);
    const cold = await wire();
    expect(cold).toEqual(expect.arrayContaining([...DOCS, ...CHATS]));
    state.summary = SHARED;
    expect(await wire()).toEqual(cold);
  });

  it("reads the facts again in a new session", async () => {
    const { state, controller, wire } = build(SHARED);
    await wire();
    state.summary = PROJECT;
    internalsOf(controller).toolSurface.resetForSession();
    expect(await wire()).toEqual(expect.arrayContaining(DOCS));
  });

  it("does not add the other manifest tools when one is switched off in a shared chat", async () => {
    const { state, wire } = build(SHARED, ["save_project_document"]);
    const cold = await wire();
    state.summary = PROJECT;
    const warm = await wire();
    expect(warm).toEqual(cold);
    for (const name of DOCS) expect(warm).not.toContain(name);
  });

  it("keeps switched-off project tools in the deferred pool on a warm prepare", async () => {
    const { state, controller, wire } = build(PROJECT, DOCS);
    await wire();
    const deferred = (): string[] =>
      internalsOf(controller).toolSurface.deferredBuiltinTools.map((t) => t.name);
    expect(deferred()).toEqual(expect.arrayContaining(DOCS));
    state.summary = SHARED;
    const warm = await wire();
    for (const name of DOCS) expect(warm).not.toContain(name);
    expect(deferred()).toEqual(expect.arrayContaining(DOCS));
  });
});

describe("AgentController default deferred chat tools", () => {
  function build(initial: { switchedOff?: string[]; pinnedOn?: string[] } = {}) {
    const state = { overrides: initial };
    const controller = new AgentController(new AgentStore({ activeModel: "test" }), {
      gateway: {} as any,
      selectionStore: {} as any,
      workspaceRoot: testWorkspaceRoot,
      getWorkspaceSummary: () => "[MOKUN_CHAT_MODE]",
      getChatToolOverrides: () => state.overrides,
      docsyncManager: {} as any,
      executeBuiltinTool: async () => ""
    });
    const wire = async (): Promise<string[]> =>
      (await internalsOf(controller).prepareTools("hi")).routerTools.map((t) => t.name);
    return { state, controller, wire };
  }

  it("keeps the default long tail off the wire and the proactive UI tools on it", async () => {
    const { controller, wire } = build();
    const names = await wire();
    for (const name of ["create_document", "create_presentation", "deep_research", "web_monitor"]) {
      expect(names, name).not.toContain(name);
    }
    expect(names).toEqual(expect.arrayContaining(["mark_chapter", "suggest_followups"]));
    expect(internalsOf(controller).toolSurface.deferredBuiltinTools.map((t) => t.name)).toContain(
      "create_presentation"
    );
  });

  it("puts a pinned tool on the wire from the first prepare", async () => {
    const { wire } = build({ pinnedOn: ["create_presentation"] });
    expect(await wire()).toContain("create_presentation");
  });

  it("leaves the wire unchanged when Settings change mid-session, and reads them in a new session", async () => {
    const { state, controller, wire } = build();
    const cold = await wire();
    state.overrides = { switchedOff: ["web_fetch"], pinnedOn: ["create_presentation"] };
    expect(await wire()).toEqual(cold);
    internalsOf(controller).toolSurface.resetForSession();
    const next = await wire();
    expect(next).toContain("create_presentation");
    expect(next).not.toContain("web_fetch");
  });
});

describe("AgentController default deferred code tools", () => {
  function build() {
    const controller = new AgentController(new AgentStore({ activeModel: "test" }), {
      gateway: {} as any,
      selectionStore: {} as any,
      workspaceRoot: testWorkspaceRoot,
      getWorkspaceSummary: () => "root: /tmp/mokun-test\nproject: code",
      docsyncManager: {} as any,
      executeBuiltinTool: async () => ""
    });
    const wire = async (): Promise<string[]> =>
      (await internalsOf(controller).prepareTools("fix the failing test")).routerTools.map(
        (t) => t.name
      );
    const deferred = (): string[] =>
      internalsOf(controller).toolSurface.deferredBuiltinTools.map((t) => t.name);
    return { controller, wire, deferred };
  }

  it("keeps the code long tail off the wire and reachable by search", async () => {
    const { wire, deferred } = build();
    const names = await wire();
    for (const name of ["deep_research", "download_file", "mokun_app_status", "notebook_edit"]) {
      expect(names, name).not.toContain(name);
      expect(deferred(), name).toContain(name);
    }
    expect(names).toEqual(
      expect.arrayContaining(["workspace_edit_anchored", "run_analysis", "search_mcp_tools"])
    );
  });

  it("offers notebook_edit when the workspace has a notebook at session start", async () => {
    mkdirSync(join(testWorkspaceRoot, "analysis"), { recursive: true });
    writeFileSync(join(testWorkspaceRoot, "analysis", "report.ipynb"), "{}");
    const { wire, deferred } = build();
    expect(await wire()).toContain("notebook_edit");
    expect(deferred()).not.toContain("notebook_edit");
  });

  it("keeps the wire when a notebook appears mid-session, and reads it in a new session", async () => {
    const { controller, wire } = build();
    const cold = await wire();
    writeFileSync(join(testWorkspaceRoot, "scratch.ipynb"), "{}");
    expect(await wire()).toEqual(cold);
    internalsOf(controller).toolSurface.resetForSession();
    expect(await wire()).toContain("notebook_edit");
  });
});

describe("AgentController sub-agent card on a one-slot server", () => {
  const SLOT_NOTE = "decodes one request at a time";
  const subAgentTools = createSubAgentToolDescriptors();

  function build(url: string) {
    const gateway = {
      getEndpointUrl: () => url,
      getProviderIdentity: () => "custom",
      getProbeHeaders: () => ({})
    };
    const controller = new AgentController(new AgentStore({ activeModel: "test" }), {
      gateway: gateway as any,
      selectionStore: {} as any,
      workspaceRoot: testWorkspaceRoot,
      getWorkspaceSummary: () => "root: /tmp/mokun-test\nproject: code",
      docsyncManager: {} as any,
      executeBuiltinTool: async () => "",
      subAgentTools
    });
    const card = async (): Promise<string> => {
      const { routerTools } = await internalsOf(controller).prepareTools("fix the failing test");
      const spawn = routerTools.find((t) => t.name === "spawn_subagent") as
        { description?: string } | undefined;
      return spawn?.description ?? "";
    };
    return { controller, card };
  }

  const serve = (body: unknown): void => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify(body)))
    );
  };

  afterEach(() => {
    vi.unstubAllGlobals();
    clearServingSlotsCache();
  });

  it("tells the model sub-agents queue, and keeps the card when the server changes mid-session", async () => {
    clearServingSlotsCache();
    serve({ total_slots: 1 });
    const { controller, card } = build("http://127.0.0.1:18101/v1");
    const first = await card();
    expect(first).toContain(SLOT_NOTE);
    clearServingSlotsCache();
    serve({ total_slots: 4 });
    expect(await card()).toBe(first);
    internalsOf(controller).toolSurface.resetForSession();
    expect(await card()).not.toContain(SLOT_NOTE);
  });

  it("leaves the card alone when the server does not answer or has several slots", async () => {
    clearServingSlotsCache();
    serve({});
    expect(await build("http://127.0.0.1:18102/v1").card()).not.toContain(SLOT_NOTE);
    clearServingSlotsCache();
    serve({ total_slots: 3 });
    expect(await build("http://127.0.0.1:18103/v1").card()).not.toContain(SLOT_NOTE);
  });
});

describe("AgentController chat tool profile", () => {
  it("records a repeated cross-session write conflict as one durable notice", async () => {
    const controller = createController("root: /tmp/mokun-test\nproject: code");
    const { HistoryManager } = await import("../orchestrator/history/history-manager.js");
    const { AgentEventEmitter } = await import("../events.js");
    const history = new HistoryManager(
      "test",
      new AgentEventEmitter(),
      {} as any,
      async (role) => ({ role, modelId: "test-model", source: "default" as const }),
      10_000
    );
    (controller as any).session.sessionOrchestrator = { history };
    const warning =
      "[WARNING: Cross-session file conflict: src/a.ts (session abcdef12). Another parallel session already modified these paths — coordinate or use separate worktrees.]";
    controller.noteCrossSessionWriteWarning(warning);
    controller.noteCrossSessionWriteWarning(warning);
    controller.noteCrossSessionWriteWarning(warning);
    const notices = history
      .getHistory()
      .filter((message) => String(message.content ?? "").includes("Cross-session file conflict"));
    expect(notices).toHaveLength(1);
  });

  it("reports stop as stopped, not paused", () => {
    const controller = createController("[MOKUN_CHAT_MODE]\nchat project");

    controller.cancel();
    const state = (controller as any).store.getState();

    expect(state.isPaused).toBe(false);
    expect(state.generationPhase).toBe("stopped");
    expect(state.generationNotice).toBe("Stopped by user");
    // Nothing ran: there is nothing to say in the chat.
    expect(state.messages).toEqual([]);

    (controller as any).store.setLoading(true);
    controller.cancel();
    const kinds = (controller as any).store.getState().messages.map((m: any) => m.noticeKind);
    expect(kinds).toEqual(["run_stopped"]);
  });

  it("offers the fixed chat surface plus pinned MCP, whatever the wording", async () => {
    const controller = createController("[MOKUN_CHAT_MODE]\nchat project", [
      { name: "mcp_figma_search", description: "Search Figma", execute: async () => "" },
      { name: "mcp_codegraph_codegraph_context", description: "CodeGraph", execute: async () => "" }
    ]);

    await prepareTools(controller, "create a powerpoint and scan the attached project");
    const diagnostics = controller.getToolDiagnostics();
    const visible = new Set(diagnostics.visibleToolNames);

    expect(diagnostics.profile).toBe("chat");
    for (const name of [
      "create_presentation",
      "artifact",
      "create_whiteboard_artifact",
      "web_search",
      "run_analysis",
      "shell_exec",
      "recall_memories"
    ]) {
      expect(visible.has(name), name).toBe(true);
    }
    expect(visible.has("enable_tool_group")).toBe(false);
    expect(visible.has("git_status")).toBe(false);
    expect(visible.has("mcp_figma_search")).toBe(true);
    expect(visible.has("mcp_codegraph_codegraph_context")).toBe(true);
    expect(diagnostics.codeGraphStatus).toBe("available-lazy");
    expect(diagnostics.chatToolCatalog?.map((group) => group.id)).toContain("presentations");
  });

  it("does not reshape the chat tool block for an HTML presentation (steered at call time)", async () => {
    const greeting = createController("[MOKUN_CHAT_MODE]\nchat project");
    await prepareTools(greeting, "hello there");
    const reference = greeting.getToolDiagnostics().visibleToolNames;
    for (const query of [
      "Create a nice HTML presentation about dinosaurs with internet images",
      "Baue eine spannende HTML Präsentation über Dinosaurier aus sales.csv"
    ]) {
      const controller = createController("[MOKUN_CHAT_MODE]\nchat project");
      await prepareTools(controller, query);
      expect(controller.getToolDiagnostics().visibleToolNames, query).toEqual(reference);
    }
    expect(reference).toContain("run_analysis");
    expect(reference).toContain("create_whiteboard_artifact");
  });

  it("loads a deferred MCP server only through enable_mcp_server and holds it", async () => {
    const controller = createController(
      "[MOKUN_CHAT_MODE]\nchat project",
      [
        {
          name: "mcp_playwright_browser_navigate",
          description: "Navigate a browser page",
          execute: async () => ""
        }
      ],
      []
    );

    await prepareTools(controller, "let me use the browser mcp to open the page");
    const before = controller.getToolDiagnostics().visibleToolNames;
    expect(before).toContain("enable_mcp_server");
    expect(before).not.toContain("mcp_playwright_browser_navigate");

    const enabled = JSON.parse(await controller.enableMcpServerForTask("playwright")) as {
      success: boolean;
    };
    expect(enabled.success).toBe(true);
    expect([...(controller as any).toolSurface.taskEnabledMcpServers]).toContain("playwright");
    expect((controller as any).toolSurface.mcpServerHold.active()).toContain("playwright");
  });

  it("does not drop inspector-unpinned MCP until compaction", () => {
    const controller = createController("[MOKUN_CHAT_MODE]\nchat project", [
      { name: "mcp_playwright_browser_navigate", description: "Navigate", execute: async () => "" },
      { name: "mcp_github_search", description: "Search", execute: async () => "" }
    ]);
    (controller as any).toolSurface.taskEnabledMcpServers = new Set(["playwright", "github"]);
    (controller as any).toolSurface.sessionExposedToolNames = [
      "mcp_playwright_browser_navigate",
      "mcp_github_search"
    ];
    controller.setTaskEnabledMcpServers(["playwright"]);
    expect([...(controller as any).toolSurface.taskEnabledMcpServers]).toEqual(
      expect.arrayContaining(["playwright", "github"])
    );

    controller.pruneAutoSurfaceAtCompaction();
    expect([...(controller as any).toolSurface.taskEnabledMcpServers]).toEqual(["playwright"]);
    expect((controller as any).toolSurface.sessionExposedToolNames).toEqual([
      "mcp_playwright_browser_navigate"
    ]);
  });

  it("keeps a served MCP description byte-stable across a reconnect until compaction", async () => {
    const original = {
      name: "mcp_notion_search",
      description: "Search Notion pages",
      execute: async () => ""
    };
    const controller = createController("[MOKUN_CHAT_MODE]\nchat project", [original]);
    await prepareTools(controller, "hello");
    const describe = async () => {
      const result = await (controller as any).prepareTools("hello");
      return result.routerTools.find((tool: any) => tool.name === "mcp_notion_search")?.description;
    };
    expect(await describe()).toBe("Search Notion pages");

    controller.updateMcpTools(
      [{ ...original, description: "Search Notion pages (v2 wording)" }],
      ["mcp_notion_search"]
    );
    expect(await describe()).toBe("Search Notion pages");

    controller.pruneAutoSurfaceAtCompaction();
    expect(await describe()).toBe("Search Notion pages (v2 wording)");
  });

  it("releases an unused held MCP server on the second compaction epoch; builtins stay", () => {
    const controller = createController("[MOKUN_CHAT_MODE]\nchat project", [
      { name: "mcp_playwright_browser_navigate", description: "Navigate", execute: async () => "" }
    ]);
    const hold = (controller as any).toolSurface.mcpServerHold;
    hold.hold(["playwright"]);
    (controller as any).toolSurface.taskEnabledMcpServers = new Set(["playwright"]);
    (controller as any).toolSurface.sessionExposedToolNames = [
      "web_search",
      "mcp_playwright_browser_navigate"
    ];

    controller.pruneAutoSurfaceAtCompaction();
    expect(hold.active()).toContain("playwright");
    expect([...(controller as any).toolSurface.taskEnabledMcpServers]).toContain("playwright");
    expect((controller as any).toolSurface.sessionExposedToolNames).toEqual([
      "web_search",
      "mcp_playwright_browser_navigate"
    ]);

    controller.pruneAutoSurfaceAtCompaction();
    expect(hold.active()).toEqual([]);
    expect([...(controller as any).toolSurface.taskEnabledMcpServers]).toEqual([]);
    expect((controller as any).toolSurface.sessionExposedToolNames).toEqual(["web_search"]);
  });

  it("keeps skill-declared MCP through compaction prune", () => {
    const controller = createController("[MOKUN_CHAT_MODE]\nchat project", [
      { name: "mcp_playwright_browser_navigate", description: "Navigate", execute: async () => "" }
    ]);
    (controller as any).deps.skillService = {
      getActiveSkillDeclaredMcpServers: () => ["playwright"]
    };
    (controller as any).toolSurface.taskEnabledMcpServers = new Set(["playwright"]);
    (controller as any).toolSurface.sessionExposedToolNames = ["mcp_playwright_browser_navigate"];

    controller.pruneAutoSurfaceAtCompaction();
    controller.pruneAutoSurfaceAtCompaction();
    expect([...(controller as any).toolSurface.taskEnabledMcpServers]).toContain("playwright");
    expect((controller as any).toolSurface.sessionExposedToolNames).toContain(
      "mcp_playwright_browser_navigate"
    );
  });

  it("names the unavailable servers when enable_mcp_server is refused", async () => {
    const controller = createController(
      "[MOKUN_CHAT_MODE]\nchat project",
      [{ name: "mcp_playwright_browser_navigate", description: "Nav", execute: async () => "" }],
      [],
      { getMcpUnavailableServers: () => ["searchConsole"] }
    );

    const denied = JSON.parse(await controller.enableMcpServerForTask("gsc")) as {
      success: boolean;
      unavailableServers?: string[];
      hint?: string;
    };
    expect(denied.success).toBe(false);
    expect(denied.unavailableServers).toEqual(["searchConsole"]);
    expect(denied.hint).toContain("unavailableServers");
  });

  it("rejects enable_mcp_server and inspector pins for settings-disabled servers", async () => {
    const controller = createController(
      "[MOKUN_CHAT_MODE]\nchat project",
      [
        {
          name: "mcp_playwright_browser_navigate",
          description: "Navigate",
          execute: async () => ""
        },
        { name: "mcp_github_search", description: "Search", execute: async () => "" }
      ],
      [],
      { mcpDisabledServerNames: ["github"] }
    );

    expect(controller.getToolDiagnostics().mcpServerCatalog.map((entry) => entry.serverId)).toEqual(
      ["playwright"]
    );

    const denied = JSON.parse(await controller.enableMcpServerForTask("github")) as {
      success: boolean;
      availableServers: string[];
    };
    expect(denied.success).toBe(false);
    expect(denied.availableServers).toEqual(["playwright"]);
    expect([...(controller as any).toolSurface.taskEnabledMcpServers]).toEqual([]);

    controller.setTaskEnabledMcpServers(["github", "playwright"]);
    expect([...(controller as any).toolSurface.taskEnabledMcpServers]).toEqual(["playwright"]);

    const allowed = JSON.parse(await controller.enableMcpServerForTask("playwright")) as {
      success: boolean;
      server: string;
    };
    expect(allowed.success).toBe(true);
    expect(allowed.server).toBe("playwright");
  });

  it("keeps auto-attached servers that are not on the settings deny list", async () => {
    const controller = createController(
      "[MOKUN_CHAT_MODE]\nchat project",
      [
        {
          name: "mcp_codegraph-workspace_codegraph_explore",
          description: "Explore",
          execute: async () => ""
        },
        { name: "mcp_github_search", description: "Search", execute: async () => "" }
      ],
      [],
      { mcpDisabledServerNames: ["github"] }
    );
    const allowed = JSON.parse(await controller.enableMcpServerForTask("codegraph-workspace")) as {
      success: boolean;
      server: string;
    };
    expect(allowed.success).toBe(true);
    expect(allowed.server).toBe("codegraph-workspace");
  });

  it("drops task-enabled MCP when the server is added to the settings deny list", () => {
    const playwright = {
      name: "mcp_playwright_browser_navigate",
      description: "Navigate",
      execute: async () => ""
    };
    const github = {
      name: "mcp_github_search",
      description: "Search",
      execute: async () => ""
    };
    const controller = createController(
      "[MOKUN_CHAT_MODE]\nchat project",
      [playwright, github],
      [],
      {
        mcpDisabledServerNames: []
      }
    );
    (controller as any).toolSurface.taskEnabledMcpServers = new Set(["playwright", "github"]);
    (controller as any).toolSurface.sessionComposerMcpPins = new Set(["github"]);

    controller.updateMcpTools(
      [playwright, github],
      [],
      ["playwright"],
      ["playwright", "github"],
      ["github"]
    );
    expect([...(controller as any).toolSurface.taskEnabledMcpServers]).toEqual(["playwright"]);
    expect([...(controller as any).toolSurface.sessionComposerMcpPins]).toEqual([]);
    expect(controller.getToolDiagnostics().mcpServerCatalog.map((entry) => entry.serverId)).toEqual(
      ["playwright"]
    );
  });

  it("uses the latest user request and todos for resume tool selection in chat", async () => {
    const requests: Array<{ messages: Array<{ content?: unknown }>; tools?: any[] }> = [];
    const store = new AgentStore({
      activeModel: "test",
      providerHealth: "healthy",
      messages: [
        {
          id: "u1",
          order: 1,
          createdAt: 1,
          role: "user",
          text: "und hast du auch was zu sample-app.example in seinem zusammenhang gefunden?"
        }
      ],
      todos: [
        {
          id: "todo-1",
          content: "Recherche zu sample-app.example im Zusammenhang mit Sample User",
          status: "in_progress"
        }
      ]
    });
    const controller = new AgentController(store, {
      gateway: {
        async *streamChatCompletion(request: {
          messages: Array<{ content?: unknown }>;
          tools?: any[];
        }) {
          requests.push(request);
          yield contentChunk("done");
          yield finishChunk();
        }
      } as any,
      selectionStore: {
        getModelForRole: async (role: string) => ({
          role,
          modelId: "qwen3.6-35b-a3b",
          source: "default"
        })
      } as any,
      workspaceRoot: testWorkspaceRoot,
      getWorkspaceSummary: () => "[MOKUN_CHAT_MODE]\nchat project",
      docsyncManager: {} as any,
      executeBuiltinTool: async () => ""
    });

    await controller.sendComposer("", { isResume: true });

    const diagnostics = controller.getToolDiagnostics();
    const requestText = requests[0]!.messages
      .map((message) => String(message.content ?? ""))
      .join("\n");
    const toolNames = requests[0]!.tools?.map((tool) => tool.function.name) ?? [];
    expect(requestText).toContain("sample-app.example");
    expect(diagnostics.visibleToolNames).toContain("web_search");
    expect(toolNames).toContain("web_search");
  });

  it("uses the explicitly selected model for German chat even when Qwen is available", async () => {
    const requestedModels: string[] = [];
    const selectedModel = "gemma-4-26b-a4b-it-ultra-uncensored-heretic";
    const store = new AgentStore({
      activeModel: selectedModel,
      providerHealth: "healthy"
    });
    const controller = new AgentController(store, {
      gateway: {
        async *streamChatCompletion(request: { model: string }) {
          requestedModels.push(request.model);
          yield contentChunk("Gemma antwortet auf Deutsch.");
          yield finishChunk();
        }
      } as any,
      selectionStore: {
        getModelForRole: async (role: string) => ({
          role,
          modelId: selectedModel,
          source: "default"
        })
      } as any,
      workspaceRoot: testWorkspaceRoot,
      getWorkspaceSummary: () => "[MOKUN_CHAT_MODE]\nchat project",
      docsyncManager: {} as any,
      executeBuiltinTool: async () => ""
    });

    await controller.sendComposer("Erkläre mir kurz, warum Dinosaurier Federn hatten.");

    expect(requestedModels).toEqual([selectedModel]);
  });

  it("derives edit guidance from the active model rather than model-like user text", async () => {
    const requests: Array<{ messages: Array<{ content?: unknown }> }> = [];
    const store = new AgentStore({
      activeModel: "llama-3.2-3b-instruct",
      providerHealth: "healthy"
    });
    const controller = new AgentController(store, {
      gateway: {
        async *streamChatCompletion(request: { messages: Array<{ content?: unknown }> }) {
          requests.push(request);
          yield contentChunk("Done.");
          yield finishChunk();
        }
      } as any,
      selectionStore: {
        getModelForRole: async (role: string) => ({
          role,
          modelId: "llama-3.2-3b-instruct",
          source: "default"
        })
      } as any,
      workspaceRoot: testWorkspaceRoot,
      getWorkspaceSummary: () => "[MOKUN_CHAT_MODE]\nchat project",
      docsyncManager: {} as any,
      executeBuiltinTool: async () => ""
    });

    await controller.sendComposer("fix the 70b parser bug in src/app.ts");

    expect(requests.length).toBeGreaterThanOrEqual(1);
    const cacheKeyParts = String((controller as any).session.promptCache?.key ?? "").split("\0");
    expect(cacheKeyParts).toContain("whole");
    expect(cacheKeyParts).not.toContain("replace");
  });
});

describe("AgentController typed slash transcript", () => {
  function createRecordingController() {
    const userContents: unknown[] = [];
    const store = new AgentStore({ activeModel: "test", providerHealth: "healthy" });
    const controller = new AgentController(store, {
      gateway: {
        async *streamChatCompletion(request: {
          messages: Array<{ role: string; content?: unknown }>;
        }) {
          userContents.push(request.messages.filter((m) => m.role === "user").at(-1)?.content);
          yield contentChunk("Done.");
          yield finishChunk();
        }
      } as any,
      selectionStore: {
        getModelForRole: async (role: string) => ({ role, modelId: "test", source: "default" })
      } as any,
      workspaceRoot: testWorkspaceRoot,
      getWorkspaceSummary: () => "[MOKUN_CHAT_MODE]\nchat project",
      docsyncManager: {} as any,
      executeBuiltinTool: async () => ""
    });
    return { controller, store, userContents };
  }

  it.each([
    [
      "/whiteboard bitte bau ein whiteboard zum thema change management",
      "bitte bau ein whiteboard"
    ],
    ["/goal finish the remaining slices", "finish the remaining slices"]
  ])(
    "stores %s as typed (optimistic rows reconcile, regenerate re-sends it) while the model gets the arguments",
    async (typed, argumentsText) => {
      const { controller, store, userContents } = createRecordingController();

      await controller.sendComposer(`  ${typed}  `);

      const userRows = store.getState().messages.filter((message) => message.role === "user");
      expect(userRows.map((message) => message.text)).toEqual([typed]);
      const modelUser = JSON.stringify(userContents[0]);
      expect(modelUser).toContain(argumentsText);
      expect(modelUser).not.toContain(typed.split(" ")[0]);
    }
  );

  it("delivers a typed slash command to the model in the user's voice, in history, on every turn", async () => {
    const requests: Array<Array<{ role: string; content?: unknown }>> = [];
    const store = new AgentStore({ activeModel: "test", providerHealth: "healthy" });
    const controller = new AgentController(store, {
      gateway: {
        async *streamChatCompletion(request: {
          messages: Array<{ role: string; content?: unknown }>;
        }) {
          requests.push(request.messages.map((message) => ({ ...message })));
          yield contentChunk("Done.");
          yield finishChunk();
        }
      } as any,
      selectionStore: {
        getModelForRole: async (role: string) => ({ role, modelId: "test", source: "default" })
      } as any,
      workspaceRoot: testWorkspaceRoot,
      getWorkspaceSummary: () => "[MOKUN_CHAT_MODE]\nchat project",
      docsyncManager: {} as any,
      executeBuiltinTool: async () => ""
    });

    await controller.sendComposer("/whiteboard zum thema change management");
    await controller.sendComposer("mach die schrift größer");

    const text = (message: { content?: unknown }) => JSON.stringify(message.content ?? "");
    for (const messages of requests) {
      const commandIndex = messages.findIndex((message) =>
        text(message).includes("[MOKUN COMPOSER COMMAND]")
      );
      expect(commandIndex).toBeGreaterThanOrEqual(0);
      const command = messages[commandIndex]!;
      expect(command.role).toBe("user");
      expect(text(command)).toContain("Preferred tool: create_whiteboard_artifact");
      expect(text(command)).not.toContain("<system-reminder>");
      // Directly before the message it belongs to — not in the trailing tail.
      expect(text(messages[commandIndex + 1]!)).toContain("zum thema change management");
    }
    // Committed once, never re-served per submit.
    const occurrences = requests[1]!.filter((message) =>
      text(message).includes("[MOKUN COMPOSER COMMAND]")
    );
    expect(occurrences).toHaveLength(1);
  });
});

describe("AgentController resume attachment re-admission", () => {
  function createResumeHarness(readmitStored: (sid: string, message: any) => Promise<any>) {
    const workspaceRoot = makeTempDirSync("mokun-resume-");
    const requests: Array<{ messages: Array<{ role: string; content?: unknown }> }> = [];
    const releaseRun = vi.fn(async () => undefined);
    const store = new AgentStore({
      activeModel: "qwen3.6-27b",
      providerHealth: "healthy"
    });
    const controller = new AgentController(store, {
      gateway: {
        async *streamChatCompletion(request: {
          messages: Array<{ role: string; content?: unknown }>;
        }) {
          requests.push(request);
          yield contentChunk(
            "Die Bildanfrage wurde vollständig verarbeitet; die Antwort beschreibt nur tatsächlich verfügbare Bilddaten und erfindet keine fehlenden visuellen Details."
          );
          yield finishChunk();
        }
      } as any,
      selectionStore: {
        getModelForRole: async (role: string) => ({
          role,
          modelId: "qwen3.6-27b",
          source: "default"
        })
      } as any,
      workspaceRoot,
      getWorkspaceSummary: () => "[MOKUN_CHAT_MODE]\nchat project",
      docsyncManager: {} as any,
      executeBuiltinTool: async () => "",
      attachments: { readmitStored, releaseRun } as any
    });
    return { controller, store, requests, releaseRun };
  }

  it("re-admits the interrupted turn's images from their durable paths", async () => {
    const { writeFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const dir = makeTempDirSync("mokun-resume-test-");
    const imagePath = join(dir, "photo.png");
    writeFileSync(imagePath, Buffer.from([0x89, 0x50, 0x4e, 0x47]));

    const readmitCalls: string[][] = [];
    const { controller, store, requests, releaseRun } = createResumeHarness(
      async (_sid, message) => {
        readmitCalls.push(message.attachmentPaths ?? []);
        return {
          images: [
            {
              id: "img-1",
              sessionId: "s",
              originalPath: imagePath,
              tempPath: imagePath,
              mimeType: "image/png",
              extension: ".png",
              sizeBytes: 4,
              width: 100,
              height: 100,
              createdAt: Date.now()
            }
          ],
          documents: [],
          failures: [],
          ids: ["att-1"]
        };
      }
    );
    store.applyUserMessage("Bitte eine Fotokritik zu diesem Bild", [imagePath]);

    await controller.sendComposer("", { isResume: true });

    expect(readmitCalls).toEqual([[imagePath]]);
    expect(requests.length).toBeGreaterThanOrEqual(1);
    const hasImageBlock = requests[0]!.messages.some(
      (message) =>
        Array.isArray(message.content) &&
        (message.content as Array<{ type?: string }>).some((block) => block.type === "image_url")
    );
    expect(hasImageBlock).toBe(true);
    expect(releaseRun).toHaveBeenCalledWith(["att-1"]);
  });

  it("tells the model through the manifest when a stored image is gone", async () => {
    const { controller, store, requests } = createResumeHarness(async () => ({
      images: [],
      documents: [],
      ids: [],
      failures: [
        {
          label: "photo.png",
          path: "/tmp/gone/photo.png",
          code: "attachment_missing",
          message: "The file photo.png could not be found."
        }
      ]
    }));
    store.applyUserMessage("Bitte eine Fotokritik zu diesem Bild", ["/tmp/gone/photo.png"]);

    await controller.sendComposer("", { isResume: true });

    expect(requests.length).toBeGreaterThanOrEqual(1);
    const text = requests[0]!.messages
      .map((message) => (typeof message.content === "string" ? message.content : ""))
      .join("\n");
    expect(text).toContain("(unavailable) `photo.png`");
    expect(text).toContain("status=attachment_missing");
    expect(text).toMatch(/tell the user plainly/);
    expect(text).not.toContain("[ATTACHMENT ERROR]");
  });
});

describe("AgentController code tool profile", () => {
  it("keeps shell and CodeGraph visible without duplicate tool schemas in code god mode", async () => {
    const controller = createController("root: /tmp/mokun-test\nproject: code", [
      { name: "mcp_codegraph_codegraph_context", description: "CodeGraph", execute: async () => "" }
    ]);

    await prepareTools(controller, "inspect codegraph and run tests");
    const diagnostics = controller.getToolDiagnostics();
    const visible = new Set(diagnostics.visibleToolNames);

    expect(diagnostics.profile).toBe("code");
    expect(visible.has("shell_exec")).toBe(true);
    expect(visible.has("workspace_consistency_check")).toBe(false);
    expect(visible.has("workspace_verify_project")).toBe(true);
    expect(visible.has("mcp_codegraph_codegraph_context")).toBe(true);
    expect(diagnostics.codeGraphStatus).toBe("available-lazy");
    expect(diagnostics.visibleToolNames.length).toBe(visible.size);
  });

  it("cold-pins planning and verify families without intent phrasing in code god mode", async () => {
    mkdirSync(join(testWorkspaceRoot, "src"), { recursive: true });
    writeFileSync(join(testWorkspaceRoot, "src", "a.ts"), "export const a = 1;\n");
    writeFileSync(join(testWorkspaceRoot, "src", "b.ts"), "export const b = 2;\n");
    writeFileSync(join(testWorkspaceRoot, "src", "c.ts"), "export const c = 3;\n");
    const verifyController = createController("root: /tmp/mokun-test\nproject: code");
    await prepareTools(verifyController, "run the tests and verify the project");
    const verifyVisible = new Set(verifyController.getToolDiagnostics().visibleToolNames);
    expect(verifyVisible.has("workspace_verify_project")).toBe(true);
    expect(verifyVisible.has("workspace_quality_scan")).toBe(false);
    expect(verifyVisible.has("workspace_browser_verify")).toBe(true);

    const readOnlyController = createController("root: /tmp/mokun-test\nproject: code");
    await prepareTools(readOnlyController, "explain how the auth flow works in this repo");
    const readOnlyDiag = readOnlyController.getToolDiagnostics();
    expect(readOnlyDiag.alwaysOnToolNames).toContain("workspace_verify_project");
    expect(readOnlyDiag.alwaysOnToolNames).not.toContain("workspace_quality_scan");
    expect(readOnlyDiag.alwaysOnToolNames).not.toContain("workspace_consistency_check");
    expect(readOnlyDiag.alwaysOnToolNames).not.toContain("workspace_perf_scan");
    expect(readOnlyDiag.alwaysOnToolNames).toContain("workspace_browser_verify");
    expect(readOnlyDiag.visibleToolNames).toContain("workspace_browser_verify");
    expect(readOnlyDiag.visibleToolNames).not.toContain("create_presentation");
    expect(readOnlyDiag.visibleToolNames).toContain("run_analysis");
    expect(readOnlyDiag.alwaysOnToolNames).toContain("workplan");
    expect(readOnlyDiag.alwaysOnToolNames).not.toContain("project_map");
    expect(readOnlyDiag.alwaysOnToolNames).toContain("workplan");
    expect(readOnlyDiag.alwaysOnToolNames).toContain("workspace_bootstrap_stack");
    expect(readOnlyDiag.visibleToolNames).not.toContain("create_whiteboard_artifact");
    expect(readOnlyDiag.visibleToolNames).not.toContain("validate_artifact");
  });

  it("keeps office schemas and chat artifacts out of a plain code fix turn", async () => {
    const controller = createController("root: /tmp/mokun-test\nproject: code");
    await prepareTools(controller, "fix the auth bug in login.ts");
    const diag = controller.getToolDiagnostics();
    const visible = new Set(diag.visibleToolNames);
    expect(visible.has("create_presentation")).toBe(false);
    expect(visible.has("create_document")).toBe(false);
    expect(visible.has("create_spreadsheet")).toBe(false);
    expect(visible.has("create_whiteboard_artifact")).toBe(false);
    expect(visible.has("validate_artifact")).toBe(false);
    expect(visible.has("run_analysis")).toBe(true);
    expect(visible.has("workspace_navigate")).toBe(true);
    expect(visible.has("workspace_integration_check")).toBe(false);
    expect(visible.has("workspace_create")).toBe(true);
    expect(visible.has("workspace_replace")).toBe(true);
    expect(diag.alwaysOnToolNames).toContain("shell_exec");
    expect(diag.alwaysOnToolNames).toContain("web_search");
    expect(diag.alwaysOnToolNames).toContain("web_fetch");
    expect(diag.alwaysOnToolNames).toContain("shell_start");
    expect(visible.has("shell_task")).toBe(true);
    expect(diag.alwaysOnToolNames).toContain("shell_task");
    for (const name of ["shell_read", "shell_wait", "shell_stdin", "shell_kill", "shell_list"]) {
      expect(visible.has(name)).toBe(false);
      expect(diag.alwaysOnToolNames).not.toContain(name);
    }
  });

  it("keeps chat artifact tools out of the code capability pool", async () => {
    const controller = createController("root: /tmp/mokun-test\nproject: code");
    const result = await (controller as any).prepareTools("build a 3d solar system sim");
    const capability = new Set(result.subAgentTools.map((tool: { name: string }) => tool.name));
    expect(capability.has("validate_artifact")).toBe(false);
    expect(capability.has("create_artifact")).toBe(false);
    expect(capability.has("artifact")).toBe(false);
    expect(capability.has("create_whiteboard_artifact")).toBe(false);
    expect(capability.has("create_presentation")).toBe(false);
    expect(capability.has("create_document")).toBe(false);
    expect(capability.has("create_spreadsheet")).toBe(false);
    expect(capability.has("workspace_create")).toBe(true);
  });

  it("pins web_fetch on research intent and shell_start on background shell intent", async () => {
    const research = createController("root: /tmp/mokun-test\nproject: code");
    await prepareTools(research, "Look up the latest API docs and summarize the breaking changes");
    expect(research.getToolDiagnostics().alwaysOnToolNames).toContain("web_fetch");

    const background = createController("root: /tmp/mokun-test\nproject: code");
    await prepareTools(background, "start the dev server in the background");
    expect(background.getToolDiagnostics().alwaysOnToolNames).toContain("shell_start");
  });

  it("pins light QA with verify intent", async () => {
    const controller = createController("root: /tmp/mokun-test\nproject: code");
    await prepareTools(controller, "run the tests and verify the project");
    const visible = new Set(controller.getToolDiagnostics().visibleToolNames);
    expect(visible.has("workspace_integration_check")).toBe(false);
    expect(visible.has("workspace_verify_project")).toBe(true);
  });

  it("pins planning tools on greenfield code god turns", async () => {
    const controller = createController("root: /tmp/mokun-test\nproject: code");
    await prepareTools(controller, "build a website with frontend and backend");
    const alwaysOn = new Set(controller.getToolDiagnostics().alwaysOnToolNames);
    expect(alwaysOn.has("workplan")).toBe(true);
    expect(alwaysOn.has("project_map")).toBe(false);
    expect(alwaysOn.has("workspace_bootstrap_stack")).toBe(true);
  });

  it("does not admit create_presentation from narrated-missing recovery on code", async () => {
    const controller = createController("root: /tmp/mokun-test\nproject: code");
    await (controller as any).prepareTools(
      "I will call create_presentation next",
      "narrated_missing_tool"
    );
    expect(controller.getToolDiagnostics().visibleToolNames).not.toContain("create_presentation");
  });

  it("keeps browser QA MCP tools visible in code god mode when configured", async () => {
    const controller = createController("root: /tmp/mokun-test\nproject: code", [
      {
        name: "mcp_browser_page_screenshot",
        description: "Capture browser screenshots",
        execute: async () => ""
      },
      {
        name: "mcp_playwright_console_messages",
        description: "Read browser console messages",
        execute: async () => ""
      }
    ]);

    await prepareTools(controller, "build a website with frontend and backend");
    const diagnostics = controller.getToolDiagnostics();
    const visible = new Set(diagnostics.visibleToolNames);

    expect(diagnostics.profile).toBe("code");
    expect(visible.has("mcp_browser_page_screenshot")).toBe(true);
    expect(visible.has("mcp_playwright_console_messages")).toBe(true);
  });

  it("pins the web_fetch frontdoor for English and German collection prompts", async () => {
    const noisyMcpTools = Array.from({ length: 50 }, (_, index) => ({
      name: `mcp_service_${index}_rare_action`,
      description: `Rare integration action ${index}`,
      execute: async () => ""
    }));
    const controller = createController("root: /tmp/mokun-test\nproject: code", noisyMcpTools, []);

    await prepareTools(
      controller,
      "Bitte sammle alle Beiträge, Kommentare und Likes von diesem Pixelfed Profil."
    );
    expect(controller.getToolDiagnostics().visibleToolNames).toContain("web_fetch");
    expect(controller.getToolDiagnostics().visibleToolNames).not.toContain("web_collect");

    await prepareTools(
      controller,
      "Gather all posts and comments from this dynamic website and build a dashboard."
    );
    expect(controller.getToolDiagnostics().visibleToolNames).toContain("web_fetch");
    expect(controller.getToolDiagnostics().visibleToolNames).not.toContain("web_collect");
  });

  it("never adds tools because of the request's wording (collection in any language)", async () => {
    const noisyMcpTools = Array.from({ length: 50 }, (_, index) => ({
      name: `mcp_service_${index}_rare_action`,
      description: `Rare integration action ${index}`,
      execute: async () => ""
    }));
    const browserTools = [
      {
        name: "mcp_playwright_browser_navigate",
        description: "Navigate a browser page",
        execute: async () => ""
      },
      {
        name: "mcp_playwright_browser_evaluate",
        description: "Evaluate JavaScript in a browser page",
        execute: async () => ""
      }
    ];
    const controller = createController(
      "root: /tmp/mokun-test\nproject: code",
      [...noisyMcpTools, ...browserTools],
      []
    );

    await prepareTools(
      controller,
      "please use web_collect to gather all posts, likes, and comments from this dynamic Pixelfed profile"
    );
    const visible = new Set(controller.getToolDiagnostics().visibleToolNames);

    // web_fetch (mode "collect") is the canonical collection frontdoor; lazy
    // MCP browsers load through enable_mcp_server, never through phrasing.
    expect(visible.has("web_fetch")).toBe(true);
    expect(visible.has("web_collect")).toBe(false);
    expect(visible.has("mcp_playwright_browser_navigate")).toBe(false);
    expect(visible.has("mcp_playwright_browser_evaluate")).toBe(false);
  });

  it("enable_mcp_server is a no-op when the server is already task-enabled and loaded", async () => {
    const mcpTools = [
      { name: "mcp_atlassian_getConfluencePage", description: "Get page", execute: async () => "" },
      { name: "mcp_atlassian_searchConfluence", description: "Search", execute: async () => "" }
    ];
    const controller = createController(
      "[MOKUN_CHAT_MODE]\nchat project",
      mcpTools,
      mcpTools.map((t) => t.name)
    );
    // Simulate what buildChatPlanAndTools does for chatMcpServers=["atlassian"].
    (controller as any).toolSurface.taskEnabledMcpServers.add("atlassian");
    await prepareTools(controller, "show me the Confluence page for onboarding");

    // Pre-condition: atlassian is task-enabled and loaded on the wire.
    const catalog = controller.getToolDiagnostics().mcpServerCatalog;
    const atlassian = catalog.find((e) => e.serverId === "atlassian");
    expect(atlassian?.taskEnabled).toBe(true);
    expect(atlassian?.loaded).toBe(true);

    // Calling enable_mcp_server for an already-loaded server must NOT trigger
    // a tool refresh — that would rebuild the schema block and force a full
    // KV re-prefill on the hybrid model.
    const result = JSON.parse(await controller.enableMcpServerForTask("atlassian")) as {
      success: boolean;
      refreshed: boolean;
      toolCount: number;
    };
    expect(result.success).toBe(true);
    expect(result.refreshed).toBe(false);
    expect(result.toolCount).toBe(2);
  });

  it("does not force every MCP tool into the code prompt when none are pinned", async () => {
    const noisyMcpTools = Array.from({ length: 50 }, (_, index) => ({
      name: `mcp_service_${index}_rare_action`,
      description: `Rare integration action ${index}`,
      execute: async () => ""
    }));
    const controller = createController("root: /tmp/mokun-test\nproject: code", noisyMcpTools, []);

    await prepareTools(controller, "run the existing tests");
    const diagnostics = controller.getToolDiagnostics();
    const visibleNoisyTools = diagnostics.visibleToolNames.filter((name) =>
      name.startsWith("mcp_service_")
    );

    expect(diagnostics.alwaysOnToolNames.some((name) => name.startsWith("mcp_service_"))).toBe(
      false
    );
    expect(visibleNoisyTools.length).toBeLessThan(noisyMcpTools.length);
  });
});
