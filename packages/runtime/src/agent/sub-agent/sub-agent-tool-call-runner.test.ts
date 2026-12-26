import { describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { createDryRunMiddleware } from "../agent-runs/dry-run.js";
import { executeToolWithMiddleware } from "../turn/tool-call/tool-executor.js";
import { ToolRegistry } from "../tool-registry.js";
import { executeSubAgentToolCall } from "./sub-agent-tool-call-runner.js";
import type { SubAgentConfig, SubAgentState, ToolDescriptor } from "./types.js";

describe("executeSubAgentToolCall tool set", () => {
  it("refuses a parent tool the agent was never offered", async () => {
    let runs = 0;
    const offered: ToolDescriptor = { name: "workspace_read", execute: async () => "contents" };
    const withheld: ToolDescriptor = {
      name: "custom_lookup",
      execute: async () => {
        runs += 1;
        return "looked up";
      }
    };
    const config: SubAgentConfig = {
      parentId: "parent",
      goal: "Read the config",
      contextFiles: [],
      agentType: "general",
      parentTools: [offered, withheld],
      gateway: {} as SubAgentConfig["gateway"],
      modelForRole: async () => ({ role: "main", modelId: "m", source: "default" }),
      cwd: await makeTempDir("mokun-subagent-toolset-"),
      parentBrief: {
        harness: {
          servingClass: "hosted",
          greenfieldMode: false,
          stackBootstrapped: true,
          scaffoldEstablished: true,
          bootstrapRecovery: "off"
        }
      }
    };
    const state: SubAgentState = {
      id: "sub-1",
      name: "Glyph",
      type: "general",
      goal: config.goal,
      status: "running"
    };

    const message = await executeSubAgentToolCall(
      {
        id: "call_lookup",
        type: "function",
        function: {
          name: "custom_lookup",
          arguments: JSON.stringify({ query: "config" })
        }
      },
      {
        config,
        state,
        executableTools: new Map([["workspace_read", offered]]),
        filesModifiedInSubAgent: new Map(),
        appendFingerprintsInSubAgent: new Map(),
        fullRewriteClaimsThisTurn: new Map()
      }
    );

    expect(String(message.content)).toContain("not found in sub-agent tool set");
    expect(runs).toBe(0);
  });
});

describe("executeSubAgentToolCall after a cancel", () => {
  it("starts no user PreToolUse hook for a call of a cancelled agent", async () => {
    let hooks = 0;
    let runs = 0;
    const tool: ToolDescriptor = {
      name: "workspace_read",
      execute: async () => {
        runs += 1;
        return "contents";
      }
    };
    const controller = new AbortController();
    controller.abort();
    const config = {
      parentId: "parent",
      goal: "Read the config",
      contextFiles: [],
      agentType: "general",
      parentTools: [tool],
      abortSignal: controller.signal,
      preToolUseHook: async (call: ProviderToolCall) => {
        hooks += 1;
        return { blocked: undefined, call };
      },
      cwd: await makeTempDir("mokun-subagent-cancel-")
    } as unknown as SubAgentConfig;
    const state: SubAgentState = {
      id: "sub-2",
      name: "Glyph",
      type: "general",
      goal: config.goal,
      status: "running"
    };

    const message = await executeSubAgentToolCall(
      {
        id: "call_read",
        type: "function",
        function: { name: "workspace_read", arguments: JSON.stringify({ path: "a.txt" }) }
      },
      {
        config,
        state,
        executableTools: new Map([["workspace_read", tool]]),
        filesModifiedInSubAgent: new Map(),
        appendFingerprintsInSubAgent: new Map(),
        fullRewriteClaimsThisTurn: new Map()
      }
    );

    expect(String(message.content)).toContain("skipped: agent was cancelled");
    expect(hooks).toBe(0);
    expect(runs).toBe(0);
  });
});

describe("executeSubAgentToolCall airlock", () => {
  const parameters = {
    type: "object",
    properties: {
      action: { type: "string", enum: ["forbid"] },
      paths: { type: "array", items: { type: "string" } },
      role: { type: "string" }
    },
    required: ["action", "paths"]
  };

  function toolCall(args: string): ProviderToolCall {
    return {
      id: "call_map",
      type: "function",
      function: { name: "project_map", arguments: args }
    };
  }

  /** Runs one call through the sub-agent and, for parity, through the parent's executor. */
  async function runBoth(
    args: string,
    reply: string
  ): Promise<{ sub: string; parent: string; received: string[] }> {
    const received: string[] = [];
    const execute = async (raw: string): Promise<string> => {
      received.push(raw);
      return reply;
    };
    const tool: ToolDescriptor = { name: "project_map", parameters, execute };
    const config: SubAgentConfig = {
      parentId: "parent",
      goal: "Map the project",
      contextFiles: [],
      agentType: "general",
      parentTools: [tool],
      gateway: {} as SubAgentConfig["gateway"],
      modelForRole: async () => ({ role: "main", modelId: "m", source: "default" }),
      cwd: await makeTempDir("mokun-subagent-airlock-"),
      parentBrief: {
        harness: {
          servingClass: "hosted",
          greenfieldMode: false,
          stackBootstrapped: true,
          scaffoldEstablished: true,
          bootstrapRecovery: "off"
        }
      }
    };
    const state: SubAgentState = {
      id: "sub-1",
      name: "Glyph",
      type: "general",
      goal: config.goal,
      status: "running"
    };
    const message = await executeSubAgentToolCall(toolCall(args), {
      config,
      state,
      executableTools: new Map([["project_map", tool]]),
      filesModifiedInSubAgent: new Map(),
      appendFingerprintsInSubAgent: new Map(),
      fullRewriteClaimsThisTurn: new Map()
    });
    const registry = new ToolRegistry();
    registry.register({
      name: "project_map",
      type: "function",
      function: { name: "project_map", parameters },
      parameters,
      execute: async () => reply
    });
    const parent = await executeToolWithMiddleware(
      toolCall(args),
      registry,
      [],
      undefined,
      undefined,
      "enforce"
    );
    return { sub: String(message.content), parent: parent.modelContent, received };
  }

  it("runs a repaired call in its canonical form and renders what the parent renders", async () => {
    const { sub, parent, received } = await runBoth(
      '{"action":"forbid","paths":"[\\"a.ts\\"]"}',
      '{"ok":true,"updated":["a.ts"]}'
    );
    expect(JSON.parse(received[0]!)).toEqual({ action: "forbid", paths: ["a.ts"] });
    expect(sub).toBe(parent);
  });

  it("refuses an invalid call before the tool runs, with the parent's message", async () => {
    const { sub, parent, received } = await runBoth(
      '{"action":"wrong","paths":[]}',
      "should not run"
    );
    expect(received).toEqual([]);
    expect(sub).toContain("[TOOL OUTCOME] status=error code=schema_validation_failed");
    expect(sub).toBe(parent);
  });

  it("reports an argument the tool dropped as partial, like the parent", async () => {
    const { sub, parent, received } = await runBoth(
      '{"action":"forbid","paths":["a.ts","/sw.js"]}',
      '{"ok":true,"updated":["a.ts"]}'
    );
    expect(JSON.parse(received[0]!)).toEqual({ action: "forbid", paths: ["a.ts", "/sw.js"] });
    expect(sub).toContain("status=ok_partial");
    expect(sub).toBe(parent);
  });
});

describe("executeSubAgentToolCall inside a dry run", () => {
  it("simulates a sub-agent's write through the shared chain and still runs its reads", async () => {
    const runs: string[] = [];
    const tools: ToolDescriptor[] = ["workspace_read", "workspace_create", "mcp_notes_add"].map(
      (name) => ({
        name,
        execute: async () => {
          runs.push(name);
          return `ran ${name}`;
        }
      })
    );
    const notes: string[] = [];
    const asked: string[] = [];
    const dryRun = createDryRunMiddleware(() => ({
      workspaceRoot: "/ws",
      grants: [],
      mcpServerIdOf: () => undefined,
      askMcp: async (question) => {
        asked.push(question.toolName);
        return "skip";
      },
      onCall: (note) => notes.push(`${note.tool}:${note.access ?? "mcp"}`)
    }));
    const config: SubAgentConfig = {
      parentId: "parent",
      goal: "Write the notes",
      contextFiles: [],
      agentType: "general",
      parentTools: tools,
      toolMiddlewares: [dryRun],
      gateway: {} as SubAgentConfig["gateway"],
      modelForRole: async () => ({ role: "main", modelId: "m", source: "default" }),
      cwd: await makeTempDir("mokun-subagent-dryrun-"),
      parentBrief: {
        harness: {
          servingClass: "hosted",
          greenfieldMode: false,
          stackBootstrapped: true,
          scaffoldEstablished: true,
          bootstrapRecovery: "off"
        }
      }
    };
    const state: SubAgentState = {
      id: "sub-1",
      name: "Glyph",
      type: "general",
      goal: config.goal,
      status: "running"
    };
    const call = (name: string, args: object): ProviderToolCall => ({
      id: `call_${name}`,
      type: "function",
      function: { name, arguments: JSON.stringify(args) }
    });
    const context = {
      config,
      state,
      executableTools: new Map(tools.map((tool) => [tool.name, tool])),
      filesModifiedInSubAgent: new Map(),
      appendFingerprintsInSubAgent: new Map(),
      fullRewriteClaimsThisTurn: new Map()
    };

    const read = await executeSubAgentToolCall(call("workspace_read", { path: "a.md" }), context);
    const write = await executeSubAgentToolCall(
      call("workspace_create", { path: "b.md", content: "x" }),
      context
    );

    expect(String(read.content)).toContain("ran workspace_read");
    expect(String(write.content)).toMatch(/\[dry run\]/);
    const mcp = await executeSubAgentToolCall(call("mcp_notes_add", { title: "x" }), context);
    expect(String(mcp.content)).toMatch(/\[dry run\] mcp_notes_add was not run/);
    expect(asked).toEqual(["mcp_notes_add"]);
    expect(runs).toEqual(["workspace_read"]);
    expect(notes).toEqual(["workspace_read:read", "workspace_create:write", "mcp_notes_add:mcp"]);
  });
});
