/** A sub-agent run on a scripted model and fake tools, for tests. */

import { writeFileSync } from "node:fs";
import path from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";

import type {
  ChatCompletionChunk,
  ProviderMessage
} from "../../provider/openai-compatible-gateway.js";
import { refuseAsHarness } from "../../utils/tool-call-context.js";
import { createSubAgentSession } from "./sub-agent-executor.js";
import type { SubAgentConfig, ToolDescriptor } from "./types.js";

export interface ScriptedCall {
  name: string;
  args: string;
}

export interface Turn {
  calls?: ScriptedCall[];
  text?: string;
  /** Thrown in place of an answer. */
  error?: Error;
}

export const call = (name: string, args: Record<string, unknown> = {}): ScriptedCall => ({
  name,
  args: JSON.stringify(args)
});

export const times = (turn: Turn, count: number): Turn[] => Array<Turn>(count).fill(turn);

export const report: Turn = { text: "Findings: src/a.ts:12 owns the loop." };

function chunks(turn: Turn, request: number): ChatCompletionChunk[] {
  const toolCalls = turn.calls?.map((made, index) => ({
    index,
    id: `call_${request}_${index}`,
    type: "function",
    function: { name: made.name, arguments: made.args }
  }));
  const delta = {
    ...(toolCalls ? { tool_calls: toolCalls } : {}),
    ...(turn.text ? { content: turn.text } : {})
  };
  return [
    { choices: [{ index: 0, delta, finish_reason: null }] },
    { choices: [{ index: 0, delta: {}, finish_reason: "stop" }] }
  ];
}

/**
 * `workspace_read` fails for a path naming "missing" and throws for one naming
 * "broken"; `held` is a handler that refuses as the harness, in neutral words.
 */
const tools = (root: string): ToolDescriptor[] => {
  const tool = (name: string, execute: ToolDescriptor["execute"]): ToolDescriptor => ({
    name,
    description: name,
    parameters: { type: "object", properties: { path: { type: "string" } } },
    execute
  });
  const ok = (raw: string): Promise<string> =>
    Promise.resolve().then(() => {
      const file = (JSON.parse(raw) as { path?: string }).path ?? "a.txt";
      return JSON.stringify({ success: true, path: file, content: "text" });
    });
  return [
    tool("workspace_read", async (raw) => {
      if (raw.includes("broken")) throw new Error("tool broke");
      if (raw.includes("missing")) return JSON.stringify({ success: false, error: "not found" });
      return ok(raw);
    }),
    tool("workspace_create", async (raw) => {
      const file = (JSON.parse(raw) as { path: string }).path;
      writeFileSync(path.join(root, file), "x\n");
      return ok(raw);
    }),
    tool("shell_run", ok),
    tool("held", () => Promise.resolve().then(() => refuseAsHarness("Held for later."))),
    {
      ...tool("strict", ok),
      parameters: {
        type: "object",
        properties: { path: { type: "string" } },
        required: ["path"],
        additionalProperties: false
      }
    }
  ];
};

export function scriptedSession(script: Turn[], config: Partial<SubAgentConfig> = {}) {
  const root = config.cwd ?? makeTempDirSync("sub-agent-scripted-");
  const requests: ProviderMessage[][] = [];
  const gateway = {
    async *streamChatCompletion(request: { messages: ProviderMessage[] }) {
      requests.push(structuredClone(request.messages));
      const turn = script[requests.length - 1] ?? report;
      if (turn.error) throw turn.error;
      for (const chunk of chunks(turn, requests.length)) yield await Promise.resolve(chunk);
    }
  };
  const session = createSubAgentSession({
    parentId: "parent",
    goal: "Look at the project",
    contextFiles: [],
    agentType: "general",
    cwd: root,
    parentTools: tools(root),
    gateway: gateway as never,
    modelForRole: () =>
      Promise.resolve({ role: "subagent", modelId: "qwen3-coder-30b-a3b", source: "default" }),
    maxTurns: 40,
    ...config
  });
  return { session, requests, root };
}
