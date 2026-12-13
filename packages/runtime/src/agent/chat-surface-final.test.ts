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
import { CHAT_PROJECT_HISTORY_SENTINEL } from "./prepare-tools-shared.js";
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
      count: 59,
      bytes: 80303,
      hash: "c793a81c79ff02cc0417f519da61ae8efde22d2d629f766f9d680b2567a79bac"
    },
    "intent-on": {
      count: 59,
      bytes: 81577,
      hash: "ecfd2627bf0bf121c7b0c8a13bcc9d20782ab118136419c019e1670c18077f60"
    }
  },
  project: {
    "intent-off": {
      count: 61,
      bytes: 81460,
      hash: "e8a331c164dc3ed0ee53519992f5b04ef8123c97f7dcc04aa54c813d2b63068d"
    },
    "intent-on": {
      count: 61,
      bytes: 82778,
      hash: "491c462f8c1b890a10723b7335c8c20d1ebd1be4a5a77ccc1656abf2d585278d"
    }
  },

  "design-website": {
    "intent-off": {
      count: 29,
      bytes: 35210,
      hash: "814abce8b07063a915118c9d0c38aa61d1d405dac62e2d6c7fbab3dd00b179b1"
    },
    "intent-on": {
      count: 29,
      bytes: 35825,
      hash: "85a46927174c2f7f6ba9a16bc7804a13959365bd96c496674c7c1010674e4cb4"
    }
  },
  "design-dashboard": {
    "intent-off": {
      count: 29,
      bytes: 35210,
      hash: "814abce8b07063a915118c9d0c38aa61d1d405dac62e2d6c7fbab3dd00b179b1"
    },
    "intent-on": {
      count: 29,
      bytes: 35825,
      hash: "85a46927174c2f7f6ba9a16bc7804a13959365bd96c496674c7c1010674e4cb4"
    }
  },
  "design-wireframe": {
    "intent-off": {
      count: 30,
      bytes: 37314,
      hash: "35fb135f5b6c90a79296ea6f61c3650c15d69338d5c2be221d300d2096c93fc4"
    },
    "intent-on": {
      count: 30,
      bytes: 37951,
      hash: "48726b14b46df9fd13aec11b8ed1d7e17be5783695a3b95c46caf5503e7b370b"
    }
  },
  "design-deck": {
    "intent-off": {
      count: 29,
      bytes: 35210,
      hash: "814abce8b07063a915118c9d0c38aa61d1d405dac62e2d6c7fbab3dd00b179b1"
    },
    "intent-on": {
      count: 29,
      bytes: 35825,
      hash: "85a46927174c2f7f6ba9a16bc7804a13959365bd96c496674c7c1010674e4cb4"
    }
  },
  "design-app_mockup": {
    "intent-off": {
      count: 29,
      bytes: 35210,
      hash: "814abce8b07063a915118c9d0c38aa61d1d405dac62e2d6c7fbab3dd00b179b1"
    },
    "intent-on": {
      count: 29,
      bytes: 35825,
      hash: "85a46927174c2f7f6ba9a16bc7804a13959365bd96c496674c7c1010674e4cb4"
    }
  },
  "design-design_system": {
    "intent-off": {
      count: 30,
      bytes: 39594,
      hash: "1858bf024905d9fa58c4b96e82b6b804217a7a4a26ea135940b2e937b422b12e"
    },
    "intent-on": {
      count: 30,
      bytes: 40231,
      hash: "0e318eecdfd667c9eb1b22d365e4f0afa6cc6959c2b83cb61a6aa285e9582e88"
    }
  },
  "design-research": {
    "intent-off": {
      count: 30,
      bytes: 37488,
      hash: "c4de32827113fd49dfc1188939d614187084591c81e6c200889af0ff2ab4301a"
    },
    "intent-on": {
      count: 30,
      bytes: 38125,
      hash: "eb5492b05d0ecba4bf3ef93c848291d96c269c381552c10f4a10569ccaa58185"
    }
  },
  "design-auto": {
    "intent-off": {
      count: 32,
      bytes: 43976,
      hash: "597fa0efeefc5ad807ffb084e0e85fe61dc3aadec1a3c0e1ee9e1e0ae14a899c"
    },
    "intent-on": {
      count: 32,
      bytes: 44657,
      hash: "a1269f933245f377485841c96a6f57e204ed725af7c041878d25ae404a1345c3"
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
const PROJECT_SUMMARY = `${CHAT_SURFACE_SENTINEL}\n${CHAT_PROJECT_HISTORY_SENTINEL}\nroot: /tmp/mokun-chat-surface-test`;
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
    const result = await prepareControllerTools(baseContext({ workspaceSummary: PROJECT_SUMMARY }));
    const offered = new Set(result.exposedToolNames);
    for (const [group, members] of Object.entries(CHAT_TOOL_GROUP_MEMBERS)) {
      for (const name of members) expect(offered.has(name), `${group}: ${name}`).toBe(true);
    }
    expect(offered.has("enable_tool_group")).toBe(false);
    expect(result.toolDiagnostics.chatToolCatalog?.map((group) => group.id)).toEqual(
      Object.keys(CHAT_TOOL_GROUP_MEMBERS)
    );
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
    expect(builtins).toEqual(baseline.exposedToolNames);
    expect(loaded.exposedToolNames.filter((name) => name.startsWith("mcp_"))).toEqual([
      "mcp_demo_lookup"
    ]);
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
