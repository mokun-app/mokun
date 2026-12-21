import { describe, expect, it } from "vitest";

import { designProjectSentinel } from "../chat/chat-workspace-summary.js";
import type { DesignOutputType } from "../design/design-project.js";
import { BUILTIN_TOOLS } from "../tools/agent-tools.js";
import { CHAT_TOOL_GROUP_MEMBERS } from "../tools/chat-tool-groups.js";
import {
  DESIGN_PROJECT_TOOL_NAMES,
  resolveChatClientProfile,
  resolveChatDeferredToolNames
} from "../tools/chat-tool-surface.js";
import {
  CHAT_SURFACE_SENTINEL,
  prepareControllerTools,
  type PrepareControllerToolsContext
} from "./prepare-tools.js";
import {
  CHAT_PROJECT_HISTORY_SENTINEL,
  CHAT_PROJECT_MANIFEST_SENTINEL
} from "./prepare-tools-shared.js";
import { buildFrozenWireToolSpecs, fingerprintWireToolSpecs } from "./wire-tool-specs.js";

type WireMode = "intent-off" | "intent-on";
type WireFingerprint = { count: number; bytes: number; hash: string };

/**
 * The chat builtin surface is FIXED per client profile / workspace kind. These
 * fingerprints commit its exact frozen membership/order/bytes for a chat with
 * the default deferred pool and no user changes; the names come from
 * BUILTIN_TOOLS and the real prepareControllerTools path below. A change here
 * is a deliberate one-time cold-prefill change for every chat.
 */
const EXPECTED: Record<string, Record<WireMode, WireFingerprint>> = {
  default: {
    "intent-off": {
      count: 38,
      bytes: 48758,
      hash: "5b72a1ec9a87f3ce2ca7848486ecf2234a8fdbfcfbfbca617546a849b778711b"
    },
    "intent-on": {
      count: 38,
      bytes: 49571,
      hash: "588219e5daa7390508d7b3aff4f47ea8c48c222b163be22dcd75a5036e5801ef"
    }
  },
  project: {
    "intent-off": {
      count: 43,
      bytes: 51834,
      hash: "5fb9ea17ae26936fdf3a0e452ac4a145c9f533805b26722691c8e8627731b3c9"
    },
    "intent-on": {
      count: 43,
      bytes: 52756,
      hash: "e7c7da97922ee080cd4272f6d9441e208e9e3888b42c08f9a8325cfe5a362ce0"
    }
  },
  "design-website": {
    "intent-off": {
      count: 29,
      bytes: 33585,
      hash: "d662fae4216137d85d6968e7a62a1be6d67963a1f9ee3473d63a779fbc824778"
    },
    "intent-on": {
      count: 29,
      bytes: 34199,
      hash: "f3cec57f1859256b4544fe075618a2a567f7b55881d737758cad8e2462f34694"
    }
  },
  "design-dashboard": {
    "intent-off": {
      count: 29,
      bytes: 33585,
      hash: "d662fae4216137d85d6968e7a62a1be6d67963a1f9ee3473d63a779fbc824778"
    },
    "intent-on": {
      count: 29,
      bytes: 34199,
      hash: "f3cec57f1859256b4544fe075618a2a567f7b55881d737758cad8e2462f34694"
    }
  },
  "design-wireframe": {
    "intent-off": {
      count: 30,
      bytes: 35689,
      hash: "a8350c8bb0e8289aae0c1c4cdcd30654f0db012aa097ed0cf2d8373e09178ed5"
    },
    "intent-on": {
      count: 30,
      bytes: 36325,
      hash: "e90c396b5574581003c2b02a6860cdcb75c8281536d8a0aa004d3ae51c53feb2"
    }
  },
  "design-deck": {
    "intent-off": {
      count: 29,
      bytes: 33585,
      hash: "d662fae4216137d85d6968e7a62a1be6d67963a1f9ee3473d63a779fbc824778"
    },
    "intent-on": {
      count: 29,
      bytes: 34199,
      hash: "f3cec57f1859256b4544fe075618a2a567f7b55881d737758cad8e2462f34694"
    }
  },
  "design-app_mockup": {
    "intent-off": {
      count: 29,
      bytes: 33585,
      hash: "d662fae4216137d85d6968e7a62a1be6d67963a1f9ee3473d63a779fbc824778"
    },
    "intent-on": {
      count: 29,
      bytes: 34199,
      hash: "f3cec57f1859256b4544fe075618a2a567f7b55881d737758cad8e2462f34694"
    }
  },
  "design-design_system": {
    "intent-off": {
      count: 30,
      bytes: 37299,
      hash: "50a1b6ea7d7c8050882670371610353a56ea5d223207fee7670b6482426b8602"
    },
    "intent-on": {
      count: 30,
      bytes: 37935,
      hash: "e97bed24c5cbc07ceac5e5f203a84dbe8e9c6a308fbac944fe4a2ad32ef27f81"
    }
  },
  "design-research": {
    "intent-off": {
      count: 30,
      bytes: 35863,
      hash: "5cc2ae4e8270585475d58008fbb4bc4578d11dd97c40c05baef3903db5ac6a94"
    },
    "intent-on": {
      count: 30,
      bytes: 36499,
      hash: "691d32156e70ee5ba6d4a4f29be612fbe4c596dcc2d9b345746d5f142b502ac1"
    }
  },
  "design-auto": {
    "intent-off": {
      count: 32,
      bytes: 41681,
      hash: "199a471834c98bb9b07913c225f8ded10fff56894c99dbdf8773532b66a6ae10"
    },
    "intent-on": {
      count: 32,
      bytes: 42361,
      hash: "847fdcdc3267ef3aa5a8cd903b8a991ef5aaa214251a42baae41f8d79572d0c0"
    }
  }
};

function providerSpecs(
  tools: ReadonlyArray<{ name: string; description?: string; parameters?: Record<string, unknown> }>
) {
  return tools.map((tool) => ({
    type: "function" as const,
    function: {
      name: tool.name,
      ...(tool.description !== undefined ? { description: tool.description } : {}),
      ...(tool.parameters !== undefined ? { parameters: tool.parameters } : {})
    }
  }));
}

function frozenChat(
  tools: ReadonlyArray<{
    name: string;
    description?: string;
    parameters?: Record<string, unknown>;
  }>,
  intentTracing: boolean
) {
  return buildFrozenWireToolSpecs(providerSpecs(tools), { intentTracing, chatSurface: true });
}

const CHAT_SUMMARY = `${CHAT_SURFACE_SENTINEL}\nroot: /tmp/mokun-chat-surface-test`;
const PROJECT_SUMMARY = `${CHAT_SURFACE_SENTINEL}\n${CHAT_PROJECT_HISTORY_SENTINEL}\n${CHAT_PROJECT_MANIFEST_SENTINEL}\nroot: /tmp/mokun-chat-surface-test`;
const designSummary = (outputType: DesignOutputType): string =>
  `${PROJECT_SUMMARY}\n${designProjectSentinel(outputType)}`;

function baseContext(
  overrides: Partial<PrepareControllerToolsContext> = {}
): PrepareControllerToolsContext {
  return {
    query: "hello",
    workspaceSummary: CHAT_SUMMARY,
    executeBuiltinTool: async () => "",
    taskEnabledMcpServers: new Set<string>(),
    resolveMcpUnavailableServers: () => [],
    ...overrides
  };
}

/** What a fresh chat of this workspace kind defers: the default pool, announced on `search_mcp_tools`. */
function defaultDeferral(workspaceSummary: string): Partial<PrepareControllerToolsContext> {
  const deferred = resolveChatDeferredToolNames({}, resolveChatClientProfile(workspaceSummary));
  return { chatDeferredToolNames: deferred, chatDeferredToolNotice: [...deferred].sort() };
}

const DEMO_MCP_TOOLS = [
  {
    name: "mcp_demo_lookup",
    serverId: "demo",
    description: "Demo lookup",
    parameters: { type: "object", properties: { query: { type: "string" } } },
    execute: async () => ""
  }
];

const scenarios: Array<{ key: string; overrides: Partial<PrepareControllerToolsContext> }> = [
  { key: "default", overrides: {} },
  { key: "project", overrides: { workspaceSummary: PROJECT_SUMMARY } },
  { key: "design-website", overrides: { workspaceSummary: designSummary("website") } },
  { key: "design-dashboard", overrides: { workspaceSummary: designSummary("dashboard") } },
  { key: "design-wireframe", overrides: { workspaceSummary: designSummary("wireframe") } },
  { key: "design-deck", overrides: { workspaceSummary: designSummary("deck") } },
  { key: "design-app_mockup", overrides: { workspaceSummary: designSummary("app_mockup") } },
  {
    key: "design-design_system",
    overrides: { workspaceSummary: designSummary("design_system") }
  },
  { key: "design-research", overrides: { workspaceSummary: designSummary("research") } },
  { key: "design-auto", overrides: { workspaceSummary: designSummary("auto") } }
];

describe("final offered Chat surface (fixed)", () => {
  it("pins frozen wire order/bytes/hash per client profile and workspace kind", async () => {
    const builtinNames = new Set(BUILTIN_TOOLS.map((tool) => tool.function.name));
    for (const scenario of scenarios) {
      const result = await prepareControllerTools(
        baseContext({
          ...scenario.overrides,
          ...defaultDeferral(scenario.overrides.workspaceSummary ?? CHAT_SUMMARY)
        })
      );
      expect(result.exposedToolNames).toEqual(result.routerTools.map((tool) => tool.name));
      expect(
        result.routerTools.every((tool) => builtinNames.has(tool.name)),
        scenario.key
      ).toBe(true);
      for (const [mode, intentTracing] of [
        ["intent-off", false],
        ["intent-on", true]
      ] as const) {
        const actual = fingerprintWireToolSpecs(frozenChat(result.routerTools, intentTracing));
        const expected = EXPECTED[scenario.key]![mode];
        expect.soft(actual.count, `${scenario.key}/${mode} count`).toBe(expected.count);
        expect.soft(actual.bytes, `${scenario.key}/${mode} bytes`).toBe(expected.bytes);
        expect.soft(actual.hash, `${scenario.key}/${mode} hash`).toBe(expected.hash);
      }
    }
  });

  it("offers every catalog group member — no per-query activation", async () => {
    // Dedicated chat project: the one workspace kind that offers the
    // project-chat readers, so every catalog member is on the surface.
    const result = await prepareControllerTools(
      baseContext({ workspaceSummary: PROJECT_SUMMARY, mcpTools: DEMO_MCP_TOOLS })
    );
    const offered = new Set(result.exposedToolNames);
    for (const [group, members] of Object.entries(CHAT_TOOL_GROUP_MEMBERS)) {
      for (const name of members) expect(offered.has(name), `${group}: ${name}`).toBe(true);
    }
    expect(offered.has("enable_tool_group")).toBe(false);
    expect(result.toolDiagnostics.chatToolCatalog?.map((group) => group.id)).toEqual(
      Object.keys(CHAT_TOOL_GROUP_MEMBERS)
    );
  });

  it("hides project documents and instructions in a chat without a project manifest", async () => {
    const shared = new Set(
      (await prepareControllerTools(baseContext())).routerTools.map((tool) => tool.name)
    );
    const manifestOnly = new Set(
      (
        await prepareControllerTools(
          baseContext({
            workspaceSummary: `${CHAT_SURFACE_SENTINEL}\n${CHAT_PROJECT_MANIFEST_SENTINEL}`
          })
        )
      ).routerTools.map((tool) => tool.name)
    );
    const project = new Set(
      (
        await prepareControllerTools(baseContext({ workspaceSummary: PROJECT_SUMMARY }))
      ).routerTools.map((tool) => tool.name)
    );
    const design = new Set(
      (
        await prepareControllerTools(baseContext({ workspaceSummary: designSummary("website") }))
      ).routerTools.map((tool) => tool.name)
    );
    const documentTools = [
      "list_project_documents",
      "save_project_document",
      "update_project_instructions"
    ];
    for (const name of documentTools) {
      expect(shared.has(name), `shared ${name}`).toBe(false);
      expect(manifestOnly.has(name), `manifest ${name}`).toBe(true);
      expect(project.has(name), `project ${name}`).toBe(true);
      expect(design.has(name), `design ${name}`).toBe(false);
    }
    expect(manifestOnly.has("list_project_chats")).toBe(false);
  });

  it("takes the project facts from the context when a session latched them", async () => {
    const wire = async (overrides: Partial<PrepareControllerToolsContext>) =>
      (await prepareControllerTools(baseContext(overrides))).routerTools.map((tool) => tool.name);
    const latched = await wire({
      workspaceSummary: PROJECT_SUMMARY,
      chatProjectFacts: { hasHistory: false, hasManifest: false }
    });
    expect(latched).toEqual(await wire({ workspaceSummary: CHAT_SUMMARY }));
    expect(latched).not.toContain("save_project_document");
    expect(latched).not.toContain("list_project_chats");
  });

  it("is byte-identical for any user wording (the tool block never follows the query)", async () => {
    const reference = JSON.stringify(
      frozenChat((await prepareControllerTools(baseContext())).routerTools, false)
    );
    for (const query of [
      "hi",
      "recherchiere die besten Laptops 2026 und vergleiche sie",
      "make me an excel sheet of my budget",
      "build me an html presentation from sales.csv",
      "scrape all product prices from https://example.com"
    ]) {
      const tools = (await prepareControllerTools(baseContext({ query }))).routerTools;
      expect(JSON.stringify(frozenChat(tools, false)), query).toBe(reference);
    }
  });

  it("narrows a design project to its output type's tools, keeps MCP and the latch explicit", async () => {
    const website = await prepareControllerTools(
      baseContext({ workspaceSummary: designSummary("website") })
    );
    for (const name of website.exposedToolNames) {
      expect(DESIGN_PROJECT_TOOL_NAMES.has(name), name).toBe(true);
    }
    for (const name of ["create_presentation", "shell_exec"]) {
      expect(website.exposedToolNames, name).not.toContain(name);
    }
    const dashboard = await prepareControllerTools(
      baseContext({ workspaceSummary: designSummary("dashboard") })
    );
    expect(dashboard.exposedToolNames).toContain("get_artifact_craft");
    expect(dashboard.exposedToolNames).not.toContain("create_whiteboard_artifact");

    const mcpTools = [
      {
        name: "mcp_demo_lookup",
        serverId: "demo",
        description: "Demo lookup",
        parameters: { type: "object", properties: {} },
        execute: async () => ""
      }
    ];
    const withMcp = await prepareControllerTools(
      baseContext({
        workspaceSummary: designSummary("website"),
        mcpTools,
        taskEnabledMcpServers: new Set(["demo"])
      })
    );
    expect(withMcp.exposedToolNames).toContain("enable_mcp_server");
    expect(withMcp.exposedToolNames).toContain("mcp_demo_lookup");

    // A latched profile wins over the summary: a session never changes its block.
    const latched = await prepareControllerTools(
      baseContext({ workspaceSummary: designSummary("website"), clientToolProfile: "default" })
    );
    expect(latched.exposedToolNames).toContain("create_presentation");
  });

  it("lands chat description overlays on the frozen wire (after compaction)", async () => {
    const result = await prepareControllerTools(baseContext());
    const frozen = frozenChat(result.routerTools, false);
    for (const name of ["workspace_create", "run_analysis", "shell_exec", "shell_start"]) {
      const spec = frozen.find((tool) => tool.function.name === name);
      expect(spec?.function.description, name).toContain("CHAT:");
    }
  });

  it("adds MCP after the fixed builtins and offers enable_mcp_server when MCP exists", async () => {
    const baseline = await prepareControllerTools(baseContext());
    const mcpTools = [
      {
        name: "mcp_demo_lookup",
        serverId: "demo",
        description: "Demo lookup",
        parameters: { type: "object", properties: { query: { type: "string" } } },
        execute: async () => ""
      }
    ];
    const deferred = await prepareControllerTools(baseContext({ mcpTools }));
    expect(deferred.exposedToolNames).toContain("enable_mcp_server");
    expect(deferred.exposedToolNames.some((name) => name.startsWith("mcp_"))).toBe(false);

    const loaded = await prepareControllerTools(
      baseContext({ mcpTools, taskEnabledMcpServers: new Set(["demo"]) })
    );
    const builtins = loaded.exposedToolNames.filter(
      (name) => !name.startsWith("mcp_") && name !== "enable_mcp_server"
    );
    // The MCP-dependent builtin keeps its canonical slot; nothing else moves.
    expect(builtins.filter((name) => name !== "run_mcp_script")).toEqual(baseline.exposedToolNames);
    expect(loaded.exposedToolNames.filter((name) => name.startsWith("mcp_"))).toEqual([
      "mcp_demo_lookup"
    ]);
  });

  it("offers run_mcp_script only with MCP tools and keeps it once a session offered it", async () => {
    const cold = await prepareControllerTools(baseContext());
    expect(cold.exposedToolNames).not.toContain("run_mcp_script");
    expect(cold.exposedToolNames).not.toContain("enable_mcp_server");
    // The routes that need no connected server stay.
    expect(cold.exposedToolNames).toContain("search_mcp_tools");
    expect(cold.exposedToolNames).toContain("call_mcp_tool");

    const warm = await prepareControllerTools(baseContext({ mcpTools: DEMO_MCP_TOOLS }));
    const warmBuiltins = warm.exposedToolNames.filter((name) => !name.startsWith("mcp_"));
    expect(warmBuiltins).toContain("run_mcp_script");
    // Canonical position: a session that starts with MCP sees the same block as
    // the one-off group order, with only the MCP-dependent pair added.
    expect(
      warmBuiltins.filter((name) => name !== "run_mcp_script" && name !== "enable_mcp_server")
    ).toEqual(cold.exposedToolNames);

    // The server flaps away: the tool block must not shrink (each change re-prefills).
    const flapped = await prepareControllerTools(
      baseContext({ mcpTools: [], sessionExposedToolNames: warm.exposedToolNames })
    );
    expect(flapped.exposedToolNames).toEqual(warm.exposedToolNames);

    // First server connecting mid-session appends, never reorders.
    const connected = await prepareControllerTools(
      baseContext({ mcpTools: DEMO_MCP_TOOLS, sessionExposedToolNames: cold.exposedToolNames })
    );
    expect(connected.exposedToolNames.slice(0, cold.exposedToolNames.length)).toEqual(
      cold.exposedToolNames
    );
    expect(connected.exposedToolNames).toContain("run_mcp_script");
  });

  it("keeps update_todo_list as the todo frontdoor and workplan a code-planning tool", async () => {
    const result = await prepareControllerTools(baseContext());
    expect(result.exposedToolNames).toContain("update_todo_list");
    expect(result.exposedToolNames).not.toContain("workplan");
  });
});

describe("sub-agents on the chat surface (opt-in, Phase 9)", () => {
  it("appends the sub-agent pair after the fixed builtin block", async () => {
    const { createSubAgentToolDescriptors } = await import("./spawn-sub-agent-tool.js");
    const { filterToolsForRole } = await import("./sub-agent/tool-utils.js");
    const subAgentTools = createSubAgentToolDescriptors();
    const off = await prepareControllerTools(baseContext());
    const on = await prepareControllerTools(baseContext({ subAgentTools }));
    const onNames = on.routerTools.map((tool) => tool.name);
    // The builtin block is byte-identical; the pair follows it.
    expect(onNames.slice(0, off.routerTools.length)).toEqual(
      off.routerTools.map((tool) => tool.name)
    );
    expect(onNames.slice(off.routerTools.length)).toEqual(subAgentTools.map((tool) => tool.name));
    // explore agents in chat read and compute over documents, never write.
    const explore = filterToolsForRole(on.subAgentTools, "explore").map((tool) => tool.name);
    for (const name of [
      "workspace_read",
      "workspace_search",
      "search_project_knowledge",
      "run_analysis"
    ]) {
      expect(explore, name).toContain(name);
    }
    for (const name of ["create_document", "edit_document", "workspace_create", "spawn_subagent"]) {
      expect(explore, name).not.toContain(name);
    }
  });
});
