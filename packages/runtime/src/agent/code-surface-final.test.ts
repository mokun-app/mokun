import { describe, expect, it } from "vitest";

import { BUILTIN_TOOLS } from "../tools/agent-tools.js";
import { CHAT_SURFACE_ARTIFACT_TOOL_SET } from "./artifact-tool-names.js";
import {
  CODE_DEFAULT_DEFERRED_TOOLS,
  CODE_MODE_LEGACY_FRONTDOOR_EXCLUSIONS,
  CODE_MODE_NON_CODING_EXCLUSIONS,
  resolveCodeDeferredToolNames,
  type CodeSessionFacts
} from "./code-surface-policy.js";
import { CHAT_PROJECT_ONLY_TOOLS, prepareControllerTools } from "./prepare-tools.js";
import { buildFrozenWireToolSpecs, fingerprintWireToolSpecs } from "../tools/wire-tool-specs.js";
import { INTENT_DESCRIPTION } from "./airlock/intent-field.js";

const MCP_DEPENDENT = ["enable_mcp_server", "run_mcp_script"];
const SHELL_FRONTDOOR_FAMILY = ["shell_exec", "shell_start", "shell_task"] as const;

const codeCapabilityPool = BUILTIN_TOOLS.map((tool) => tool.function.name).filter(
  (name) =>
    !CHAT_PROJECT_ONLY_TOOLS.has(name) &&
    !CHAT_SURFACE_ARTIFACT_TOOL_SET.has(name) &&
    !CODE_MODE_LEGACY_FRONTDOOR_EXCLUSIONS.has(name) &&
    !CODE_MODE_NON_CODING_EXCLUSIONS.has(name) &&
    !MCP_DEPENDENT.includes(name)
);
const CODE_DEFERRED: readonly string[] = CODE_DEFAULT_DEFERRED_TOOLS;
const expectedCodePool = codeCapabilityPool.filter((name) => !CODE_DEFERRED.includes(name));

/** What a code session latches at its first prepare (`readCodeSessionFacts`). */
function codeDeferral(facts: CodeSessionFacts) {
  const deferred = resolveCodeDeferredToolNames(facts);
  return { deferredToolNames: deferred, deferredToolNotice: [...deferred].sort() };
}

function baseCtx(facts: CodeSessionFacts = { hasNotebooks: false }) {
  return {
    query: "read the config file",
    workspaceSummary: "root: /tmp/mokun-test\nproject: code",
    executeBuiltinTool: async () => "",
    taskEnabledMcpServers: new Set<string>(),
    resolveMcpUnavailableServers: () => [] as string[],
    ...codeDeferral(facts)
  };
}

function fingerprintPrepare(
  tools: Array<{ name: string; description?: string; parameters?: Record<string, unknown> }>
) {
  return fingerprintWireToolSpecs(
    buildFrozenWireToolSpecs(
      tools.map((tool) => ({
        type: "function" as const,
        function: {
          name: tool.name,
          ...(tool.description ? { description: tool.description } : {}),
          ...(tool.parameters ? { parameters: tool.parameters } : {})
        }
      })),
      { intentTracing: false }
    )
  );
}

describe("final offered code surface", () => {
  it("derives the capability pool from BUILTIN_TOOLS minus the exclusion owners", async () => {
    const result = await prepareControllerTools(baseCtx());
    expect(new Set(result.exposedToolNames)).toEqual(new Set(expectedCodePool));
    expect(result.exposedToolNames).toHaveLength(expectedCodePool.length);
    expect(expectedCodePool).not.toContain("enable_tool_group");
    expect(expectedCodePool).not.toContain("create_presentation");
    // The code-family loader builtin is gone, not merely excluded.
    expect(BUILTIN_TOOLS.map((tool) => tool.function.name)).not.toContain("enable_tool_family");
    expect(result.exposedToolNames).toHaveLength(expectedCodePool.length);
    expect(result.exposedToolNames.length).toBe(36);
    for (const name of CODE_MODE_LEGACY_FRONTDOOR_EXCLUSIONS) {
      expect(result.exposedToolNames).not.toContain(name);
    }
    for (const name of SHELL_FRONTDOOR_FAMILY) {
      expect(result.exposedToolNames).toContain(name);
    }
    for (const name of ["git", "workplan", "workspace_read"]) {
      expect(result.exposedToolNames).toContain(name);
    }
    const subAgentNames = new Set(result.subAgentTools.map((tool) => tool.name));
    for (const name of ["shell_task", "git", "workplan", "workspace_read", ...CODE_DEFERRED]) {
      expect(subAgentNames.has(name)).toBe(true);
    }
    for (const name of CODE_MODE_LEGACY_FRONTDOOR_EXCLUSIONS) {
      expect(subAgentNames.has(name)).toBe(false);
    }
  });

  it("keeps the complete frozen code wire surface within its token budget", async () => {
    const result = await prepareControllerTools(baseCtx());
    const fragile = buildFrozenWireToolSpecs(
      result.routerTools.map((tool) => ({
        type: "function" as const,
        function: {
          name: tool.name,
          ...(tool.description ? { description: tool.description } : {}),
          ...(tool.parameters ? { parameters: tool.parameters } : {})
        }
      })),
      { intentTracing: true }
    );
    const fingerprint = fingerprintWireToolSpecs(fragile);
    expect(fingerprint.count).toBe(expectedCodePool.length);
    expect(fingerprint.count).toBe(36);
    expect(fingerprint.bytes).toBe(50184);
    expect(fingerprint.estimatedTokens).toBe(12546);
    expect(fingerprint.hash).toBe(
      "cb81a64ae5a7b3967956255a626889ea819b3a4ebebeeee14b2b47fc0c3d67b8"
    );
    for (const name of CODE_MODE_LEGACY_FRONTDOOR_EXCLUSIONS) {
      expect(fingerprint.names).not.toContain(name);
    }
    expect(
      fragile.find((tool) => tool.function.name === "workspace_read")?.function.description
    ).toContain("Read a file");
    const webFetchDescription = fragile.find((tool) => tool.function.name === "web_fetch")?.function
      .description;
    expect(webFetchDescription).toContain("fetch|collect|scrape");
    expect(JSON.stringify(fragile)).not.toContain(INTENT_DESCRIPTION);
  });

  it("is identical across trivial, implementation, verification, and analysis queries", async () => {
    // Research/collection phrasing used to reorder the cold block (web_search
    // pinned first only on research turns) — order must not depend on the query.
    const queries = [
      "hi",
      "implement the login form in src/auth.ts",
      "run the tests and verify the project",
      "crunch this CSV with run_analysis",
      "research the latest vite release notes online and compare them",
      "scrape all posts from https://example.com/blog into a dataset"
    ];
    const first = await prepareControllerTools({ ...baseCtx(), query: queries[0]! });
    const firstFp = fingerprintPrepare(first.routerTools);
    for (const query of queries.slice(1)) {
      const next = await prepareControllerTools({ ...baseCtx(), query });
      expect(next.exposedToolNames, query).toEqual(first.exposedToolNames);
      expect(fingerprintPrepare(next.routerTools)).toEqual(firstFp);
    }
  });

  it("keeps the canonical shell frontdoor visible before, during, and after a warm session", async () => {
    const before = await prepareControllerTools(baseCtx());
    for (const name of SHELL_FRONTDOOR_FAMILY) {
      expect(before.exposedToolNames).toContain(name);
    }
    for (const name of ["shell_read", "shell_wait", "shell_stdin", "shell_kill", "shell_list"]) {
      expect(before.exposedToolNames).not.toContain(name);
    }
    const during = await prepareControllerTools({
      ...baseCtx(),
      query: "wait for the background server",
      sessionExposedToolNames: before.exposedToolNames
    });
    const after = await prepareControllerTools({
      ...baseCtx(),
      query: "the shell task finished",
      sessionExposedToolNames: during.exposedToolNames
    });
    expect(during.exposedToolNames).toEqual(before.exposedToolNames);
    expect(after.exposedToolNames).toEqual(before.exposedToolNames);
  });

  it("does not change names or order when the whole-file preference is recorded on prepare", async () => {
    const replace = await prepareControllerTools(baseCtx());
    const whole = await prepareControllerTools({
      ...baseCtx(),
      query: "rewrite the whole file"
    });
    expect(whole.exposedToolNames).toEqual(replace.exposedToolNames);
    expect(whole.exposedToolNames).toContain("workspace_replace");
    expect(whole.exposedToolNames).toContain("workspace_edit_anchored");
  });

  it("keeps chat artifact tools absent and MCP off the builtin pool until explicitly enabled", async () => {
    const cold = await prepareControllerTools(baseCtx());
    for (const name of CHAT_SURFACE_ARTIFACT_TOOL_SET) {
      expect(cold.exposedToolNames).not.toContain(name);
    }
    expect(cold.exposedToolNames.every((name) => !name.startsWith("mcp_"))).toBe(true);

    const mcpTools = [
      {
        name: "mcp_playwright_browser_navigate",
        execute: async () => ""
      }
    ];
    const withMcp = await prepareControllerTools({
      ...baseCtx(),
      mcpTools,
      pinnedMcpToolNames: [],
      taskEnabledMcpServers: new Set(["playwright"])
    });
    expect(withMcp.exposedToolNames).toContain("mcp_playwright_browser_navigate");
    expect(new Set(withMcp.exposedToolNames.filter((name) => !name.startsWith("mcp_")))).toEqual(
      new Set([...cold.exposedToolNames, ...MCP_DEPENDENT])
    );

    const dropped = await prepareControllerTools({
      ...baseCtx(),
      mcpTools: [],
      sessionExposedToolNames: withMcp.exposedToolNames,
      resolveMcpUnavailableServers: () => ["playwright"]
    });
    expect(dropped.exposedToolNames).not.toContain("mcp_playwright_browser_navigate");
    expect(new Set(dropped.exposedToolNames)).toEqual(
      new Set([...cold.exposedToolNames, ...MCP_DEPENDENT])
    );
  });

  it("offers the MCP-dependent builtins only when MCP tools exist", async () => {
    const none = await prepareControllerTools(baseCtx());
    for (const name of MCP_DEPENDENT) expect(none.exposedToolNames).not.toContain(name);
    expect(none.exposedToolNames).toContain("search_mcp_tools");
    const some = await prepareControllerTools({
      ...baseCtx(),
      mcpTools: [{ name: "mcp_playwright_browser_navigate", execute: async () => "" }]
    });
    for (const name of MCP_DEPENDENT) expect(some.exposedToolNames).toContain(name);
    const disconnected = await prepareControllerTools({
      ...baseCtx(),
      mcpTools: [],
      sessionExposedToolNames: some.exposedToolNames
    });
    expect(disconnected.exposedToolNames).toEqual(
      some.exposedToolNames.filter((name) => !name.startsWith("mcp_"))
    );
  });

  it("names the deferred long tail on search_mcp_tools and keeps notebooks on the wire when present", async () => {
    const cold = await prepareControllerTools(baseCtx());
    const search = cold.routerTools.find((tool) => tool.name === "search_mcp_tools");
    for (const name of CODE_DEFERRED) {
      expect(cold.exposedToolNames, name).not.toContain(name);
      expect(search?.description, name).toContain(`\`${name}\``);
    }
    const notebooks = await prepareControllerTools(baseCtx({ hasNotebooks: true }));
    expect(notebooks.exposedToolNames).toContain("notebook_edit");
  });

  it("keeps a deferred tool a warm session already offered", async () => {
    const before = await prepareControllerTools(baseCtx({ hasNotebooks: true }));
    const warm = await prepareControllerTools({
      ...baseCtx(),
      sessionExposedToolNames: before.exposedToolNames
    });
    expect(warm.exposedToolNames).toEqual(before.exposedToolNames);
  });

  it("does not reshuffle a warm second submit", async () => {
    const first = await prepareControllerTools({
      ...baseCtx(),
      query: "implement the login form"
    });
    const second = await prepareControllerTools({
      ...baseCtx(),
      query: "and add tests",
      sessionExposedToolNames: first.exposedToolNames
    });
    expect(second.exposedToolNames).toEqual(first.exposedToolNames);
    expect(fingerprintPrepare(second.routerTools).hash).toBe(
      fingerprintPrepare(first.routerTools).hash
    );
  });

  it("keeps the same builtin schema hash across a 10-turn no-MCP loop", async () => {
    let names: string[] | undefined;
    let hash: string | undefined;
    for (let turn = 0; turn < 10; turn++) {
      const result = await prepareControllerTools({
        ...baseCtx(),
        query: `continue implementation turn ${turn}`,
        sessionExposedToolNames: names
      });
      const fp = fingerprintPrepare(result.routerTools);
      if (turn === 0) {
        names = result.exposedToolNames;
        hash = fp.hash;
        continue;
      }
      expect(result.exposedToolNames).toEqual(names);
      expect(fp.hash).toBe(hash);
    }
  });
});
