import { describe, expect, it } from "vitest";

import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import type { McpCapabilityTool } from "../../tools/mcp-capability-search.js";
import { MCP_NATIVE_ROUTE_MAX_TOOLS } from "../../tools/mcp-tool-policy.js";
import { runWithNestedToolCalls } from "../../utils/tool-call-context.js";
import type { McpCapabilityStateHost } from "../composer/mcp-capability-tools.js";
import { runMcpScriptForTask } from "./mcp-script-tool.js";
import { bindNestedToolCalls } from "../nested-tool-calls.js";
import { UntrustedContentLedger } from "../provenance/untrusted-content-ledger.js";
import type { ToolMiddleware } from "../tool-middleware.js";

const BED_SCHEMA = {
  type: "object",
  properties: { bed: { type: "string" } },
  required: ["bed"]
};

/** A large garden server (call route) and a one-tool weather server (native route). */
function gardenTools(executed: string[]): McpCapabilityTool[] {
  const garden: McpCapabilityTool[] = [
    {
      name: "mcp_garden_list_beds",
      serverId: "garden",
      readOnly: true,
      parameters: { type: "object", properties: {} },
      execute: async () => {
        executed.push("mcp_garden_list_beds");
        return JSON.stringify([
          { bed: "north", crop: "kale" },
          { bed: "south", crop: "beans" },
          { bed: "east", crop: "kale" }
        ]);
      }
    },
    {
      name: "mcp_garden_water_bed",
      serverId: "garden",
      parameters: BED_SCHEMA,
      execute: async (args) => {
        executed.push(`mcp_garden_water_bed ${args}`);
        return `watered ${(JSON.parse(args) as { bed: string }).bed}`;
      }
    }
  ];
  for (let i = garden.length; i <= MCP_NATIVE_ROUTE_MAX_TOOLS; i++) {
    garden.push({
      name: `mcp_garden_op_${i}`,
      serverId: "garden",
      parameters: { type: "object", properties: {} },
      execute: async () => "ok"
    });
  }
  return [
    ...garden,
    {
      name: "mcp_weather_forecast",
      serverId: "weather",
      readOnly: true,
      parameters: { type: "object", properties: {} },
      execute: async () => {
        executed.push("mcp_weather_forecast");
        return JSON.stringify({ rainTomorrow: false });
      }
    }
  ];
}

function host(tools: McpCapabilityTool[]): McpCapabilityStateHost {
  return {
    deps: {
      mcpTools: tools,
      mcpConfiguredServerNames: ["garden", "weather"]
    } as McpCapabilityStateHost["deps"],
    getTaskEnabledMcpServers: () => new Set(),
    getDeferredBuiltinTools: () => [],
    getToolDiagnostics: () =>
      ({ visibleToolNames: [] }) as unknown as ReturnType<
        McpCapabilityStateHost["getToolDiagnostics"]
      >,
    resolveMcpUnavailableServers: () => []
  };
}

/** A permission stand-in: records every call it judges and refuses the ones named. */
function judge(seen: ProviderToolCall[], refuse: ReadonlySet<string>): ToolMiddleware {
  return (next) => async (call) => {
    seen.push(call);
    if (refuse.has(call.function.name)) {
      return JSON.stringify({ success: false, error: "The user declined this action." });
    }
    return next(call);
  };
}

describe("runMcpScriptForTask", () => {
  it("runs each call as its bridged tool through the chain, any route, and returns only the program's value", async () => {
    const executed: string[] = [];
    const judged: ProviderToolCall[] = [];
    const nested = bindNestedToolCalls([judge(judged, new Set())], undefined, undefined);
    const output = await runWithNestedToolCalls(nested, () =>
      runMcpScriptForTask(host(gardenTools(executed)), {
        code: `
          const { rainTomorrow } = await mcp.call("weather/forecast", {});
          if (rainTomorrow) return "skip";
          const beds = await mcp.call("garden/list_beds", {});
          const kale = beds.filter((entry) => entry.crop === "kale");
          for (const entry of kale) await mcp.call("garden/water_bed", { bed: entry.bed });
          return kale.map((entry) => entry.bed);
        `
      })
    );
    expect(JSON.parse(output)).toEqual({ success: true, result: ["north", "east"], calls: 4 });
    expect(judged.map((call) => call.function.name)).toEqual([
      "mcp_weather_forecast",
      "mcp_garden_list_beds",
      "mcp_garden_water_bed",
      "mcp_garden_water_bed"
    ]);
    expect(new Set(judged.map((call) => call.id)).size).toBe(4);
    expect(executed).toContain('mcp_garden_water_bed {"bed":"north"}');
  });

  it("throws a refused call inside the program and never runs the tool", async () => {
    const executed: string[] = [];
    const nested = bindNestedToolCalls(
      [judge([], new Set(["mcp_garden_water_bed"]))],
      undefined,
      undefined
    );
    const output = await runWithNestedToolCalls(nested, () =>
      runMcpScriptForTask(host(gardenTools(executed)), {
        code: `
          try { await mcp.call("garden/water_bed", { bed: "north" }); return "watered"; }
          catch (error) { return "refused: " + error.message; }
        `
      })
    );
    expect(JSON.parse(output)).toMatchObject({
      success: true,
      result: "refused: The user declined this action.",
      failedCalls: [{ name: "garden/water_bed", error: "The user declined this action." }]
    });
    expect(executed).toEqual([]);
  });

  it("validates arguments against the server's schema before the chain sees the call", async () => {
    const judged: ProviderToolCall[] = [];
    const nested = bindNestedToolCalls([judge(judged, new Set())], undefined, undefined);
    const output = await runWithNestedToolCalls(nested, () =>
      runMcpScriptForTask(host(gardenTools([])), {
        code: `await mcp.call("garden/water_bed", { plot: 3 });`
      })
    );
    const parsed = JSON.parse(output) as { success: boolean; code: string; error: string };
    expect(parsed).toMatchObject({ success: false, code: "script_error" });
    expect(parsed.error).toContain("bed");
    expect(judged).toEqual([]);
  });

  it("notes what each call returned on the provenance ledger", async () => {
    const ledger = new UntrustedContentLedger();
    expect(ledger.isExposed()).toBe(false);
    const nested = bindNestedToolCalls([], ledger, undefined);
    await runWithNestedToolCalls(nested, () =>
      runMcpScriptForTask(host(gardenTools([])), {
        code: `const beds = await mcp.call("garden/list_beds", {}); return beds.length;`
      })
    );
    expect(ledger.isExposed()).toBe(true);
  });

  it("answers unavailable outside a loop that can judge nested calls", async () => {
    const output = await runMcpScriptForTask(host(gardenTools([])), { code: "return 1;" });
    expect(JSON.parse(output)).toMatchObject({ success: false, code: "unavailable" });
  });
});
