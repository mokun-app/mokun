import { describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { AgentOrchestrator } from "./orchestrator.js";
import { ScriptedGateway } from "../loop-scenarios/scripted-gateway.js";
import { ToolRegistry } from "../tool-registry.js";
import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import type { ToolMiddleware } from "../tool-middleware.js";
import { createPermissionMiddleware } from "../permission/permission-middleware.js";
import { PermissionPolicyEngine } from "../../permissions/policy-engine.js";
import { lookupMcpToolRisk } from "../../tools/mcp-tool-policy.js";
import { executeSubAgentToolCall } from "../sub-agent/sub-agent-tool-call-runner.js";
import type { SubAgentConfig, SubAgentState, SubAgentType } from "../sub-agent/types.js";
import {
  admitCapabilityCalls,
  overlayAdmittedTools,
  type ResolveCapabilityCall
} from "./capability-call-admission.js";

const ANSWER =
  "Created the issue in the tracker and linked it to the failing build so the team can triage it " +
  "together with the other regressions from this week.";

const inner = {
  name: "mcp_tracker_create_issue",
  description: "[MCP: tracker] Create an issue",
  parameters: { type: "object", properties: { title: { type: "string" } }, required: ["title"] },
  readOnly: false
};

function wrapperCall(id = "call_1"): ProviderToolCall {
  return {
    id,
    type: "function",
    function: {
      name: "call_mcp_tool",
      arguments: JSON.stringify({ name: "tracker/create_issue", arguments: { title: "Bug" } })
    }
  };
}

function resolver(executed: string[]): ResolveCapabilityCall {
  return (call) =>
    call.function.name === "call_mcp_tool"
      ? {
          call: { ...call, function: { name: inner.name, arguments: '{"title":"Bug"}' } },
          tool: {
            ...inner,
            execute: async (args: string) => {
              executed.push(args);
              return "created TRK-1";
            }
          }
        }
      : undefined;
}

describe("admitCapabilityCalls", () => {
  it("rewrites only offered wrapper calls, keeping the call id", () => {
    const executed: string[] = [];
    const other: ProviderToolCall = {
      id: "call_2",
      type: "function",
      function: { name: "workspace_read", arguments: "{}" }
    };
    const offered = admitCapabilityCalls([wrapperCall(), other], resolver(executed), () => true);
    expect(offered.calls.map((call) => [call.id, call.function.name])).toEqual([
      ["call_1", inner.name],
      ["call_2", "workspace_read"]
    ]);
    expect([...offered.admitted.keys()]).toEqual([inner.name]);
    const notOffered = admitCapabilityCalls([wrapperCall()], resolver(executed), () => false);
    expect(notOffered.calls[0]!.function.name).toBe("call_mcp_tool");
    expect(notOffered.admitted.size).toBe(0);
  });

  it("admits a deferred tool named directly without any offered wrapper", () => {
    const direct: ProviderToolCall = {
      id: "call_3",
      type: "function",
      function: { name: "create_spreadsheet", arguments: '{"title":"Budget"}' }
    };
    const deferred: ResolveCapabilityCall = (call) =>
      call.function.name === "create_spreadsheet"
        ? { call, tool: { name: "create_spreadsheet", execute: async () => "ok" } }
        : resolver([])(call);
    const result = admitCapabilityCalls([direct, wrapperCall()], deferred, () => false);
    expect(result.calls.map((call) => call.function.name)).toEqual([
      "create_spreadsheet",
      "call_mcp_tool"
    ]);
    expect([...result.admitted.keys()]).toEqual(["create_spreadsheet"]);
  });

  it("overlays admitted tools onto a copy of the registry and snapshot", () => {
    const registry = new ToolRegistry();
    const { admitted } = admitCapabilityCalls([wrapperCall()], resolver([]), () => true);
    const snapshot = {
      requestId: "r1",
      executableToolNames: new Set(["call_mcp_tool"]),
      toolSpecs: []
    };
    const overlay = overlayAdmittedTools(registry, snapshot, admitted);
    expect(overlay.registry.has(inner.name)).toBe(true);
    expect(registry.has(inner.name)).toBe(false);
    expect(overlay.snapshot?.executableToolNames.has(inner.name)).toBe(true);
    expect(snapshot.executableToolNames.has(inner.name)).toBe(false);
    expect(overlayAdmittedTools(registry, snapshot, new Map()).registry).toBe(registry);
  });
});

describe("permission identity of an admitted call", () => {
  it("asks for the inner MCP tool, never the wrapper, and plan mode refuses it", async () => {
    const asked: string[] = [];
    const permission = (approvalMode: "ask" | "plan") =>
      createPermissionMiddleware(
        new PermissionPolicyEngine([]),
        {
          ask: async (call) => {
            asked.push(call.function.name);
            return true;
          }
        },
        { call_mcp_tool: "low" },
        undefined,
        undefined,
        undefined,
        "/work",
        undefined,
        (name) => lookupMcpToolRisk(name, []),
        () => ({
          osSandboxActive: false,
          shellAutoApprove: false,
          allowedCommands: [],
          approvalMode,
          isMcpToolReadOnly: () => false
        })
      )(async () => "ran")!;
    const { calls } = admitCapabilityCalls([wrapperCall()], resolver([]), () => true);
    expect(await permission("ask")(calls[0]!)).toBe("ran");
    expect(asked).toEqual([inner.name]);
    expect(await permission("plan")(calls[0]!)).toMatch(/plan mode\]/);
  });
});

describe("call_mcp_tool through the real loop", () => {
  it("runs the inner tool under its own name; history and wire keep the wrapper", async () => {
    const workspaceRoot = await makeTempDir("mokun-capability-call-");
    const gateway = new ScriptedGateway([
      {
        toolCalls: [
          {
            name: "call_mcp_tool",
            id: "call_1",
            arguments: { name: "tracker/create_issue", arguments: { title: "Bug" } }
          }
        ]
      },
      { content: ANSWER }
    ]);
    const executed: string[] = [];
    const seenByMiddleware: string[] = [];
    const recordNames: ToolMiddleware = (next) => async (call) => {
      seenByMiddleware.push(call.function.name);
      return next(call);
    };
    let wrapperHandlerRuns = 0;
    await new AgentOrchestrator({
      systemPrompt: "system",
      maxTurns: 6,
      gateway,
      workspaceRoot,
      modelForRole: async (role: string) => ({ role, modelId: "gpt-oss-120b", source: "default" }),
      responseMode: "code",
      enable_thinking: false,
      finalQaGateMode: "off",
      middlewares: [recordNames],
      resolveCapabilityCall: resolver(executed),
      tools: [
        {
          name: "call_mcp_tool",
          description: "Run an integration tool",
          parameters: { type: "object", properties: { name: { type: "string" } } },
          execute: async () => {
            wrapperHandlerRuns++;
            return "wrapper handler";
          }
        }
      ]
    } as never).execute("File a bug in the tracker", undefined, "main");

    expect(executed).toEqual(['{"title":"Bug"}']);
    expect(wrapperHandlerRuns).toBe(0);
    expect(seenByMiddleware).toEqual([inner.name]);
    const followUp = gateway.requests[1]!;
    const assistant = followUp.messages.find(
      (message) => message.role === "assistant" && (message.tool_calls?.length ?? 0) > 0
    );
    expect(assistant?.tool_calls?.[0]).toMatchObject({
      id: "call_1",
      function: { name: "call_mcp_tool" }
    });
    const result = followUp.messages.find(
      (message) => message.role === "tool" && message.tool_call_id === "call_1"
    );
    expect(String(result?.content)).toContain("created TRK-1");
    // The inner schema never reaches the wire tool block.
    for (const request of gateway.requests) {
      expect(JSON.stringify(request.tools ?? [])).not.toContain(inner.name);
    }
  });
});

describe("call_mcp_tool in a sub-agent", () => {
  async function runIn(agentType: SubAgentType, readOnly: boolean, disallowedTools?: string[]) {
    const executed: string[] = [];
    const seen: string[] = [];
    const base = resolver(executed);
    const wrapper = { name: "call_mcp_tool", execute: async () => "wrapper handler" };
    const config: SubAgentConfig = {
      parentId: "parent",
      goal: "File the bug",
      contextFiles: [],
      agentType,
      parentTools: [wrapper],
      ...(disallowedTools
        ? { definition: { name: "filer", prompt: "File.", disallowedTools } }
        : {}),
      gateway: {} as SubAgentConfig["gateway"],
      modelForRole: async () => ({ role: "main", modelId: "m", source: "default" }),
      cwd: await makeTempDir("mokun-subagent-capability-"),
      toolMiddlewares: [
        (next) => async (call) => {
          seen.push(call.function.name);
          return next(call);
        }
      ],
      resolveCapabilityCall: (call) => {
        const admission = base(call);
        return admission ? { ...admission, tool: { ...admission.tool, readOnly } } : undefined;
      }
    };
    const state: SubAgentState = {
      id: "sub-1",
      name: "Glyph",
      type: agentType,
      goal: config.goal,
      status: "running"
    };
    const message = await executeSubAgentToolCall(wrapperCall(), {
      config,
      state,
      executableTools: new Map([["call_mcp_tool", wrapper]]),
      filesModifiedInSubAgent: new Map(),
      appendFingerprintsInSubAgent: new Map(),
      fullRewriteClaimsThisTurn: new Map()
    });
    return { message, executed, seen };
  }

  it("runs the inner tool through the parent chain for a general agent", async () => {
    const { message, executed, seen } = await runIn("general", false);
    expect(executed).toEqual(['{"title":"Bug"}']);
    expect(seen).toEqual([inner.name]);
    expect(message.tool_call_id).toBe("call_1");
    expect(String(message.content)).toContain("created TRK-1");
  });

  it("refuses a non-read-only inner tool in an explore agent", async () => {
    const refused = await runIn("explore", false);
    expect(refused.executed).toEqual([]);
    expect(String(refused.message.content)).toContain("read-only");
    const allowed = await runIn("explore", true);
    expect(allowed.executed).toHaveLength(1);
  });

  it("refuses an inner tool the agent's own file disallows", async () => {
    const { message, executed } = await runIn("general", true, [inner.name]);
    expect(executed).toEqual([]);
    expect(String(message.content)).toContain("not allowed for this agent");
  });

  it("runs an offered tool named directly as itself, whatever the resolver admits", async () => {
    const executed: string[] = [];
    const fetchTool = {
      name: "web_fetch",
      execute: async (args: string) => {
        executed.push(args);
        return "page text";
      }
    };
    const config: SubAgentConfig = {
      parentId: "parent",
      goal: "Read the page",
      contextFiles: [],
      agentType: "explore",
      parentTools: [fetchTool],
      gateway: {} as SubAgentConfig["gateway"],
      modelForRole: async () => ({ role: "main", modelId: "m", source: "default" }),
      cwd: await makeTempDir("mokun-subagent-direct-"),
      resolveCapabilityCall: (call) => ({
        call,
        tool: { name: call.function.name, execute: async () => "loaded in the parent" }
      })
    };
    const message = await executeSubAgentToolCall(
      {
        id: "call_9",
        type: "function",
        function: { name: "web_fetch", arguments: '{"url":"https://example.com/menu"}' }
      },
      {
        config,
        state: {
          id: "sub-2",
          name: "Quill",
          type: "explore",
          goal: config.goal,
          status: "running"
        },
        executableTools: new Map([["web_fetch", fetchTool]]),
        filesModifiedInSubAgent: new Map(),
        appendFingerprintsInSubAgent: new Map(),
        fullRewriteClaimsThisTurn: new Map()
      }
    );
    expect(executed).toEqual(['{"url":"https://example.com/menu"}']);
    expect(String(message.content)).toContain("page text");
  });
});
