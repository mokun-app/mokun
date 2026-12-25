import { describe, expect, it } from "vitest";

import type { ChatCompletionChunk } from "../../provider/openai-compatible-gateway.js";
import { createSubAgentSession, runSubAgentSession } from "./sub-agent-executor.js";
import { SUB_AGENT_WRITE_OWNER } from "./sub-agent-executor-helpers.js";
import type { SubAgentConfig, SubAgentParentBrief, ToolDescriptor } from "./types.js";
import { SAFE_DEFAULT_SUB_AGENT_HARNESS } from "./sub-agent-per-call-guards.js";
import { resolveReasoningOnlyRetryLimits } from "../policy/harness-strictness.js";

/** Spawn + one run, returning the run's output (what the handler formats). */
async function runSubAgent(config: SubAgentConfig): Promise<string> {
  return (await runSubAgentSession(createSubAgentSession(config))).output;
}

function contentChunk(content: string): ChatCompletionChunk {
  return {
    choices: [{ index: 0, delta: { content }, finish_reason: null }]
  };
}

function reasoningChunk(reasoning: string): ChatCompletionChunk {
  return {
    choices: [{ index: 0, delta: { reasoning_content: reasoning } as any, finish_reason: null }]
  };
}

function toolCallChunk(name: string, args: Record<string, unknown>): ChatCompletionChunk {
  return {
    choices: [
      {
        index: 0,
        delta: {
          tool_calls: [
            {
              index: 0,
              id: "call_1",
              type: "function",
              function: { name, arguments: JSON.stringify(args) }
            }
          ]
        } as any,
        finish_reason: null
      }
    ]
  };
}

function toolCallsChunk(
  calls: Array<{ id: string; name: string; args: Record<string, unknown> }>
): ChatCompletionChunk {
  return {
    choices: [
      {
        index: 0,
        delta: {
          tool_calls: calls.map((call, index) => ({
            index,
            id: call.id,
            type: "function",
            function: { name: call.name, arguments: JSON.stringify(call.args) }
          }))
        } as any,
        finish_reason: null
      }
    ]
  };
}

function finishChunk(): ChatCompletionChunk {
  return {
    choices: [{ index: 0, delta: {}, finish_reason: "stop" }]
  };
}

describe("runSubAgent loop hygiene", () => {
  it("uses structured output mode for sub-agent tool calls on Qwen structured profiles", async () => {
    const requests: Array<{ response_format?: unknown; tools?: unknown; messages: unknown[] }> = [];
    let writes = 0;
    const gateway = {
      async *streamChatCompletion(request: {
        response_format?: unknown;
        tools?: unknown;
        messages: unknown[];
      }) {
        requests.push(request);
        if (requests.length === 1) {
          yield reasoningChunk(
            JSON.stringify({
              reasoning: "create the file",
              tool_calls: [
                {
                  tool: "workspace_create",
                  arguments: {
                    path: "index.html",
                    content: "<!doctype html><title>Done</title>"
                  }
                }
              ],
              final_message: null
            })
          );
          yield finishChunk();
          return;
        }
        yield contentChunk(
          JSON.stringify({
            reasoning: "done",
            tool_calls: null,
            final_message:
              'Created index.html.\n```sub_agent_result\n{"status":"completed","summary":"done","files_changed":["index.html"],"tests_run":[],"risks":[],"next_steps":[]}\n```'
          })
        );
        yield finishChunk();
      }
    };
    const tools: ToolDescriptor[] = [
      {
        name: "workspace_create",
        description: "create file",
        parameters: { type: "object", properties: {} },
        execute: async () => {
          writes++;
          return JSON.stringify({ success: true, path: "index.html", bytes: 34 });
        }
      }
    ];

    const output = await runSubAgent({
      parentId: "parent",
      goal: "Create index.html",
      contextFiles: [],
      agentType: "general",
      parentTools: tools,
      gateway: gateway as any,
      modelForRole: async () => ({
        role: "subagent",
        modelId: "qwen3-coder-30b-a3b",
        source: "default"
      }),
      maxTurns: 3
    });

    expect(writes).toBe(1);
    expect(requests[0]?.response_format).toBeDefined();
    expect(requests[0]?.tools).toBeUndefined();
    expect(JSON.stringify(requests[0]?.messages)).toContain("STRUCTURED TOOL MODE");
    expect(output).toContain("Created index.html");
    expect(output).not.toContain('"tool_calls"');
  });

  it("does not feed non-executed planning prose back into coder retries", async () => {
    const requests: Array<{ messages: Array<{ content?: unknown }>; enable_thinking?: boolean }> =
      [];
    const gateway = {
      async *streamChatCompletion(request: { messages: Array<{ content?: unknown }> }) {
        requests.push(request);
        if (requests.length === 1) {
          yield contentChunk("I will now build index.html from scratch.");
          yield finishChunk();
          return;
        }
        if (requests.length === 2) {
          yield toolCallChunk("workspace_create", {
            path: "index.html",
            content: "<!doctype html><title>Done</title>"
          });
          yield finishChunk();
          return;
        }
        yield contentChunk(
          'Created index.html.\n```sub_agent_result\n{"status":"completed","summary":"done","files_changed":["index.html"],"tests_run":[],"risks":[],"next_steps":[]}\n```'
        );
        yield finishChunk();
      }
    };
    const tools: ToolDescriptor[] = [
      {
        name: "workspace_create",
        description: "create file",
        parameters: { type: "object", properties: {} },
        execute: async () => JSON.stringify({ success: true, path: "index.html", bytes: 34 })
      }
    ];

    await runSubAgent({
      parentId: "parent",
      goal: "Create index.html",
      contextFiles: [],
      agentType: "general",
      parentTools: tools,
      gateway: gateway as any,
      modelForRole: async () => ({
        role: "subagent",
        modelId: "qwen3-coder-30b-a3b",
        source: "default"
      }),
      maxTurns: 4
    });

    expect(requests).toHaveLength(3);
    const secondRequestText = requests[1]!.messages
      .map((message) => String(message.content ?? ""))
      .join("\n");
    const thirdRequestText = requests[2]!.messages
      .map((message) => String(message.content ?? ""))
      .join("\n");

    expect(secondRequestText).not.toContain("I will now build index.html from scratch");
    expect(thirdRequestText).not.toContain("I will now build index.html from scratch");
    expect(thirdRequestText).toContain("WORKSPACE WRITE LEDGER");
  });

  it("retries a reasoning-only planner turn without disabling thinking", async () => {
    const requests: Array<{ messages: unknown[]; enable_thinking?: boolean }> = [];
    const gateway = {
      async *streamChatCompletion(request: { messages: unknown[]; enable_thinking?: boolean }) {
        requests.push(request);
        if (requests.length === 1) {
          yield reasoningChunk("x".repeat(20_000));
          yield finishChunk();
          return;
        }
        yield contentChunk(
          'Plan complete.\n```sub_agent_result\n{"status":"completed","summary":"plan","files_changed":[],"tests_run":[],"risks":[],"next_steps":[]}\n```'
        );
        yield finishChunk();
      }
    };

    const config: SubAgentConfig = {
      parentId: "parent",
      goal: "Plan a migration",
      contextFiles: [],
      agentType: "explore",
      parentTools: [],
      gateway: gateway as any,
      modelForRole: async () => ({ role: "subagent", modelId: "qwen3-30b-a3b", source: "default" }),
      maxTurns: 3
    };

    await runSubAgent(config);

    expect(requests).toHaveLength(2);
    expect(requests[0]?.enable_thinking).toBe(true);
    expect(requests[1]?.enable_thinking).toBe(true);
    const secondRequestText = JSON.stringify(requests[1]?.messages);
    expect(secondRequestText).not.toContain("only reasoning");
  });

  it("ends a run whose every turn is reasoning-only instead of looping to the turn cap", async () => {
    let requests = 0;
    const gateway = {
      async *streamChatCompletion() {
        requests++;
        yield reasoningChunk("still thinking about the plan");
        yield finishChunk();
      }
    };
    const result = await runSubAgent({
      parentId: "parent",
      goal: "Plan a migration",
      contextFiles: [],
      agentType: "explore",
      parentTools: [],
      gateway: gateway as any,
      modelForRole: async () => ({ role: "subagent", modelId: "qwen3-30b-a3b", source: "default" }),
      maxTurns: 500
    } satisfies SubAgentConfig);

    expect(requests).toBeLessThanOrEqual(
      resolveReasoningOnlyRetryLimits("local_fragile").window + 1
    );
    expect(result).toContain("repeated reasoning-only turns");
  });

  it("thinks at the parent session's level, and not at all when the session turned it off", async () => {
    const sent = async (thinking: SubAgentParentBrief["thinking"]) => {
      const requests: Array<{ enable_thinking?: boolean; reasoning_effort?: string }> = [];
      const gateway = {
        async *streamChatCompletion(request: { enable_thinking?: boolean }) {
          requests.push(request);
          yield contentChunk(
            'Done.\n```sub_agent_result\n{"status":"completed","summary":"notes sorted","files_changed":[],"tests_run":[],"risks":[],"next_steps":[]}\n```'
          );
          yield finishChunk();
        }
      };
      await runSubAgent({
        parentId: "parent",
        goal: "Sort the meeting notes",
        contextFiles: [],
        agentType: "explore",
        parentTools: [],
        gateway: gateway as any,
        modelForRole: async () => ({
          role: "subagent",
          modelId: "qwen3-30b-a3b",
          source: "default"
        }),
        maxTurns: 1,
        parentBrief: { harness: SAFE_DEFAULT_SUB_AGENT_HARNESS, ...(thinking ? { thinking } : {}) }
      });
      return { enable: requests[0]?.enable_thinking, effort: requests[0]?.reasoning_effort };
    };

    expect(await sent({ enable_thinking: true, reasoning_effort: "low" })).toEqual({
      enable: true,
      effort: "low"
    });
    expect(await sent({ enable_thinking: false, reasoning_effort: "none" })).toEqual({
      enable: false,
      effort: "none"
    });
    expect(await sent(undefined)).toEqual({ enable: true, effort: undefined });
  });

  it("keeps planner thinking on after a reasoning-only turn", async () => {
    const requests: Array<{ messages: unknown[]; enable_thinking?: boolean }> = [];
    const gateway = {
      async *streamChatCompletion(request: { messages: unknown[]; enable_thinking?: boolean }) {
        requests.push(request);
        if (requests.length === 1) {
          yield reasoningChunk("x".repeat(20_000));
          yield finishChunk();
          return;
        }
        if (requests.length === 2) {
          yield reasoningChunk("remote provider ignored /no_think and kept thinking only");
          yield finishChunk();
          return;
        }
        yield reasoningChunk("remote provider still emits reasoning before the planner result");
        yield contentChunk(
          'Plan complete.\n```sub_agent_result\n{"status":"completed","summary":"plan","files_changed":[],"tests_run":[],"risks":[],"next_steps":[]}\n```'
        );
        yield finishChunk();
      }
    };

    const config: SubAgentConfig = {
      parentId: "parent",
      goal: "Plan a migration",
      contextFiles: [],
      agentType: "explore",
      parentTools: [],
      gateway: gateway as any,
      modelForRole: async () => ({ role: "subagent", modelId: "qwen3-30b-a3b", source: "default" }),
      maxTurns: 3
    };

    await runSubAgent(config);

    expect(requests.map((request) => request.enable_thinking)).toEqual([true, true, true]);
    const joined = requests.map((request) => JSON.stringify(request.messages)).join("\n");
    expect(joined).not.toContain("produced only reasoning");
  });

  it("starts no further call of a batch once the run is cancelled and answers every call", async () => {
    const controller = new AbortController();
    const executed: string[] = [];
    const gateway = {
      async *streamChatCompletion() {
        yield toolCallsChunk([
          { id: "call_a", name: "workspace_create", args: { path: "a.txt", content: "a" } },
          { id: "call_b", name: "workspace_create", args: { path: "b.txt", content: "b" } }
        ]);
        yield finishChunk();
      }
    };
    const tools: ToolDescriptor[] = [
      {
        name: "workspace_create",
        description: "create file",
        parameters: { type: "object", properties: {} },
        execute: async (args) => {
          executed.push((JSON.parse(args) as { path: string }).path);
          controller.abort();
          return JSON.stringify({ success: true, bytes: 1 });
        }
      }
    ];
    const session = createSubAgentSession({
      parentId: "parent",
      goal: "Create two files",
      contextFiles: [],
      agentType: "general",
      parentTools: tools,
      gateway: gateway as any,
      modelForRole: async () => ({
        role: "subagent",
        modelId: "qwen3-coder-30b-a3b",
        source: "default"
      }),
      abortSignal: controller.signal,
      maxTurns: 3
    });

    await runSubAgentSession(session);

    expect(executed).toEqual(["a.txt"]);
    const answered = session.messages.filter((message) => message.role === "tool");
    expect(answered.map((message) => message.tool_call_id)).toEqual(["call_a", "call_b"]);
    expect(String(answered[1]?.content)).toContain("cancelled");
  });

  it("blocks repeated whole-file rewrites inside one coder sub-agent", async () => {
    const requests: Array<{ messages: Array<{ content?: unknown }> }> = [];
    let writes = 0;
    const gateway = {
      async *streamChatCompletion(request: { messages: Array<{ content?: unknown }> }) {
        requests.push(request);
        if (requests.length === 1 || requests.length === 2) {
          yield toolCallChunk("workspace_create", {
            path: "index.html",
            content: `version ${requests.length}`
          });
          yield finishChunk();
          return;
        }
        yield contentChunk(
          'Done.\n```sub_agent_result\n{"status":"completed","summary":"done","files_changed":["index.html"],"tests_run":[],"risks":[],"next_steps":[]}\n```'
        );
        yield finishChunk();
      }
    };
    const tools: ToolDescriptor[] = [
      {
        name: "workspace_create",
        description: "create file",
        parameters: { type: "object", properties: {} },
        execute: async () => {
          writes++;
          return JSON.stringify({ success: true, path: "index.html", bytes: 9 });
        }
      }
    ];

    await runSubAgent({
      parentId: "parent",
      goal: "Create index.html",
      contextFiles: [],
      agentType: "general",
      parentTools: tools,
      gateway: gateway as any,
      modelForRole: async () => ({
        role: "subagent",
        modelId: "qwen3-coder-30b-a3b",
        source: "default"
      }),
      maxTurns: 4
    });

    expect(writes).toBe(1);
    expect(requests).toHaveLength(3);
    const thirdRequestText = requests[2]!.messages
      .map((message) => String(message.content ?? ""))
      .join("\n");
    expect(thirdRequestText).toContain("already modified in this sub-agent");
    expect(thirdRequestText).toContain("index.html");
  });

  it("blocks duplicate whole-file rewrites in the same sub-agent turn", async () => {
    const requests: Array<{ messages: Array<{ content?: unknown }> }> = [];
    let writes = 0;
    const gateway = {
      async *streamChatCompletion(request: { messages: Array<{ content?: unknown }> }) {
        requests.push(request);
        if (requests.length === 1) {
          yield toolCallsChunk([
            {
              id: "call_1",
              name: "workspace_create",
              args: { path: "index.html", content: "first" }
            },
            {
              id: "call_2",
              name: "workspace_create",
              args: { path: "index.html", content: "second" }
            }
          ]);
          yield finishChunk();
          return;
        }
        yield contentChunk(
          'Done.\n```sub_agent_result\n{"status":"completed","summary":"done","files_changed":["index.html"],"tests_run":[],"risks":[],"next_steps":[]}\n```'
        );
        yield finishChunk();
      }
    };
    const tools: ToolDescriptor[] = [
      {
        name: "workspace_create",
        description: "create file",
        parameters: { type: "object", properties: {} },
        execute: async () => {
          writes++;
          return JSON.stringify({ success: true, path: "index.html", bytes: 5 });
        }
      },
      {
        name: "workspace_create",
        description: "write file",
        parameters: { type: "object", properties: {} },
        execute: async () => {
          writes++;
          return JSON.stringify({ success: true, path: "index.html", bytes: 6 });
        }
      }
    ];

    await runSubAgent({
      parentId: "parent",
      goal: "Create index.html",
      contextFiles: [],
      agentType: "general",
      parentTools: tools,
      gateway: gateway as any,
      modelForRole: async () => ({
        role: "subagent",
        modelId: "qwen3-coder-30b-a3b",
        source: "default"
      }),
      maxTurns: 3
    });

    expect(writes).toBe(1);
    expect(requests).toHaveLength(2);
    const secondRequestText = requests[1]!.messages
      .map((message) => String(message.content ?? ""))
      .join("\n");
    expect(secondRequestText).toContain("already modified in this sub-agent");
    expect(secondRequestText).toContain("index.html");
  });

  /** One sub-agent `workspace_create` on `src/app.ts` against a parent booking by `owner`. */
  async function createAgainstParentBooking(
    owner: string
  ): Promise<{ writes: number; secondRequestText: string }> {
    const requests: Array<{ messages: Array<{ content?: unknown }> }> = [];
    let writes = 0;
    const gateway = {
      async *streamChatCompletion(request: { messages: Array<{ content?: unknown }> }) {
        requests.push(request);
        if (requests.length === 1) {
          yield toolCallChunk("workspace_create", {
            path: "src/app.ts",
            content: "export const x = 1;"
          });
          yield finishChunk();
          return;
        }
        yield contentChunk(
          'Done.\n```sub_agent_result\n{"status":"completed","summary":"conflict","files_changed":[],"tests_run":[],"risks":[],"next_steps":[]}\n```'
        );
        yield finishChunk();
      }
    };
    const tools: ToolDescriptor[] = [
      {
        name: "workspace_create",
        description: "write file",
        parameters: { type: "object", properties: {} },
        execute: async () => {
          writes++;
          return JSON.stringify({ success: true, path: "src/app.ts", bytes: 20 });
        }
      }
    ];

    await runSubAgent({
      parentId: "parent",
      goal: "Update src/app.ts",
      contextFiles: [],
      agentType: "general",
      parentTools: tools,
      parentFilesModifiedThisSession: new Map([["src/app.ts", owner]]),
      gateway: gateway as any,
      modelForRole: async () => ({
        role: "subagent",
        modelId: "qwen3-coder-30b-a3b",
        source: "default"
      }),
      maxTurns: 3
    });

    expect(requests).toHaveLength(2);
    const secondRequestText = requests[1]!.messages
      .map((message) => String(message.content ?? ""))
      .join("\n");
    return { writes, secondRequestText };
  }

  it("blocks writes to paths the parent already modified this session", async () => {
    const { writes, secondRequestText } = await createAgainstParentBooking("workspace_replace");
    expect(writes).toBe(0);
    expect(secondRequestText).toContain("Parent already modified");
    expect(secondRequestText).toContain("src/app.ts");
    expect(secondRequestText).toContain("workspace_read");
  });

  it("lets a follow-up sub-agent repair a file an earlier spawn wrote", async () => {
    // The router has no write tools: re-spawning a fixer is its only repair lane.
    const { writes, secondRequestText } = await createAgainstParentBooking(SUB_AGENT_WRITE_OWNER);
    expect(writes).toBe(1);
    expect(secondRequestText).not.toContain("Parent already modified");
  });
});

describe("runSubAgent turn budget", () => {
  const readTool: ToolDescriptor = {
    name: "workspace_read",
    description: "read file",
    parameters: { type: "object", properties: {} },
    readOnly: true,
    execute: async () => JSON.stringify({ success: true, content: "x" })
  };

  function budgetRun(options: {
    maxTurns: number;
    abortOnTool?: AbortController;
    reportTurn: () => AsyncGenerator<ChatCompletionChunk>;
  }) {
    const requests: Array<{ tools?: unknown; messages: unknown[] }> = [];
    const gateway = {
      async *streamChatCompletion(request: {
        tools?: unknown;
        response_format?: unknown;
        messages: unknown[];
      }) {
        requests.push({
          tools: request.tools ?? request.response_format,
          messages: [...request.messages]
        });
        if (request.tools ?? request.response_format) {
          yield toolCallChunk("workspace_read", { path: `f${requests.length}.ts` });
          yield finishChunk();
          return;
        }
        yield* options.reportTurn();
      }
    };
    const tool = options.abortOnTool
      ? {
          ...readTool,
          execute: async () => {
            options.abortOnTool!.abort();
            return JSON.stringify({ success: true });
          }
        }
      : readTool;
    const session = createSubAgentSession({
      parentId: "parent",
      goal: "Map the module",
      contextFiles: [],
      agentType: "explore",
      parentTools: [tool],
      gateway: gateway as any,
      modelForRole: async () => ({
        role: "subagent",
        modelId: "qwen3-coder-30b-a3b",
        source: "default"
      }),
      ...(options.abortOnTool ? { abortSignal: options.abortOnTool.signal } : {}),
      maxTurns: options.maxTurns
    });
    return { session, requests };
  }

  async function* reportText(): AsyncGenerator<ChatCompletionChunk> {
    yield contentChunk("Findings: src/a.ts:12 owns the loop.");
    yield finishChunk();
  }

  it("spends one tool-less turn on a report when the budget runs out", async () => {
    const { session, requests } = budgetRun({ maxTurns: 2, reportTurn: reportText });
    const result = await runSubAgentSession(session);

    expect(requests).toHaveLength(3);
    expect(requests[2]?.tools).toBeUndefined();
    expect(JSON.stringify(requests[2]?.messages)).toContain("budget of 2 turns is spent");
    expect(result.completedNaturally).toBe(false);
    expect(result.output).toContain("Findings: src/a.ts:12 owns the loop.");
    expect(result.output).toContain("[Reached maximum turn limit (2)");
    expect(result.output.indexOf("Findings:")).toBeLessThan(result.output.indexOf("[Reached"));
  });

  it("falls back to the plain partial result when the report turn is empty", async () => {
    const { session, requests } = budgetRun({
      maxTurns: 2,
      reportTurn: async function* () {
        yield finishChunk();
      }
    });
    const result = await runSubAgentSession(session);

    expect(requests).toHaveLength(3);
    expect(result.output).toContain("[Reached maximum turn limit (2)");
    expect(result.output).not.toContain("Findings");
    expect(session.messages.some((m) => String(m.content).includes("budget of 2 turns"))).toBe(
      false
    );
  });

  it("gives a run that finishes inside the budget no extra turn", async () => {
    const { session, requests } = budgetRun({ maxTurns: 5, reportTurn: reportText });
    const gateway = {
      async *streamChatCompletion(request: {
        tools?: unknown;
        response_format?: unknown;
        messages: unknown[];
      }) {
        requests.push({ tools: request.tools, messages: [...request.messages] });
        yield contentChunk("Done: nothing to add.");
        yield finishChunk();
      }
    };
    session.config.gateway = gateway as any;
    requests.length = 0;
    const result = await runSubAgentSession(session);

    expect(requests).toHaveLength(1);
    expect(result.completedNaturally).toBe(true);
    expect(result.output).not.toContain("Reached maximum turn limit");
  });

  it("gives a cancelled run no report turn", async () => {
    const controller = new AbortController();
    const { session, requests } = budgetRun({
      maxTurns: 1,
      abortOnTool: controller,
      reportTurn: reportText
    });
    const result = await runSubAgentSession(session);

    expect(requests).toHaveLength(1);
    expect(result.output).toContain("[sub-agent cancelled]");
    expect(result.output).not.toContain("Findings");
  });
});
