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
      count: 60,
      bytes: 81251,
      hash: "87ecaeddcb3b29adc7cf732a835dcf8b88fdb0436c6dbdd81af6f0df12209f23"
    },
    "intent-on": {
      count: 60,
      bytes: 82546,
      hash: "443b1d77e8bd423e8f38cb7b2ce2caba2452eb510a965992c1ff0670ed40b9b0"
    }
  },
  project: {
    "intent-off": {
      count: 62,
      bytes: 82408,
      hash: "a62bd8c4c41391bb114276afbca8008b69cb97a914343ebf126934fce87f73c9"
    },
    "intent-on": {
      count: 62,
      bytes: 83747,
      hash: "cd57b49d0c9b3c5a0cb947b7437ee6f9910a3865876154cb71ed47bc937646ba"
    }
  },
  "design-website": {
    "intent-off": {
      count: 30,
      bytes: 35669,
      hash: "0f7a9fa9e1b66cfbedf41e4390cf48b3821ed4ff43c2864912fb948513245d4d"
    },
    "intent-on": {
      count: 30,
      bytes: 36305,
      hash: "14e49983de24c43458045cd0fd6cf3ad13504d7703e96877d93dd3d4410874cf"
    }
  },
  "design-dashboard": {
    "intent-off": {
      count: 30,
      bytes: 35669,
      hash: "0f7a9fa9e1b66cfbedf41e4390cf48b3821ed4ff43c2864912fb948513245d4d"
    },
    "intent-on": {
      count: 30,
      bytes: 36305,
      hash: "14e49983de24c43458045cd0fd6cf3ad13504d7703e96877d93dd3d4410874cf"
    }
  },
  "design-wireframe": {
    "intent-off": {
      count: 31,
      bytes: 37773,
      hash: "5c2da48d070bf8be74702ce216b12186262153cd6cc43442a074154744e69b74"
    },
    "intent-on": {
      count: 31,
      bytes: 38431,
      hash: "877398844720bb0423164127108c94d679cd9758e799f069b4b60e562ad40403"
    }
  },
  "design-deck": {
    "intent-off": {
      count: 30,
      bytes: 35669,
      hash: "0f7a9fa9e1b66cfbedf41e4390cf48b3821ed4ff43c2864912fb948513245d4d"
    },
    "intent-on": {
      count: 30,
      bytes: 36305,
      hash: "14e49983de24c43458045cd0fd6cf3ad13504d7703e96877d93dd3d4410874cf"
    }
  },
  "design-app_mockup": {
    "intent-off": {
      count: 30,
      bytes: 35669,
      hash: "0f7a9fa9e1b66cfbedf41e4390cf48b3821ed4ff43c2864912fb948513245d4d"
    },
    "intent-on": {
      count: 30,
      bytes: 36305,
      hash: "14e49983de24c43458045cd0fd6cf3ad13504d7703e96877d93dd3d4410874cf"
    }
  },
  "design-design_system": {
    "intent-off": {
      count: 31,
      bytes: 40059,
      hash: "f4b309b0cbfe6c03975e562428d1c4b2f8c5707f44ea93c9e8f4adc7e0858478"
    },
    "intent-on": {
      count: 31,
      bytes: 40717,
      hash: "2549480934ca83da927ca1fdb06e40de83bd10ad051183fef7eae1e706a6ccbc"
    }
  },
  "design-research": {
    "intent-off": {
      count: 31,
      bytes: 37947,
      hash: "6eae40f9b12ea0f70391acc775528506db1f067d21381da0ffa3ccd4094c69bf"
    },
    "intent-on": {
      count: 31,
      bytes: 38605,
      hash: "84e66dc4d7997537a466bb44e9812e9fd29cdb8169d86e19a38206a98de48ee3"
    }
  },
  "design-auto": {
    "intent-off": {
      count: 33,
      bytes: 44441,
      hash: "f456d28bcfa3f10d61e712f784f7497a820893a7fa40863f04e12693c1ff4121"
    },
    "intent-on": {
      count: 33,
      bytes: 45143,
      hash: "191487c841953a9b178fdd0f70851834199dab37e99a9bbf1adfd0e506663439"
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
