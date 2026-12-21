import { describe, expect, it } from "vitest";

import { designProjectSentinel } from "../chat/chat-workspace-summary.js";
import type { DesignOutputType } from "../design/design-project.js";
import { BUILTIN_TOOLS } from "../tools/agent-tools.js";
import { CHAT_TOOL_GROUP_MEMBERS } from "../tools/chat-tool-groups.js";
import { DESIGN_PROJECT_TOOL_NAMES } from "../tools/chat-tool-surface.js";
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
 * fingerprints commit its exact frozen membership/order/bytes; the names come
 * from BUILTIN_TOOLS and the real prepareControllerTools path below. A change
 * here is a deliberate one-time cold-prefill change for every chat.
 */
const EXPECTED: Record<string, Record<WireMode, WireFingerprint>> = {
  default: {
    "intent-off": {
      count: 53,
      bytes: 73151,
      hash: "b8d1c230b803cd1cc4471d4f29c9f571a34135ded5f9cf5825e746a8fea84c4e"
    },
    "intent-on": {
      count: 53,
      bytes: 74293,
      hash: "d2557109d6f83b1b91ffa1c410153f94dd9c6ac12bfc66575f082aba0ff1e6ba"
    }
  },
  project: {
    "intent-off": {
      count: 58,
      bytes: 76227,
      hash: "eb9f1967afad8ce7380a67775e05cb966946980522fb98c7ae0b85edf2cee8c0"
    },
    "intent-on": {
      count: 58,
      bytes: 77478,
      hash: "576e6527b9b12f54f84086f69fb5f75b35bbf445a3438823bfd989298a1b93e9"
    }
  },
  "design-website": {
    "intent-off": {
      count: 29,
      bytes: 33547,
      hash: "b3ca0b7c9cf6bb889d6f4195fad5b28ce6b0f41b0b90f4cf16468f22adfe7083"
    },
    "intent-on": {
      count: 29,
      bytes: 34161,
      hash: "c10de45f33d848fb412e7b2c1613f9d298af187417f02a7c5a6d87f5dab1d8e8"
    }
  },
  "design-dashboard": {
    "intent-off": {
      count: 29,
      bytes: 33547,
      hash: "b3ca0b7c9cf6bb889d6f4195fad5b28ce6b0f41b0b90f4cf16468f22adfe7083"
    },
    "intent-on": {
      count: 29,
      bytes: 34161,
      hash: "c10de45f33d848fb412e7b2c1613f9d298af187417f02a7c5a6d87f5dab1d8e8"
    }
  },
  "design-wireframe": {
    "intent-off": {
      count: 30,
      bytes: 35651,
      hash: "494d11f8d679656a14ec6972de4c63cfb9cccb85c04bbe5ebec99d455855f42d"
    },
    "intent-on": {
      count: 30,
      bytes: 36287,
      hash: "08e6a4ffc2983c8abdd83d2c33ef513b706ea5c639031bae0f2055b170ff226a"
    }
  },
  "design-deck": {
    "intent-off": {
      count: 29,
      bytes: 33547,
      hash: "b3ca0b7c9cf6bb889d6f4195fad5b28ce6b0f41b0b90f4cf16468f22adfe7083"
    },
    "intent-on": {
      count: 29,
      bytes: 34161,
      hash: "c10de45f33d848fb412e7b2c1613f9d298af187417f02a7c5a6d87f5dab1d8e8"
    }
  },
  "design-app_mockup": {
    "intent-off": {
      count: 29,
      bytes: 33547,
      hash: "b3ca0b7c9cf6bb889d6f4195fad5b28ce6b0f41b0b90f4cf16468f22adfe7083"
    },
    "intent-on": {
      count: 29,
      bytes: 34161,
      hash: "c10de45f33d848fb412e7b2c1613f9d298af187417f02a7c5a6d87f5dab1d8e8"
    }
  },
  "design-design_system": {
    "intent-off": {
      count: 30,
      bytes: 37261,
      hash: "0ba216673094e0cfdaa30395f7092aab13291b17f8243d8b20ae5c89d37b1485"
    },
    "intent-on": {
      count: 30,
      bytes: 37897,
      hash: "8468c2d003fac52553a281f1368841656f8edf8e4059144a2b5728344f024662"
    }
  },
  "design-research": {
    "intent-off": {
      count: 30,
      bytes: 35825,
      hash: "2e74d447f4c78011631d55d630ebadfb31cfab446933deaa7541d05e50d784d9"
    },
    "intent-on": {
      count: 30,
      bytes: 36461,
      hash: "a5f85fcb711314e7e1146d8099b29a141909df5f45b8c272fbed8b064d2d6e87"
    }
  },
  "design-auto": {
    "intent-off": {
      count: 32,
      bytes: 41643,
      hash: "090498999af470768b878353ac6ed00f7a8a702a7a0a31940f834ea3ee02fbc7"
    },
    "intent-on": {
      count: 32,
      bytes: 42323,
      hash: "d192af634be693d56429a6e5be28227d1926a088e4ffa675dc8d6242f9295513"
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
      const result = await prepareControllerTools(baseContext(scenario.overrides));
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
