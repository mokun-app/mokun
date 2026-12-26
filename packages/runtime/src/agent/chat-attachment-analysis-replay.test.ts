import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { AgentController, type AgentControllerDeps } from "./controller/agent-controller.js";
import { AgentStore } from "./store/agent-store.js";
import type { DocumentAttachmentContext } from "./composer/composer-resume.js";
import {
  executeBuiltinTool,
  type BuiltinToolExecutorDeps
} from "../tools/definitions/handlers/builtin-tool-executor.js";
import type { ProviderToolCall } from "../provider/openai-compatible-gateway.js";
import type {
  ChatCompletionChunk,
  ChatCompletionRequest,
  ChatCompletionResponse
} from "../models/provider-types.js";
import type { ProviderGateway } from "../models/provider-types.js";
import { ModelSelectionStore } from "../models/model-selection-store.js";
import { toolSchemaFingerprint } from "./orchestrator/tool-surface.js";
import { makeTempDirSync } from "@mokun/core/test-support";

const replayPaths = vi.hoisted(() => ({ configDir: "" }));
const replayConfigDir = vi.hoisted(() => (): string => {
  if (!replayPaths.configDir) throw new Error("Replay config directory is not initialized");
  return replayPaths.configDir;
});
vi.mock("@mokun/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@mokun/core")>()),
  getGlobalConfigDir: replayConfigDir,
  getGlobalConfigDirFromEnv: replayConfigDir
}));

function contentChunk(content: string): ChatCompletionChunk {
  return {
    choices: [{ index: 0, delta: { content }, finish_reason: null }]
  };
}

function finishChunk(): ChatCompletionChunk {
  return { choices: [{ index: 0, delta: {}, finish_reason: "stop" }] };
}

function toolCallsChunk(calls: ProviderToolCall[]): ChatCompletionChunk {
  return {
    choices: [
      {
        index: 0,
        delta: {
          tool_calls: calls.map((call, index) => ({
            index,
            id: call.id,
            function: {
              name: call.function.name,
              arguments: call.function.arguments
            }
          }))
        } as any,
        finish_reason: null
      }
    ]
  };
}

class CapturingGateway implements ProviderGateway {
  readonly requests: ChatCompletionRequest[] = [];
  private turnIndex = 0;

  constructor(private readonly turns: readonly ChatCompletionChunk[][]) {}

  async listModels(): Promise<[]> {
    return [];
  }

  async createChatCompletion(_request: ChatCompletionRequest): Promise<ChatCompletionResponse> {
    return {
      id: "replay",
      model: "replay",
      choices: [{ index: 0, message: { role: "assistant", content: "" }, finish_reason: "stop" }]
    };
  }

  async *streamChatCompletion(request: ChatCompletionRequest): AsyncGenerator<ChatCompletionChunk> {
    this.requests.push(request);
    const turn = this.turns[this.turnIndex++];
    if (!turn) throw new Error(`missing scripted turn ${this.turnIndex - 1}`);
    for (const chunk of turn) yield chunk;
  }

  async ping(): Promise<boolean> {
    return true;
  }

  updateConfig(): void {
    /* replay gateway has no mutable transport */
  }
}

function toolCall(name: string, args: Record<string, unknown>, id: string): ProviderToolCall {
  return {
    id,
    type: "function",
    function: { name, arguments: JSON.stringify(args) }
  };
}

function buildController(
  root: string,
  gateway: CapturingGateway,
  currentPath: string,
  executedToolNames: string[]
): AgentController {
  const store = new AgentStore({
    activeModel: "replay",
    providerHealth: "healthy",
    mcpConnected: 0,
    mcpTotal: 0
  });
  const selectionStore = new ModelSelectionStore(path.join(root, "selection.json"), "replay");
  const builtinDeps: BuiltinToolExecutorDeps = {
    workspaceRoot: root,
    webSearch: {
      search: async () => "[]",
      fetchUrl: async () => ({
        content: "",
        status: 200,
        url: "about:blank",
        requestedUrl: "about:blank",
        finalUrl: "about:blank",
        redirected: false
      })
    },
    getAttachmentDocumentPaths: () => [currentPath],
    getLatestAttachmentDocumentPath: () => currentPath
  };
  const deps: AgentControllerDeps = {
    gateway,
    selectionStore,
    workspaceRoot: root,
    getWorkspaceSummary: () => "[MOKUN_CHAT_MODE]\nattachment replay",
    docsyncManager: {} as AgentControllerDeps["docsyncManager"],
    executeBuiltinTool: (call) => {
      executedToolNames.push(call.function.name);
      return executeBuiltinTool(builtinDeps, call);
    },
    getProviderBaseUrl: () => "",
    mcpTools: [],
    pinnedMcpToolNames: []
  };
  return new AgentController(store, deps);
}

describe("chat attachment analysis reopening replay", () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each(Array.from({ length: 10 }, (_, index) => index + 1))(
    "keeps table-only routing, host analysis, and report gating (synthetic soak %i/10)",
    async () => {
      const root = makeTempDirSync("mokun-attachment-replay-");
      replayPaths.configDir = path.join(root, "config");
      const currentPath = path.join(root, "uploads", "current", "sales.csv");
      const document: DocumentAttachmentContext = {
        id: "attachment-current",
        filename: "sales.csv",
        originalPath: currentPath,
        chars: 31,
        text: "date,amount\n2026-01-01,42\n",
        kind: "spreadsheet",
        units: [],
        truncated: false,
        visionCapable: false
      };
      const gateway = new CapturingGateway([
        [
          toolCallsChunk([
            toolCall("workspace_glob", { pattern: "uploads/**/*.csv" }, "glob-1"),
            toolCall("workspace_glob", { pattern: "**/*.csv" }, "glob-2"),
            toolCall(
              "run_analysis",
              {
                file: "uploads/current/sales.csv",
                code: "const total = rows.reduce((sum, row) => sum + Number(row.amount), 0); return { rows: rows.length, total };"
              },
              "compute"
            )
          ]),
          finishChunk()
        ],
        [contentChunk("The report is ready with a total of 42."), finishChunk()]
      ]);
      mkdirSync(path.dirname(currentPath), { recursive: true });
      writeFileSync(currentPath, "date,amount\n2026-01-01,42\n", "utf8");
      // Make the replay deterministic on developer machines that have an
      // optional Python analysis runtime installed: the scripted code is JS.
      vi.stubEnv("MOKUN_ANALYSIS_PYTHON", path.join(root, "missing-python"));
      const executedToolNames: string[] = [];
      const controller = buildController(root, gateway, currentPath, executedToolNames);

      try {
        await controller.sendComposer("Analyze the attached CSV and compute a report", {
          documentAttachments: [document]
        });

        const firstRequest = gateway.requests[0];
        const firstToolNames = (firstRequest?.tools ?? []).map((tool) => tool.function.name);
        // Fixed chat surface: readers stay offered; the attachment airlock and
        // directive (not a hidden schema) route the turn to run_analysis.
        expect(firstToolNames).toContain("run_analysis");
        const firstSystemText = (firstRequest?.messages ?? [])
          .filter((message) => message.role === "system")
          .map((message) => String(message.content ?? ""))
          .join("\n");
        expect(firstSystemText).toContain("uploads/current/sales.csv");
        expect(firstSystemText).toContain("run_analysis");

        const state = controller.store.getState();
        expect(state.generationPhase, state.generationNotice).not.toBe("failed");
        expect(executedToolNames).toEqual(["run_analysis"]);
        expect(gateway.requests).toHaveLength(2);
        const fingerprints = gateway.requests.map((request) =>
          toolSchemaFingerprint(
            (request.tools ?? []).map((tool) => ({
              name: tool.function.name,
              ...(tool.function.description !== undefined
                ? { description: tool.function.description }
                : {}),
              ...(tool.function.parameters !== undefined
                ? { parameters: tool.function.parameters as Record<string, unknown> }
                : {})
            }))
          )
        );
        expect(new Set(fingerprints).size).toBe(1);

        expect(state.generating).toBe(false);
        expect(state.messages.at(-1)?.text).toContain("total of 42");
      } finally {
        replayPaths.configDir = "";
        rmSync(root, { recursive: true, force: true });
      }
    },
    60_000
  );
});
