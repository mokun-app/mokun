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
      bytes: 80410,
      hash: "32685fa5e91d4932894cd3719e4611131e224b0a5c7ffb8d541eefa7ad54a605"
    },
    "intent-on": {
      count: 59,
      bytes: 81684,
      hash: "838aedbbddc8f14b7375ccc6271754fae86ab8c2c3a1576ae6380c3d65f07867"
    }
  },
  project: {
    "intent-off": {
      count: 61,
      bytes: 81567,
      hash: "d5463e00283c25257638cfd2944d55a067745583b9d0ec259a75bc896f7a0554"
    },
    "intent-on": {
      count: 61,
      bytes: 82885,
      hash: "44db556689ca7b29effc1a8bd3530e90579f0e59e011fd2f79086aeeb8024518"
    }
  },

  "design-website": {
    "intent-off": {
      count: 29,
      bytes: 35317,
      hash: "e75ef145847701cf5dff3e4f040ef4b5b28521861c98ab04e80934ec4f2095db"
    },
    "intent-on": {
      count: 29,
      bytes: 35932,
      hash: "c022880710a28c967083c63a075e24caae7ee1372cc563f61f62d8680051d5a9"
    }
  },
  "design-dashboard": {
    "intent-off": {
      count: 29,
      bytes: 35317,
      hash: "e75ef145847701cf5dff3e4f040ef4b5b28521861c98ab04e80934ec4f2095db"
    },
    "intent-on": {
      count: 29,
      bytes: 35932,
      hash: "c022880710a28c967083c63a075e24caae7ee1372cc563f61f62d8680051d5a9"
    }
  },
  "design-wireframe": {
    "intent-off": {
      count: 30,
      bytes: 37421,
      hash: "b4f38265f1fb41cf3fa19ae7d6c8425f8168531445c49ba2c7fec8f0c464eef3"
    },
    "intent-on": {
      count: 30,
      bytes: 38058,
      hash: "2658cd1f0ad3412bc63eed6e0b1d800b41a37b71fa0dd9309f76c1dda96b7761"
    }
  },
  "design-deck": {
    "intent-off": {
      count: 29,
      bytes: 35317,
      hash: "e75ef145847701cf5dff3e4f040ef4b5b28521861c98ab04e80934ec4f2095db"
    },
    "intent-on": {
      count: 29,
      bytes: 35932,
      hash: "c022880710a28c967083c63a075e24caae7ee1372cc563f61f62d8680051d5a9"
    }
  },
  "design-app_mockup": {
    "intent-off": {
      count: 29,
      bytes: 35317,
      hash: "e75ef145847701cf5dff3e4f040ef4b5b28521861c98ab04e80934ec4f2095db"
    },
    "intent-on": {
      count: 29,
      bytes: 35932,
      hash: "c022880710a28c967083c63a075e24caae7ee1372cc563f61f62d8680051d5a9"
    }
  },
  "design-design_system": {
    "intent-off": {
      count: 30,
      bytes: 39701,
      hash: "018fbce80fa5ad4c114a89d478d0dfcefd146eeac8fae5e6bf3d68e8f1686a34"
    },
    "intent-on": {
      count: 30,
      bytes: 40338,
      hash: "b1214565f3a9d0fd607f92616ba91502a7f3cdf985dfb0eee0039f9131ce8496"
    }
  },
  "design-research": {
    "intent-off": {
      count: 30,
      bytes: 37595,
      hash: "d283cd17f03e0bf5a0d2ab16b6a88f1cdceced1b371ef3576fd32dc7cfb85a4a"
    },
    "intent-on": {
      count: 30,
      bytes: 38232,
      hash: "db2a924a10b7d99ebdcc723fa08480024ec1ce74021e73de55854a4ed7f5669b"
    }
  },
  "design-auto": {
    "intent-off": {
      count: 32,
      bytes: 44083,
      hash: "ff2905bf3c1543a6bdc81ee40429c514af3c4eb481509ec0bec2ec2e96517827"
    },
    "intent-on": {
      count: 32,
      bytes: 44764,
      hash: "0033f5beee21762204b55ae69e11917f7b5ecf3bf88981182bceef5f27be7fb4"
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
