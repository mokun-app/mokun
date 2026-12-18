import { describe, expect, it } from "vitest";

import {
  buildSystemPrompt,
  buildToolContextReminder,
  harnessOwnedPromptText
} from "./system-prompts.js";
import { CAVEMAN_RULES, getCavemanSystemPrompt, type CavemanLevel } from "../theme.js";
import {
  AmbientInputStore,
  createContextEpochController,
  createDefaultContextSourceRegistry
} from "../context-epoch/index.js";

describe("buildSystemPrompt caveman levels", () => {
  const base = {
    workspaceSummary: "root: /tmp/project\nproject: code",
    cwd: "/tmp/project",
    availableToolNames: ["workspace_read"]
  };

  it("omits caveman rules when level is off", () => {
    const prompt = buildSystemPrompt({ ...base, cavemanLevel: "off" });
    expect(prompt).not.toContain(CAVEMAN_RULES.lite);
    expect(prompt).not.toContain(CAVEMAN_RULES.full);
    expect(prompt).not.toContain(CAVEMAN_RULES.ultra);
  });

  it.each(["lite", "full", "ultra"] as CavemanLevel[])(
    "injects the %s rules into the prompt",
    (level) => {
      const prompt = buildSystemPrompt({ ...base, cavemanLevel: level });
      expect(prompt).toContain(CAVEMAN_RULES[level as Exclude<CavemanLevel, "off">]);
    }
  );

  it.each(["lite", "full", "ultra"] as CavemanLevel[])(
    "scopes the %s level to prose: code, tool-written content and app formats stay exact",
    (level) => {
      const rules = getCavemanSystemPrompt(level);
      expect(rules).toContain("Never compress: code, commands, paths, identifiers");
      expect(rules).toContain("file, document and artifact contents you write");
      expect(rules).toContain("fixed output format the app requests");
      expect(rules).toContain("security warnings");
      expect(rules).toContain("in whatever language you are replying in");
    }
  );

  it("keeps the level rules free of English-only word lists", () => {
    for (const level of ["lite", "full", "ultra"] as const) {
      expect(CAVEMAN_RULES[level]).not.toMatch(/a\/an\/the|just\/really/);
    }
  });
});

describe("buildSystemPrompt", () => {
  it("keeps chat artifact mechanics out of the shared prefix (2-06)", () => {
    const prompt = buildSystemPrompt({
      workspaceSummary: "[MOKUN_CHAT_MODE]\nProject: test",
      cavemanLevel: "off"
    });

    expect(prompt).toContain("JUDGMENT");
    expect(prompt).toContain("COMMUNICATION");
    expect(prompt).toContain("CHAT STORAGE:");
    expect(prompt).not.toContain("Building a visual or HTML artifact?");
    expect(prompt).not.toContain("HTML artifact defaults");
    expect(prompt).not.toContain("--accent:#bd7a2d");
    expect(prompt).not.toContain("Banned AI-slop tropes");
    expect(prompt).not.toContain("mokun:<artifact-slug>:state");
  });

  it("explains the transport-only intent field once in the stable prompt", () => {
    const prompt = buildSystemPrompt({
      workspaceSummary: "root: /tmp/project\nproject: code",
      cavemanLevel: "off"
    });
    expect(prompt).toContain("optional `i` field");
    expect(
      prompt.match(/One short sentence: what you are doing with this call and why/g)?.length
    ).toBe(1);
  });

  it("carries the code execution contract in the prefix", () => {
    const prompt = buildSystemPrompt({
      workspaceSummary: "root: /tmp/project\nproject: code",
      cavemanLevel: "off"
    });
    expect(prompt).toContain("WORKSPACE:");
    expect(prompt).toContain("autonomous coding agent");
    expect(prompt).toContain("[AUTO VERIFY]");
    expect(prompt).toContain("Batch independent reads and searches in one turn");
    expect(prompt).not.toContain("Agentic coding QA loop");
    expect(prompt).not.toContain("you cannot open a browser directly");
  });

  it("carries no loaded skill body: the prompt is the same whatever is loaded", () => {
    const prompt = buildSystemPrompt({
      workspaceSummary: "root: /tmp/project",
      cavemanLevel: "off",
      omitWorkspaceSuffix: true
    });
    expect(prompt).not.toContain("skill body");
    expect(prompt).not.toContain("ACTIVE SKILLS");
    expect(prompt.startsWith("You are Mokun")).toBe(true);
  });
});

describe("ambient placement (Context Epoch)", () => {
  it("keeps instructions in the epoch baseline, out of the system prompt", async () => {
    const ambient = new AmbientInputStore();
    ambient.set({
      env: {
        workspaceSummary: "root: /tmp/project\nproject: code",
        cwd: "/tmp/project",
        surface: "code"
      },
      instructions: { version: "1", content: "Always use tabs." }
    });
    const controller = createContextEpochController(
      createDefaultContextSourceRegistry(ambient),
      () => "e1"
    );
    await controller.admitAtBoundary({ addSystemNoticeOnce: () => true });
    expect(
      buildSystemPrompt({
        workspaceSummary: "root: /tmp/project\nproject: code",
        cavemanLevel: "off"
      })
    ).not.toContain("Always use tabs.");
    expect(controller.getAmbientBaselineSections()).toContain("Always use tabs.");
  });

  it("admits an instructions update without rewriting EpochBaseline", async () => {
    const ambient = new AmbientInputStore();
    ambient.set({
      env: {
        workspaceSummary: "root: /tmp/project",
        cwd: "/tmp/project",
        surface: "code"
      },
      instructions: { version: "1", content: "Always use tabs." }
    });
    const controller = createContextEpochController(
      createDefaultContextSourceRegistry(ambient),
      () => "e1"
    );
    const notices: string[] = [];
    const sink = {
      addSystemNoticeOnce(content: string) {
        notices.push(content);
        return true;
      }
    };
    await controller.admitAtBoundary(sink);
    const baseline = controller.getBaseline();
    ambient.set({ instructions: { version: "2", content: "Always use spaces." } });
    await controller.admitAtBoundary(sink);
    expect(controller.getBaseline()).toBe(baseline);
    expect(notices.some((n) => n.includes("Always use spaces."))).toBe(true);
  });
});

describe("buildToolContextReminder", () => {
  it("returns empty for the real builtin cold pins of both surfaces (Q12: a delta, not furniture)", async () => {
    const { selectCodeModeBuiltinTools, prepareControllerTools } =
      await import("../prepare-tools.js");
    const { BUILTIN_TOOLS } = await import("../../tools/agent-tools.js");
    const code = selectCodeModeBuiltinTools(BUILTIN_TOOLS).map((d) => d.function.name);
    expect(buildToolContextReminder({ availableToolNames: code })).toBe("");
    const chat = await prepareControllerTools({
      query: "q",
      workspaceSummary: "[MOKUN_CHAT_MODE]\nProject: test",
      executeBuiltinTool: async () => "",
      taskEnabledMcpServers: new Set(),
      resolveMcpUnavailableServers: () => []
    });
    expect(buildToolContextReminder({ availableToolNames: chat.exposedToolNames })).toBe("");
  });

  it("includes MCP inventory when catalog is non-empty", () => {
    const reminder = buildToolContextReminder({
      availableToolNames: ["mcp_playwright_browser_navigate"],
      mcpServerCatalog: [
        {
          serverId: "playwright",
          toolCount: 1,
          loaded: true,
          loadedToolCount: 1,
          taskEnabled: true,
          sampleToolNames: ["mcp_playwright_browser_navigate"]
        }
      ]
    });
    expect(reminder.startsWith("[TOOL CONTEXT]")).toBe(true);
    expect(reminder).toContain("**playwright**");
  });

  it("names no particular MCP docs server for a connected tool", () => {
    const reminder = buildToolContextReminder({
      availableToolNames: ["search_docs", "workspace_read", "mcp_context7_query-docs"]
    });
    expect(reminder).not.toContain("Context7");
    expect(reminder).not.toContain("resolve-library-id");
  });

  it("does not mention MCP servers omitted from the catalog", () => {
    const reminder = buildToolContextReminder({
      availableToolNames: ["mcp_playwright_browser_navigate", "mcp_github_search"],
      mcpServerCatalog: [
        {
          serverId: "playwright",
          toolCount: 1,
          loaded: true,
          loadedToolCount: 1,
          taskEnabled: true,
          sampleToolNames: ["mcp_playwright_browser_navigate"]
        }
      ],
      mcpUnavailableServerNames: ["github"]
    });
    expect(reminder).toContain("**playwright**");
    expect(reminder).not.toContain("**github**");
  });

  const idleServer = {
    serverId: "analytics",
    toolCount: 8,
    loaded: false,
    loadedToolCount: 0,
    taskEnabled: false,
    sampleToolNames: []
  };
  const loadedServer = {
    serverId: "notes",
    toolCount: 2,
    loaded: true,
    loadedToolCount: 2,
    taskEnabled: true,
    sampleToolNames: ["mcp_notes_read"]
  };

  it("lists a not-loaded server only when this surface offers a loading route", () => {
    const without = buildToolContextReminder({
      availableToolNames: ["mcp_notes_read"],
      mcpServerCatalog: [loadedServer, idleServer]
    });
    expect(without).toContain("**notes**");
    expect(without).not.toContain("**analytics**");
    expect(without).not.toContain("cannot be loaded");
    expect(without).not.toContain("enable_mcp_server");

    const withLoader = buildToolContextReminder({
      availableToolNames: ["mcp_notes_read", "enable_mcp_server"],
      mcpServerCatalog: [loadedServer, idleServer]
    });
    expect(withLoader).toContain("**analytics**");
    expect(withLoader.match(/enable_mcp_server/g)).toHaveLength(1);
  });

  it("compacts MCP inventory to one line when steering is minimal", () => {
    const verbose = buildToolContextReminder({
      availableToolNames: ["mcp_playwright_browser_navigate"],
      mcpServerCatalog: [
        {
          serverId: "playwright",
          toolCount: 12,
          loaded: true,
          loadedToolCount: 12,
          taskEnabled: true,
          sampleToolNames: ["mcp_playwright_browser_navigate"]
        }
      ],
      steering: "verbose"
    });
    const minimal = buildToolContextReminder({
      availableToolNames: ["mcp_playwright_browser_navigate"],
      mcpServerCatalog: [
        {
          serverId: "playwright",
          toolCount: 12,
          loaded: true,
          loadedToolCount: 12,
          taskEnabled: true,
          sampleToolNames: ["mcp_playwright_browser_navigate"]
        }
      ],
      steering: "minimal"
    });
    expect(minimal).toContain("MCP: playwright:loaded");
    expect(minimal).not.toContain("Loaded MCP tools in this request");
    expect(minimal.length).toBeLessThan(verbose.length);
    expect(minimal.length).toBeLessThanOrEqual(1024);
  });
  it("tells the model how to reach the off-wire tools of a partly loaded server", () => {
    const browser = {
      serverId: "browser-lab",
      toolCount: 25,
      loaded: true,
      loadedToolCount: 4,
      taskEnabled: false,
      sampleToolNames: ["mcp_browser-lab_navigate"],
      route: "native" as const
    };
    const wire = ["mcp_browser-lab_navigate", "search_mcp_tools", "call_mcp_tool"];
    const verbose = buildToolContextReminder({
      availableToolNames: wire,
      mcpServerCatalog: [browser]
    });
    expect(verbose).toContain("**browser-lab**: 25 tool(s) — 4 loaded, the rest via search");
    expect(verbose).toContain("`search_mcp_tools` → `call_mcp_tool`");
    expect(verbose).not.toContain("already loaded");
    const minimal = buildToolContextReminder({
      availableToolNames: wire,
      mcpServerCatalog: [browser],
      steering: "minimal"
    });
    expect(minimal).toContain("browser-lab:4/25");
    expect(minimal).toContain("search_mcp_tools → call_mcp_tool");
    // No search pair on this surface: the partial count would point nowhere.
    const noSearch = buildToolContextReminder({
      availableToolNames: ["mcp_browser-lab_navigate"],
      mcpServerCatalog: [browser]
    });
    expect(noSearch).toContain("— loaded this task");
    expect(noSearch).not.toContain("search_mcp_tools");
  });
});

describe("harnessOwnedPromptText", () => {
  const prompt = buildSystemPrompt({
    workspaceSummary: "Fictional project at /tmp/demo",
    cwd: "/tmp/demo",
    cavemanLevel: "off"
  } as unknown as Parameters<typeof buildSystemPrompt>[0]);

  it("keeps the harness doctrine and leaves the workspace block out", () => {
    const owned = harnessOwnedPromptText(prompt);
    expect(prompt).toContain("Fictional project");
    expect(owned).toContain("TOOL USE");
    expect(owned).not.toContain("Fictional project");
  });

  it("is empty for a prompt the harness did not build", () => {
    expect(harnessOwnedPromptText("A prompt from elsewhere.")).toBe("");
  });
});
