import { describe, expect, it } from "vitest";

import { prepareControllerTools } from "./prepare-tools.js";

/**
 * The tool block sits at the FRONT of the prompt prefix, so any change to it
 * re-prefills the entire conversation — it is byte-stable or it is worthless,
 * there is no partial credit. These tests pin the properties that keep it so.
 */
const baseCtx = () => ({
  mode: "code",
  query: "read the config file",
  workspaceSummary: "",
  executeBuiltinTool: async () => "",
  taskEnabledMcpServers: new Set<string>(),
  resolveMcpUnavailableServers: () => []
});

/** A small surface a session already offered: warm follow-ups keep exactly these. */
const NARROW_WARM_SURFACE = ["shell_exec", "workspace_ls", "workspace_read"];

/** A query whose reranked selection differs strongly from the base query. */
const OTHER_INTENT = "commit everything and push to git";

describe("prepareControllerTools — monotonic router surface", () => {
  it("always offers the verify front door on the code surface, whatever the query", async () => {
    for (const query of ["read the config file", OTHER_INTENT]) {
      const cold = await prepareControllerTools({ ...baseCtx(), query });
      expect(cold.exposedToolNames).toContain("workspace_verify_project");
    }
    const warm = await prepareControllerTools({
      ...baseCtx(),
      query: OTHER_INTENT,
      sessionExposedToolNames: NARROW_WARM_SURFACE
    });
    expect(warm.exposedToolNames).toContain("workspace_verify_project");
  });

  it("does not re-expose removed chat legacy frontdoors during recovery", async () => {
    const first = await prepareControllerTools({
      ...baseCtx(),
      workspaceSummary: "[MOKUN_CHAT_MODE]"
    });
    const refreshed = await prepareControllerTools({
      ...baseCtx(),
      workspaceSummary: "[MOKUN_CHAT_MODE]",
      query: "use web_scrape to collect the prices",
      sessionExposedToolNames: first.exposedToolNames,
      rerankReason: "narrated_missing"
    });

    expect(refreshed.exposedToolNames).toContain("web_fetch");
    expect(refreshed.exposedToolNames).not.toContain("web_collect");
    expect(refreshed.exposedToolNames).not.toContain("web_scrape");
  });

  it("cold-starts the full capability pool (no topN truncate)", async () => {
    // Without a session list, cold prepares offer the code-surface capability
    // pool (demand-only schemas stay filtered). Prefix stability comes from
    // monotonic keep + demand-gated growth — not from truncating then
    // reshuffling a topN slice per query. Pin-first order may still differ
    // by intent; membership of the pool does not.
    const a = await prepareControllerTools(baseCtx());
    const b = await prepareControllerTools({ ...baseCtx(), query: OTHER_INTENT });
    expect(a.exposedToolNames.length).toBeGreaterThan(20);
    expect(new Set(b.exposedToolNames)).toEqual(new Set(a.exposedToolNames));
  });

  it("keeps previously exposed tools at their original offsets", async () => {
    const first = await prepareControllerTools(baseCtx());
    const second = await prepareControllerTools({
      ...baseCtx(),
      query: OTHER_INTENT,
      sessionExposedToolNames: first.exposedToolNames
    });

    expect(second.exposedToolNames.slice(0, first.exposedToolNames.length)).toEqual(
      first.exposedToolNames
    );
  });

  it("is byte-stable when the same session repeats a query", async () => {
    const first = await prepareControllerTools(baseCtx());
    const second = await prepareControllerTools({
      ...baseCtx(),
      sessionExposedToolNames: first.exposedToolNames
    });
    expect(second.exposedToolNames).toEqual(first.exposedToolNames);
  });

  it("does not pin-reorder a warm speculative follow-up when always-on membership shifts", async () => {
    // Cold surface freezes in whatever order the first intent produced. A follow-up
    // whose always-on set differs must APPEND new pins, never reshuffle the cached
    // prefix — wire tool order is KV-prefix-sensitive.
    const first = await prepareControllerTools(baseCtx());
    const second = await prepareControllerTools({
      ...baseCtx(),
      query: OTHER_INTENT,
      sessionExposedToolNames: first.exposedToolNames
    });
    expect(second.exposedToolNames.slice(0, first.exposedToolNames.length)).toEqual(
      first.exposedToolNames
    );
    // Speculative warm follow-up must not grow either (existing invariant).
    expect(second.exposedToolNames).toEqual(first.exposedToolNames);
  });

  it("keeps a warm code surface byte-stable for a later web-collection intent", async () => {
    const first = await prepareControllerTools(baseCtx());
    const second = await prepareControllerTools({
      ...baseCtx(),
      query: "scrape all product prices from example.com",
      sessionExposedToolNames: first.exposedToolNames,
      rerankReason: "initial"
    });
    expect(second.exposedToolNames).toEqual(first.exposedToolNames);
  });

  it("stops growing speculatively once there is a warm prefix to lose", async () => {
    let exposed: string[] = [];
    const seen: number[] = [];
    for (const query of [
      "read the config file",
      OTHER_INTENT,
      "search for the auth middleware",
      "list every typescript file under src"
    ]) {
      const result = await prepareControllerTools({
        ...baseCtx(),
        query,
        sessionExposedToolNames: exposed
      });
      // The already-cached bytes must survive every single step.
      expect(result.exposedToolNames.slice(0, exposed.length)).toEqual(exposed);
      exposed = result.exposedToolNames;
      seen.push(exposed.length);
    }
    // "Add at the END" does not make an addition cheap: the block is at the
    // front, so a follow-up that ranks in one new schema re-prefills the whole
    // conversation. The first submit fills the surface (nothing cached yet to
    // lose); every follow-up after it is byte-identical.
    expect(seen.slice(1)).toEqual(seen.slice(1).map(() => seen[0]));
  });

  it("still admits a demand-driven refresh, which accepts its one re-prefill", async () => {
    // Start from a narrow warm surface so the full pool is not already on
    // the wire — otherwise demand has nothing left to add. Demand knowingly
    // pays one re-prefill and may pin-reorder; previously offered names must
    // still be present.
    const coldPoolSize = (await prepareControllerTools(baseCtx())).exposedToolNames.length;
    const first = await prepareControllerTools({
      ...baseCtx(),
      sessionExposedToolNames: NARROW_WARM_SURFACE
    });
    expect(first.exposedToolNames.length).toBeLessThan(coldPoolSize);
    const refreshed = await prepareControllerTools({
      ...baseCtx(),
      query: "commit everything and push to git",
      sessionExposedToolNames: first.exposedToolNames,
      rerankReason: "narrated_missing"
    });
    expect(refreshed.exposedToolNames.slice(0, first.exposedToolNames.length)).toEqual(
      first.exposedToolNames
    );
    expect(refreshed.exposedToolNames.length).toBeGreaterThan(first.exposedToolNames.length);
  });

  it.each(["enable_mcp_server:playwright", "tool_failure", "loop_stall", "mcp_circuit_open:jira"])(
    "treats %s as demand-driven too, not as speculative growth",
    async (rerankReason) => {
      // Matching only the `narrated_missing` prefix silently disabled every other
      // refresh route from a session's second submit on: `enable_mcp_server`
      // returned `success: true` while its tools never reached the surface, and
      // `tool_failure` — the model called a tool that is not in the registry —
      // could no longer load it back and only burned one of four rerank
      // recoveries. Only the per-submit `initial` prepare is speculative.
      const first = await prepareControllerTools({
        ...baseCtx(),
        sessionExposedToolNames: NARROW_WARM_SURFACE
      });
      const refreshed = await prepareControllerTools({
        ...baseCtx(),
        query: "commit everything and push to git",
        sessionExposedToolNames: first.exposedToolNames,
        rerankReason
      });
      for (const name of first.exposedToolNames) {
        expect(refreshed.exposedToolNames).toContain(name);
      }
      expect(refreshed.exposedToolNames.length).toBeGreaterThan(first.exposedToolNames.length);
    }
  );

  it("keeps turn pins callable on a warm speculative follow-up", async () => {
    // Warm speculative prepares do not rank-in new tools, but correctness pins
    // for this turn must still be on the wire.
    let exposed: string[] = [];
    for (const query of ["read the config file", OTHER_INTENT, "run the tests"]) {
      const result = await prepareControllerTools({
        ...baseCtx(),
        query,
        sessionExposedToolNames: exposed
      });
      exposed = result.exposedToolNames;
    }
    const web = await prepareControllerTools({
      ...baseCtx(),
      query: "search the web for the latest docs and collect them",
      sessionExposedToolNames: exposed
    });
    for (const name of web.toolDiagnostics.alwaysOnToolNames) {
      expect(web.exposedToolNames).toContain(name);
    }
  });

  it("does not resurrect a tool that is no longer available", async () => {
    const first = await prepareControllerTools(baseCtx());
    const ghost = "mcp_ghostserver_do_thing";
    const second = await prepareControllerTools({
      ...baseCtx(),
      sessionExposedToolNames: [ghost, ...first.exposedToolNames]
    });
    // A disconnected MCP server's tool cannot be executed — re-exposing it would
    // hand the model a schema it cannot call.
    expect(second.exposedToolNames).not.toContain(ghost);
  });

  it("does not expose or catalog settings-disabled MCP tools that still linger", async () => {
    const mcpTools = [
      { name: "mcp_playwright_browser_navigate", execute: async () => "" },
      { name: "mcp_github_search", execute: async () => "" }
    ];
    const result = await prepareControllerTools({
      ...baseCtx(),
      mcpTools,
      pinnedMcpToolNames: mcpTools.map((tool) => tool.name),
      mcpDisabledServerNames: ["github"],
      taskEnabledMcpServers: new Set(["playwright", "github"])
    });
    expect(result.exposedToolNames).not.toContain("mcp_github_search");
    expect(result.subAgentTools.map((tool) => tool.name)).not.toContain("mcp_github_search");
    expect(result.toolDiagnostics.mcpServerCatalog.map((entry) => entry.serverId)).toEqual([
      "playwright"
    ]);
  });

  it("keeps the MCP-only builtins off a cold surface whose only server is disabled for the project", async () => {
    const mcpTools = [{ name: "mcp_github_search", execute: async () => "" }];
    const idle = ["enable_mcp_server", "run_mcp_script"];
    const disabled = await prepareControllerTools({
      ...baseCtx(),
      mcpTools,
      mcpDisabledServerNames: ["github"]
    });
    const enabled = await prepareControllerTools({ ...baseCtx(), mcpTools });
    for (const name of idle) {
      expect(disabled.exposedToolNames).not.toContain(name);
      expect(enabled.exposedToolNames).toContain(name);
    }
  });

  it("keeps previously offered write tools when verify pins flood the surface", async () => {
    // Offered-surface fidelity: after the first write, verify pins reorder to the
    // front of the monotonic candidates. Previously offered write tools must
    // stay in the registry — dropping them spun the hallucinated-tool gate.
    let exposed: string[] = [];
    for (const query of [
      "read the config file",
      OTHER_INTENT,
      "search for the auth middleware",
      "list every typescript file under src"
    ]) {
      const result = await prepareControllerTools({
        ...baseCtx(),
        query,
        sessionExposedToolNames: exposed,
        ...(exposed.length > 0 ? { rerankReason: "narrated_missing" } : {})
      });
      exposed = result.exposedToolNames;
    }
    const withWrite = await prepareControllerTools({
      ...baseCtx(),
      query: "fix the bug with workspace_replace in src/app.ts",
      sessionExposedToolNames: exposed,
      rerankReason: "tool_failure"
    });
    expect(withWrite.exposedToolNames).toContain("workspace_replace");

    const afterVerify = await prepareControllerTools({
      ...baseCtx(),
      query: "files were written; the done gates need workspace_verify_project evidence",
      sessionExposedToolNames: withWrite.exposedToolNames,
      rerankReason: "narrated_missing"
    });
    expect(afterVerify.exposedToolNames).toContain("workspace_replace");
    for (const name of withWrite.exposedToolNames) {
      expect(afterVerify.exposedToolNames).toContain(name);
    }
  });

  it("keeps an already-offered artifact renderer when the produce family switches", async () => {
    const chatBase = {
      workspaceSummary: "[MOKUN_CHAT_MODE]",
      executeBuiltinTool: async () => "",
      taskEnabledMcpServers: new Set<string>(),
      resolveMcpUnavailableServers: () => [] as string[]
    };
    const first = await prepareControllerTools({
      ...chatBase,
      query: "build a dashboard of expenses"
    });
    expect(first.exposedToolNames).toContain("get_artifact_craft");

    const second = await prepareControllerTools({
      ...chatBase,
      query: "now make a travel planner",
      sessionExposedToolNames: first.exposedToolNames
    });
    // Fixed chat surface: a family switch never reshapes the tool block.
    expect(second.exposedToolNames).toEqual(first.exposedToolNames);
  });

  it("keeps the warm surface monotonic when greenfield thrash adds bootstrap demand mid-session", async () => {
    const first = await prepareControllerTools({
      ...baseCtx(),
      query: "build a new astro app from scratch"
    });
    const bumped = await prepareControllerTools({
      ...baseCtx(),
      query: "keep scaffolding the astro app",
      sessionExposedToolNames: first.exposedToolNames,
      rerankReason: "narrated_missing_tool"
    });
    for (const name of first.exposedToolNames) {
      expect(bumped.exposedToolNames).toContain(name);
    }
    expect(bumped.exposedToolNames.slice(0, first.exposedToolNames.length)).toEqual(
      first.exposedToolNames
    );
    expect(bumped.exposedToolNames.length).toBeGreaterThanOrEqual(first.exposedToolNames.length);
  });
});
