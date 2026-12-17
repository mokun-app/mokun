import { DELIVERABLE_FAMILY_EXAMPLES } from "./task-harness-deliverable-view.js";
import { afterAll, afterEach, describe, expect, it, beforeEach, vi } from "vitest";
import {
  hasStructuredEnvelopeLeak,
  resetWireSupportEvidence
} from "../provider/wire-support-evidence.js";
import { rmSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { reportCollectTargets } from "../tools/tool-call-context.js";

import type {
  ChatCompletionChunk,
  ProviderMessage,
  ProviderToolCall
} from "../provider/openai-compatible-gateway.js";
import type { ProviderGateway } from "../provider/provider-types.js";
import {
  AgentOrchestrator,
  DEFAULT_TOOL_RISK_MAP,
  resolveEffectivePromptBudget,
  tryParseStructuredToolEnvelope
} from "./orchestrator.js";
import type { ModelRuntimeProfile } from "../models/model-runtime-profile.js";
import {
  recordProviderContextLimit,
  resetLearnedProviderContextLimit
} from "./orchestrator/prompt-compaction-policy.js";
import { makeTempDir, makeTempDirSync } from "@mokun/core/test-support";
import { ACT_CLASS_EXAMPLES, SNIFF_VIEW_EXAMPLES } from "./task-harness-semantic.js";

const profile: ModelRuntimeProfile = {
  idPattern: /test/,
  label: "test",
  maxContextTokens: 262_144,
  recommendedMaxPromptTokens: 131_072,
  toolLoopMaxTokens: 8_192,
  finalMaxTokens: 16_384,
  supportsTools: true,
  supportsVision: false,
  supportsStructuredOutput: true,
  reasoningMode: "thinking",
  nonStreamingTools: false,
  disableReasoningRequestMode: "omit",
  forcedToolMode: false,
  preferredEditFormat: "replace",
  preferStructuredToolCalls: false,
  normalization: "standard",
  steering: "minimal",
  verification: "standard",
  resultRendering: "full",
  intentTracing: "off",
  answerChannelDiscipline: "strict"
};

/**
 * Default root for mock runs that do not need their own tree. Without it the
 * orchestrator falls back to process.cwd() — the monorepo — and the per-submit
 * contract scan (`ensureContractMap`) walks the whole repo (~12 s CPU per test).
 */
const TEST_WORKSPACE_ROOT = makeTempDirSync("mokun-orch-test-");
afterAll(() => rmSync(TEST_WORKSPACE_ROOT, { recursive: true, force: true }));

/** Mock orchestrator runs skip host acceptance contracts and final QA scans. */
const MOCK_ORCHESTRATOR_OPTS = {
  finalQaGateMode: "off" as const
};

// Regression: a completed chat answer describing a screenshot ("Searched 2× —
// linkedin.com, microsoft.com", quoting "Research online so the information is
// upto date") matched the loose keyword promise detector and got
// force-continued into web research the user never asked for.

/**
 * Embedder stand-in for the multilingual views: `query` and the prototypes of
 * the named views share one direction, everything else another.
 */
function viewEmbedder(
  query: string,
  views: Array<"ask" | "until_done" | "research" | "collection" | "whiteboard">
) {
  const near = new Set<string>();
  if (views.includes("whiteboard")) {
    for (const example of DELIVERABLE_FAMILY_EXAMPLES)
      if (example.label === "whiteboard") near.add(example.text);
  }
  if (views.includes("ask")) {
    for (const example of ACT_CLASS_EXAMPLES) if (example.label === "ask") near.add(example.text);
  }
  if (views.includes("until_done")) {
    for (const example of ACT_CLASS_EXAMPLES)
      if (example.label === "until_done") near.add(example.text);
  }
  if (views.includes("research")) {
    for (const example of SNIFF_VIEW_EXAMPLES.research) near.add(example.text);
  }
  if (views.includes("collection")) {
    for (const example of SNIFF_VIEW_EXAMPLES.collection) near.add(example.text);
  }
  return async (texts: string[]): Promise<number[][]> =>
    texts.map((text) => (text === query || near.has(text) ? [1, 0, 0] : [0, 1, 0]));
}

const GAME_BRIEF = "build a game.html with a start menu, a score board and three levels";

describe("resolveEffectivePromptBudget", () => {
  beforeEach(() => {
    resetLearnedProviderContextLimit();
  });

  it("respects the lower user-configured prompt budget", () => {
    expect(resolveEffectivePromptBudget(profile, 29_491)).toBe(29_491);
  });

  it("honors an authoritative configured context budget", () => {
    expect(resolveEffectivePromptBudget(profile, 262_144)).toBe(262_144);
  });

  it("honors a tiny configured budget instead of forcing 8k into it", () => {
    expect(resolveEffectivePromptBudget(profile, 1_000)).toBe(1_024);
  });

  it("caps settings/profile budget to a learned live n_ctx", () => {
    recordProviderContextLimit(72_192);
    expect(resolveEffectivePromptBudget(profile, 110_592)).toBe(64_972);
  });
});

describe("turn-scoped control messages", () => {
  it("serves submit context once and keeps it in place for later submits", async () => {
    const requests: ProviderMessage[][] = [];
    const gateway = {
      async *streamChatCompletion(request: { messages: ProviderMessage[] }) {
        requests.push(request.messages);
        yield contentChunk(
          "This is a complete direct answer with enough concrete detail to finish the chat turn cleanly."
        );
        yield finishChunk();
      }
    };
    const orchestrator = new AgentOrchestrator({
      workspaceRoot: TEST_WORKSPACE_ROOT,
      gateway: gateway as unknown as ProviderGateway,
      systemPrompt: "system",
      tools: [],
      responseMode: "chat",
      maxTurns: 2,
      modelForRole: async (role) => ({ role, modelId: "test", source: "default" as const })
    });

    await orchestrator.execute("first", undefined, "main", [
      { role: "system", content: "EPHEMERAL_REPAIR_MARKER" }
    ]);
    await orchestrator.execute("second", undefined, "main");

    expect(
      requests[0]?.some((message) => String(message.content).includes("EPHEMERAL_REPAIR_MARKER"))
    ).toBe(true);
    // Served context stays where it was served (run-control-delivery.ts): once,
    // before the later submit's message — never re-served as current context.
    const later = requests.at(-1) ?? [];
    const markerAt = later.findIndex((message) =>
      String(message.content).includes("EPHEMERAL_REPAIR_MARKER")
    );
    const secondAt = later.findIndex(
      (message) => message.role === "user" && message.content === "second"
    );
    expect(
      later.filter((message) => String(message.content).includes("EPHEMERAL_REPAIR_MARKER"))
    ).toHaveLength(1);
    expect(markerAt).toBeGreaterThan(-1);
    expect(markerAt).toBeLessThan(secondAt);
  });

  it("captures the completed exchange for an idle fork without reassembling the closed run", async () => {
    const finalAnswer = "The implementation is complete and the runtime check passed.";
    const gateway = {
      async *streamChatCompletion() {
        yield contentChunk(finalAnswer);
        yield finishChunk();
      }
    };
    const orchestrator = new AgentOrchestrator({
      workspaceRoot: TEST_WORKSPACE_ROOT,
      gateway: gateway as unknown as ProviderGateway,
      systemPrompt: "system",
      tools: [],
      responseMode: "chat",
      maxTurns: 2,
      modelForRole: async (role) => ({ role, modelId: "test", source: "default" as const })
    });

    await orchestrator.execute("finish this", undefined, "main");
    const prefix = await orchestrator.getForkPrefix();

    expect(prefix.length).toBeGreaterThan(0);
    expect(prefix.at(-1)?.content).toBe(finalAnswer);
  });
});

describe("DEFAULT_TOOL_RISK_MAP", () => {
  it("classifies the git frontdoor as a prompted operation", () => {
    expect(DEFAULT_TOOL_RISK_MAP.git).toBe("medium");
  });
});

describe("AgentOrchestrator tool refresh state", () => {
  it("reports whether replacement changes the provider-visible tool schemas", () => {
    const readTool = {
      name: "workspace_read",
      description: "read a file",
      parameters: { type: "object", properties: { path: { type: "string" } } },
      execute: async () => ""
    };
    const orchestrator = new AgentOrchestrator({
      workspaceRoot: TEST_WORKSPACE_ROOT,
      gateway: {} as any,
      systemPrompt: "system",
      tools: [readTool],
      subAgentTools: [readTool],
      modelForRole: async (role) => ({ role, modelId: "main-model", source: "default" })
    });

    expect(orchestrator.replaceTools([readTool], [readTool])).toBe(false);
    const versionAfterNoop = orchestrator.toolSurface.toolSpecsVersion;
    // Identical schemas must not bump the freeze generation — a version bump
    // drops run-frozen wire specs and forces a full tool-block rebuild.
    expect(orchestrator.replaceTools([readTool], [readTool])).toBe(false);
    expect(orchestrator.toolSurface.toolSpecsVersion).toBe(versionAfterNoop);
    // Same set, different order: still a no-op (fingerprint is name-sorted).
    const reordered = [
      { ...readTool, name: "workspace_ls", description: "list", execute: async () => "" },
      readTool
    ];
    const withLs = [
      readTool,
      { ...readTool, name: "workspace_ls", description: "list", execute: async () => "" }
    ];
    expect(orchestrator.replaceTools(withLs, withLs)).toBe(true);
    const versionAfterGrow = orchestrator.toolSurface.toolSpecsVersion;
    expect(orchestrator.replaceTools(reordered, reordered)).toBe(false);
    expect(orchestrator.toolSurface.toolSpecsVersion).toBe(versionAfterGrow);
    const changed = { ...readTool, description: "read one or more workspace files" };
    expect(orchestrator.replaceTools([changed], [changed])).toBe(true);
  });
});

describe("AgentOrchestrator final side effects", () => {
  it("resets per-run recovery budgets when the session orchestrator is reused", async () => {
    const gateway = {
      async *streamChatCompletion() {
        yield contentChunk("The second task completed normally.");
        yield finishChunk();
      }
    };
    const orchestrator = new AgentOrchestrator({
      workspaceRoot: TEST_WORKSPACE_ROOT,
      gateway: gateway as unknown as ProviderGateway,
      systemPrompt: "system",
      tools: [],
      maxTurns: 5,
      modelForRole: async (role) => ({
        role,
        modelId: "main-model",
        source: "default"
      }),
      responseMode: "chat",
      enable_thinking: false
    });
    orchestrator.submitCounters.noteLoopRecovery(3);
    orchestrator.submitCounters.noteMalformedToolJson(4);

    await orchestrator.execute("start a fresh task", undefined, "main");

    expect(orchestrator.submitCounters.loopRecoveryCount).toBe(0);
    expect(orchestrator.submitCounters.malformedToolJsonStrikes).toBe(0);
  });

  it("treats a long chat comparison about decks and HTML as final analysis", async () => {
    const requests: Array<{ model: string; messages: ProviderMessage[] }> = [];
    const longAnalysis =
      "The deck-builder is a presentation engine. build_deck.py outputs self-contained HTML, while the design-system package is a component artifact reference. " +
      Array.from(
        { length: 120 },
        (_, index) =>
          `Observation ${index}: this paragraph compares architecture, QA coverage, export behavior, token consistency, and documentation maturity without asking Mokun to write a file.`
      ).join(" ");
    const gateway = {
      async *streamChatCompletion(request: { model: string; messages: ProviderMessage[] }) {
        requests.push(request);
        if (requests.length === 1) {
          yield contentChunk(longAnalysis);
          yield finishChunk();
          return;
        }
        yield contentChunk("Duplicate analysis that should never be requested.");
        yield finishChunk();
      }
    };
    const orchestrator = new AgentOrchestrator({
      workspaceRoot: TEST_WORKSPACE_ROOT,
      gateway: gateway as unknown as ProviderGateway,
      systemPrompt: "system",
      tools: [],
      maxTurns: 5,
      modelForRole: async (role) => ({
        role,
        modelId: "main-model",
        source: "default"
      }),
      responseMode: "chat",
      enable_thinking: false
    });

    const result = await orchestrator.execute("compare the two skills", undefined, "main");

    expect(result).toContain("presentation engine");
    expect(result).not.toContain("Duplicate analysis");
    expect(requests).toHaveLength(1);
  });
});

function reasoningChunk(reasoning: string): ChatCompletionChunk {
  return {
    choices: [{ index: 0, delta: { reasoning_content: reasoning } as any, finish_reason: null }]
  };
}

function contentChunk(content: string): ChatCompletionChunk {
  return {
    choices: [{ index: 0, delta: { content }, finish_reason: null }]
  };
}

function finishChunk(): ChatCompletionChunk {
  return {
    choices: [{ index: 0, delta: {}, finish_reason: "stop" }]
  };
}

function lengthFinishChunk(): ChatCompletionChunk {
  return {
    choices: [{ index: 0, delta: {}, finish_reason: "length" }]
  };
}

function toolCallChunk(call: ProviderToolCall): ChatCompletionChunk {
  return {
    choices: [
      {
        index: 0,
        delta: {
          tool_calls: [
            {
              index: 0,
              id: call.id,
              function: {
                name: call.function.name,
                arguments: call.function.arguments
              }
            }
          ]
        } as any,
        finish_reason: null
      }
    ]
  };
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

describe("AgentOrchestrator narrated-missing-tool self-heal (code mode)", () => {
  it("re-ranks in a tool the model names but does not have, then lets it call it", async () => {
    const executed: string[] = [];
    let refreshCalls = 0;
    const requests: Array<{ messages: ProviderMessage[] }> = [];
    const readTool = {
      name: "workspace_read",
      description: "read a file",
      execute: async () => "file contents"
    };
    const shellTool = {
      name: "shell_exec",
      description: "run a shell command",
      execute: async () => {
        executed.push("shell_exec");
        return "tests passed";
      }
    };
    const gateway = {
      async *streamChatCompletion(request: { messages: ProviderMessage[] }) {
        requests.push(request);
        if (requests.length === 1) {
          // Reasoning-only turn: names shell_exec but emits no tool call, and
          // shell_exec is NOT in the current registry (only workspace_read is).
          yield reasoningChunk("I'll run the tests now with shell_exec to verify the project.");
          yield finishChunk();
          return;
        }
        if (requests.length === 2) {
          // After the refresh loaded shell_exec, the model can finally call it.
          yield toolCallChunk({
            id: "c1",
            type: "function",
            function: { name: "shell_exec", arguments: JSON.stringify({ command: "npm test" }) }
          });
          yield finishChunk();
          return;
        }
        yield contentChunk("All tests pass — done.");
        yield finishChunk();
      }
    };
    const orchestrator = new AgentOrchestrator({
      workspaceRoot: TEST_WORKSPACE_ROOT,
      gateway: gateway as unknown as ProviderGateway,
      systemPrompt: "system",
      tools: [readTool],
      subAgentTools: [readTool, shellTool],
      maxTurns: 6,
      modelForRole: async (role) => ({ role, modelId: "main-model", source: "default" }),
      responseMode: "code",
      enable_thinking: true
    });
    orchestrator.setRefreshToolsForContext(async () => {
      refreshCalls++;
      orchestrator.replaceTools([readTool, shellTool], [readTool, shellTool]);
      return true;
    });

    const result = await orchestrator.execute("run the tests", undefined, "main");

    expect(refreshCalls).toBeGreaterThanOrEqual(1);
    expect(executed).toEqual(["shell_exec"]);
    expect(result).toContain("done");
  });

  it("does not refresh or retry a registered tool that throws during execution", async () => {
    let refreshCalls = 0;
    let executionCalls = 0;
    const requests: Array<{ messages: ProviderMessage[] }> = [];
    const failingTool = {
      name: "workspace_read",
      description: "read a file",
      execute: async () => {
        executionCalls++;
        throw new Error("disk read failed");
      }
    };
    const gateway = {
      async *streamChatCompletion(request: { messages: ProviderMessage[] }) {
        requests.push(request);
        if (requests.length === 1) {
          yield toolCallChunk({
            id: "read-failure",
            type: "function",
            function: { name: "workspace_read", arguments: JSON.stringify({ path: "a.ts" }) }
          });
          yield finishChunk();
          return;
        }
        yield contentChunk(
          "The read failed once and the failure was reported without retrying it."
        );
        yield finishChunk();
      }
    };
    const orchestrator = new AgentOrchestrator({
      workspaceRoot: TEST_WORKSPACE_ROOT,
      gateway: gateway as unknown as ProviderGateway,
      systemPrompt: "system",
      tools: [failingTool],
      subAgentTools: [failingTool],
      maxTurns: 4,
      modelForRole: async (role) => ({ role, modelId: "main-model", source: "default" }),
      responseMode: "code",
      enable_thinking: false
    });
    orchestrator.setRefreshToolsForContext(async () => {
      refreshCalls++;
      return true;
    });

    const result = await orchestrator.execute("read a.ts", undefined, "main");

    expect(result).toContain("without retrying");
    expect(executionCalls).toBe(1);
    expect(refreshCalls).toBe(0);
    expect(
      requests[1]?.messages.some(
        (message) => message.role === "tool" && String(message.content).includes("disk read failed")
      )
    ).toBe(true);
  });
});

describe("AgentOrchestrator truncated-write recovery (code mode)", () => {
  it("recovers a narrated turn cut off before any tool call through the text-only plan path", async () => {
    // Isolated root — process.cwd() is the Mokun repo with strict project-map,
    // which would block workspace_create for unregistered game.html.
    const workspaceRoot = await makeTempDir("mokun-trunc-write-");
    await mkdir(path.join(workspaceRoot, "src"), { recursive: true });
    await writeFile(path.join(workspaceRoot, "src/a.js"), "export {}\n", "utf8");
    await writeFile(path.join(workspaceRoot, "src/b.js"), "export {}\n", "utf8");
    await writeFile(path.join(workspaceRoot, "src/c.js"), "export {}\n", "utf8");
    const executed: string[] = [];
    const requests: Array<{ messages: ProviderMessage[] }> = [];
    const createTool = {
      name: "workspace_create",
      description: "create a file",
      execute: async () => {
        executed.push("workspace_create");
        return "created";
      }
    };
    const appendTool = {
      name: "workspace_append",
      description: "append to a file",
      execute: async () => {
        executed.push("workspace_append");
        return "appended";
      }
    };
    const gateway = {
      async *streamChatCompletion(request: { messages: ProviderMessage[] }) {
        requests.push(request);
        if (requests.length === 1) {
          // Oversized single-shot write attempt: the model narrates the plan and
          // the generation is cut at the token limit BEFORE any tool call lands.
          yield contentChunk(
            "I'll build the whole game now. Let me write the complete self-contained HTML file in one go."
          );
          yield lengthFinishChunk();
          return;
        }
        if (requests.length === 2) {
          // After the nudge the model writes the first chunk incrementally.
          yield toolCallChunk({
            id: "c1",
            type: "function",
            function: {
              name: "workspace_create",
              arguments: JSON.stringify({ path: "game.html", content: "<!DOCTYPE html>" })
            }
          });
          yield finishChunk();
          return;
        }
        yield contentChunk("All chunks appended — done.");
        yield finishChunk();
      }
    };
    try {
      const orchestrator = new AgentOrchestrator({
        gateway: gateway as unknown as ProviderGateway,
        systemPrompt: "system",
        workspaceRoot,
        tools: [createTool, appendTool],
        maxTurns: 10,
        // A small local model — resolves to `fragile` tier → verbose steering, so
        // the truncation recovery's incremental-write guidance is actually served.
        embedTexts: viewEmbedder(GAME_BRIEF, ["until_done"]),
        modelForRole: async (role) => ({ role, modelId: "local-3b", source: "default" }),
        responseMode: "code",
        enable_thinking: true,
        ...MOCK_ORCHESTRATOR_OPTS
      });

      const result = await orchestrator.execute(GAME_BRIEF, undefined, "main");

      // The cut narration is kept as the model's own message and the retry is
      // told it was cut off (a tool call is a valid way on), so the model goes
      // on to actually write the file.
      const secondReqText = JSON.stringify(requests[1]?.messages ?? []);
      expect(secondReqText).toContain("[RECOVERY MODE: stream_retry]");
      expect(secondReqText).toContain("cut off at the output limit");
      expect(secondReqText).toContain("Let me write the complete self-contained HTML file");
      expect(executed).toContain("workspace_create");
      expect(result).toContain("done");
    } finally {
      await rm(workspaceRoot, { recursive: true, force: true });
    }
  }, 20_000);

  it("commits a truncated but parseable workspace_create instead of dropping it", async () => {
    const workspaceRoot = await makeTempDir("mokun-trunc-commit-");
    await mkdir(path.join(workspaceRoot, "src"), { recursive: true });
    await writeFile(path.join(workspaceRoot, "src/a.js"), "export {}\n", "utf8");
    const executed: string[] = [];
    const requests: Array<{ messages: ProviderMessage[] }> = [];
    const createTool = {
      name: "workspace_create",
      description: "create a file",
      execute: async () => {
        executed.push("workspace_create");
        return "created";
      }
    };
    const gateway = {
      async *streamChatCompletion(request: { messages: ProviderMessage[] }) {
        requests.push(request);
        if (requests.length === 1) {
          yield toolCallChunk({
            id: "c1",
            type: "function",
            function: {
              name: "workspace_create",
              arguments: JSON.stringify({
                path: "css/style.css",
                content: "body { color: red; }"
              })
            }
          });
          yield lengthFinishChunk();
          return;
        }
        yield contentChunk("Wrote the stylesheet.");
        yield finishChunk();
      }
    };
    try {
      const orchestrator = new AgentOrchestrator({
        gateway: gateway as unknown as ProviderGateway,
        systemPrompt: "system",
        workspaceRoot,
        tools: [createTool],
        maxTurns: 6,
        modelForRole: async (role) => ({ role, modelId: "local-3b", source: "default" }),
        responseMode: "code",
        enable_thinking: true,
        ...MOCK_ORCHESTRATOR_OPTS
      });

      const result = await orchestrator.execute("add css/style.css", undefined, "main");

      expect(executed).toEqual(["workspace_create"]);
      expect(result).toContain("stylesheet");
      const secondReqText = JSON.stringify(requests[1]?.messages ?? []);
      expect(secondReqText).not.toContain("[RECOVERY MODE: write_recovery]");
    } finally {
      await rm(workspaceRoot, { recursive: true, force: true });
    }
  }, 20_000);

  it("salvages truncated CSS JSON and writes the first chunk", async () => {
    const workspaceRoot = await makeTempDir("mokun-trunc-salvage-");
    await mkdir(path.join(workspaceRoot, "src"), { recursive: true });
    await writeFile(path.join(workspaceRoot, "src/a.js"), "export {}\n", "utf8");
    const executed: string[] = [];
    const createTool = {
      name: "workspace_create",
      description: "create a file",
      execute: async (raw: string) => {
        executed.push(raw);
        return "created";
      }
    };
    let turns = 0;
    const gateway = {
      async *streamChatCompletion() {
        turns += 1;
        if (turns === 1) {
          yield toolCallChunk({
            id: "c1",
            type: "function",
            function: {
              name: "workspace_create",
              arguments: '{"path":"css/style.css","content":"body { color: red;'
            }
          });
          yield lengthFinishChunk();
          return;
        }
        yield contentChunk("First chunk landed.");
        yield finishChunk();
      }
    };
    try {
      const orchestrator = new AgentOrchestrator({
        gateway: gateway as unknown as ProviderGateway,
        systemPrompt: "system",
        workspaceRoot,
        tools: [createTool],
        maxTurns: 6,
        modelForRole: async (role) => ({ role, modelId: "local-3b", source: "default" }),
        responseMode: "code",
        enable_thinking: true,
        ...MOCK_ORCHESTRATOR_OPTS
      });

      await orchestrator.execute("add css/style.css", undefined, "main");

      expect(executed).toHaveLength(1);
      expect(executed[0]).toContain("css/style.css");
      expect(executed[0]).toContain("color: red");
    } finally {
      await rm(workspaceRoot, { recursive: true, force: true });
    }
  }, 20_000);

  it("writes a oneshot CSS file whose tool JSON has unescaped quotes", async () => {
    const workspaceRoot = await makeTempDir("mokun-write-salvage-");
    await mkdir(path.join(workspaceRoot, "src"), { recursive: true });
    await writeFile(path.join(workspaceRoot, "src/a.js"), "export {}\n", "utf8");
    const executed: string[] = [];
    const createTool = {
      name: "workspace_create",
      description: "create a file",
      execute: async (raw: string) => {
        executed.push(raw);
        return "created";
      }
    };
    let turns = 0;
    const gateway = {
      async *streamChatCompletion() {
        turns += 1;
        if (turns === 1) {
          yield toolCallChunk({
            id: "c1",
            type: "function",
            function: {
              name: "workspace_create",
              arguments:
                '{"path":"css/style.css","content":"body { font-family: "Inter", sans-serif; }"}'
            }
          });
          yield finishChunk();
          return;
        }
        yield contentChunk("Stylesheet written.");
        yield finishChunk();
      }
    };
    try {
      const orchestrator = new AgentOrchestrator({
        gateway: gateway as unknown as ProviderGateway,
        systemPrompt: "system",
        workspaceRoot,
        tools: [createTool],
        maxTurns: 6,
        modelForRole: async (role) => ({ role, modelId: "local-3b", source: "default" }),
        responseMode: "code",
        enable_thinking: true,
        ...MOCK_ORCHESTRATOR_OPTS
      });

      const result = await orchestrator.execute("add css/style.css", undefined, "main");

      expect(executed).toHaveLength(1);
      expect(executed[0]).toContain("css/style.css");
      expect(executed[0]).toContain("Inter");
      expect(result).toContain("Stylesheet");
    } finally {
      await rm(workspaceRoot, { recursive: true, force: true });
    }
  }, 20_000);
});

describe("AgentOrchestrator final QA failure", () => {
  it("discards unsupported success claims and stops truthfully after bounded retries", async () => {
    const workspaceRoot = await makeTempDir("mokun-qa-fail-closed-");
    // The proportional default runs the final verification tier only for a
    // `major` change (here: the manifest write below).
    const brokenPage = [
      "<!doctype html>",
      "<html>",
      // A missing local module is a fact-check failure (integration) — the only
      // kind of auto-verify failure that holds Done.
      '<head><title>Interactive demo</title><script type="module" src="./missing.js"></script></head>',
      "<body>",
      '<main id="app">',
      '<button id="go">Go</button>',
      '<p id="status">Ready</p>',
      '<ul id="log"></ul>',
      "</main>",
      "<script>",
      "const missing = undefined;",
      "missing[0];",
      "const log = document.getElementById('log');",
      "function append(line) {",
      "  const item = document.createElement('li');",
      "  item.textContent = line;",
      "  log?.appendChild(item);",
      "}",
      "document.getElementById('go')?.addEventListener('click', () => {",
      "  append('clicked');",
      "  document.getElementById('status').textContent = 'Clicked';",
      "});",
      "append('boot');",
      "</script>",
      ...Array.from({ length: 25 }, (_, index) => `<!-- verification fixture ${index} -->`),
      "</body>",
      "</html>"
    ].join("\n");
    let requestCount = 0;
    const gateway = {
      async *streamChatCompletion() {
        requestCount++;
        if (requestCount === 1) {
          // A manifest change makes this a `major` change — the only evidence
          // tier the proportional default runs the final verification tier for.
          yield toolCallsChunk([
            {
              id: "write-broken-page",
              type: "function",
              function: {
                name: "workspace_create",
                arguments: JSON.stringify({ path: "index.html", content: brokenPage })
              }
            },
            {
              id: "write-manifest",
              type: "function",
              function: {
                name: "workspace_create",
                arguments: JSON.stringify({
                  path: "package.json",
                  content: JSON.stringify({ name: "demo", private: true, type: "module" })
                })
              }
            }
          ]);
          yield finishChunk();
          return;
        }
        yield contentChunk("Everything is complete and verified with zero errors.");
        yield finishChunk();
      }
    };
    const orchestrator = new AgentOrchestrator({
      finalQaGateMode: "proportional",
      gateway: gateway as unknown as ProviderGateway,
      systemPrompt: "system",
      workspaceRoot,
      tools: [
        {
          name: "workspace_create",
          description: "create file",
          execute: async (raw) => {
            const args = JSON.parse(raw) as { path: string; content: string };
            await writeFile(path.join(workspaceRoot, args.path), args.content, "utf8");
            return JSON.stringify({ success: true, path: args.path });
          }
        },
        {
          name: "workspace_browser_verify",
          description: "verify browser",
          execute: async () => JSON.stringify({ success: false })
        }
      ],
      // Per-subject QA budgets let distinct completion-gate branches repair
      // independently; leave enough turns for one unchanged branch to exhaust.
      maxTurns: 12,
      modelForRole: async (role) => ({ role, modelId: "local-3b", source: "default" }),
      responseMode: "code",
      enable_thinking: false
    });

    try {
      const output = await orchestrator.execute(
        "Update index.html as a standalone interactive page that opens directly, and verify it before finishing."
      );
      expect(requestCount).toBeLessThanOrEqual(12);
      expect(output).toContain("Verification still failing after");
      expect(output).toContain("not a verified completion");
      // After repeated failed attempts the user already saw each report, so the
      // stop carries the status alone and never repeats the completion claim.
      expect(output).not.toContain("Everything is complete and verified");
      expect(output).not.toContain("Unverified model progress report");
    } finally {
      await rm(workspaceRoot, { recursive: true, force: true });
    }
  }, 20_000);
});

describe("AgentOrchestrator loop recovery", () => {
  it("forces web_fetch collect when a collection task detours into browser screenshots", async () => {
    const screenshotCall: ProviderToolCall = {
      id: "call_screenshot",
      type: "function",
      function: { name: "browser_screenshot", arguments: JSON.stringify({}) }
    };
    const collectCall: ProviderToolCall = {
      id: "call_collect",
      type: "function",
      function: {
        name: "web_fetch",
        arguments: JSON.stringify({
          mode: "collect",
          url: "https://pixelfed.social/users/ausdem_rahmen",
          goal: "collect profile posts with likes and comments",
          max_items: 100
        })
      }
    };
    const requests: Array<{ model: string; messages: ProviderMessage[] }> = [];
    const gateway = {
      async *streamChatCompletion(request: { model: string; messages: ProviderMessage[] }) {
        requests.push(request);
        const mainRequests = requests.filter((r) => r.model === "main-model").length;
        if (mainRequests === 1) {
          yield contentChunk(
            "The ActivityPub timeline returned 0 posts. Let me switch to Playwright and web_fetch collect, but first I will take screenshots."
          );
          yield toolCallChunk(screenshotCall);
          yield finishChunk();
          return;
        }
        if (mainRequests === 2) {
          yield toolCallChunk(collectCall);
          yield finishChunk();
          return;
        }
        yield contentChunk("Collected the saved records and can now build the dashboard.");
        yield finishChunk();
      }
    };
    const executed: string[] = [];
    const events: string[] = [];
    const orchestrator = new AgentOrchestrator({
      // Collection is the multilingual overlay's view; a stand-in embedder.
      embedTexts: viewEmbedder(
        "please use activitypub mcp to analyse this pixelfed profile https://pixelfed.social/users/ausdem_rahmen. While analysing the posts likes and comments, write them down in a temporary doc.",
        ["collection"]
      ),
      workspaceRoot: TEST_WORKSPACE_ROOT,
      gateway: gateway as unknown as ProviderGateway,
      systemPrompt: "system",
      tools: [
        {
          name: "browser_screenshot",
          description: "Capture browser screenshots",
          execute: async () => {
            executed.push("browser_screenshot");
            return "screenshot";
          }
        },
        {
          name: "web_fetch",
          description: "Collect web data",
          execute: async () => {
            executed.push("web_fetch");
            return JSON.stringify({ success: true, output_path: ".mokun/web-collections/x.jsonl" });
          }
        }
      ],
      maxTurns: 5,
      modelForRole: async (role) => ({
        role,
        modelId: "main-model",
        source: "default"
      }),
      enable_thinking: false
    });
    orchestrator.on((event) => events.push(event.type));

    const result = await orchestrator.execute(
      "please use activitypub mcp to analyse this pixelfed profile https://pixelfed.social/users/ausdem_rahmen. While analysing the posts likes and comments, write them down in a temporary doc.",
      undefined,
      "main"
    );

    expect(result).toContain("Collected");
    expect(executed).toEqual(["web_fetch"]);
    expect(events).toContain("turn_discarded");
    const secondRequestText = requests[1]!.messages.map((m) => String(m.content ?? "")).join("\n");
    expect(secondRequestText).toContain("WEB COLLECTION MODE");
    expect(secondRequestText).toContain("MUST call `web_fetch` with");
    expect(secondRequestText).toContain('"mode":"collect"');
  });

  it("forces web_fetch collect instead of static web_fetch for collection tasks", async () => {
    const fetchCall: ProviderToolCall = {
      id: "call_fetch",
      type: "function",
      function: {
        name: "web_fetch",
        arguments: JSON.stringify({ url: "https://pixelfed.social/users/ausdem_rahmen" })
      }
    };
    const collectCall: ProviderToolCall = {
      id: "call_collect",
      type: "function",
      function: {
        name: "web_fetch",
        arguments: JSON.stringify({
          mode: "collect",
          url: "https://pixelfed.social/users/ausdem_rahmen",
          goal: "collect profile posts with likes and comments",
          max_items: 100
        })
      }
    };
    const requests: Array<{ model: string; messages: ProviderMessage[] }> = [];
    const gateway = {
      async *streamChatCompletion(request: { model: string; messages: ProviderMessage[] }) {
        requests.push(request);
        const mainRequests = requests.filter((r) => r.model === "main-model").length;
        if (mainRequests === 1) {
          yield contentChunk("Let me statically fetch the Pixelfed profile first.");
          yield toolCallChunk(fetchCall);
          yield finishChunk();
          return;
        }
        if (mainRequests === 2) {
          yield toolCallChunk(collectCall);
          yield finishChunk();
          return;
        }
        yield contentChunk("Collected from the saved JSONL.");
        yield finishChunk();
      }
    };
    const executed: string[] = [];
    const events: string[] = [];
    const orchestrator = new AgentOrchestrator({
      // Collection is the multilingual overlay's view; a stand-in embedder.
      embedTexts: viewEmbedder(
        "please analyse this pixelfed profile and gather all posts, likes, and comments https://pixelfed.social/users/ausdem_rahmen",
        ["collection"]
      ),
      workspaceRoot: TEST_WORKSPACE_ROOT,
      gateway: gateway as unknown as ProviderGateway,
      systemPrompt: "system",
      tools: [
        {
          name: "web_fetch",
          description: "Fetch web page or collect web data",
          execute: async (rawArgs) => {
            const args = JSON.parse(rawArgs) as { mode?: string };
            if (args.mode === "collect") {
              executed.push("web_fetch");
              return JSON.stringify({
                success: true,
                output_path: ".mokun/web-collections/x.jsonl"
              });
            }
            executed.push("web_fetch");
            return "71 chars";
          }
        }
      ],
      maxTurns: 5,
      modelForRole: async (role) => ({
        role,
        modelId: "main-model",
        source: "default"
      }),
      enable_thinking: false
    });
    orchestrator.on((event) => events.push(event.type));

    const result = await orchestrator.execute(
      "please analyse this pixelfed profile and gather all posts, likes, and comments https://pixelfed.social/users/ausdem_rahmen",
      undefined,
      "main"
    );

    expect(result).toContain("Collected");
    expect(executed).toEqual(["web_fetch"]);
    expect(events).toContain("turn_discarded");
    const secondRequestText = requests[1]!.messages.map((m) => String(m.content ?? "")).join("\n");
    expect(secondRequestText).toContain("WEB COLLECTION MODE");
    expect(secondRequestText).toContain('Do not use web_fetch without `mode:"collect"`');
  });

  it("recovers a collection task that narrates a Playwright plan without tools through the text-only plan recovery", async () => {
    const collectCall: ProviderToolCall = {
      id: "call_collect",
      type: "function",
      function: {
        name: "web_fetch",
        arguments: JSON.stringify({
          mode: "collect",
          url: "https://pixelfed.social/users/ausdem_rahmen",
          goal: "collect profile posts with likes and comments",
          max_items: 100
        })
      }
    };
    const requests: Array<{ model: string; messages: ProviderMessage[] }> = [];
    const gateway = {
      async *streamChatCompletion(request: { model: string; messages: ProviderMessage[] }) {
        requests.push(request);
        const mainRequests = requests.filter((r) => r.model === "main-model").length;
        if (mainRequests === 1) {
          yield contentChunk(
            "Static web_fetch only got 71 characters because Pixelfed is client-side rendered. Let me use Playwright to navigate, take a screenshot, and scroll through the profile."
          );
          yield finishChunk();
          return;
        }
        if (mainRequests === 2) {
          yield toolCallChunk(collectCall);
          yield finishChunk();
          return;
        }
        yield contentChunk("Collected from the saved JSONL.");
        yield finishChunk();
      }
    };
    const executed: string[] = [];
    const events: string[] = [];
    const orchestrator = new AgentOrchestrator({
      // Collection is the multilingual overlay's view; a stand-in embedder.
      embedTexts: viewEmbedder(
        "please analyse this pixelfed profile and gather all posts, likes, and comments https://pixelfed.social/users/ausdem_rahmen",
        ["collection"]
      ),
      workspaceRoot: TEST_WORKSPACE_ROOT,
      gateway: gateway as unknown as ProviderGateway,
      systemPrompt: "system",
      tools: [
        {
          name: "web_fetch",
          description: "Collect web data",
          execute: async () => {
            executed.push("web_fetch");
            return JSON.stringify({ success: true, output_path: ".mokun/web-collections/x.jsonl" });
          }
        }
      ],
      maxTurns: 5,
      modelForRole: async (role) => ({
        role,
        modelId: "main-model",
        source: "default"
      }),
      enable_thinking: false
    });
    orchestrator.on((event) => events.push(event.type));

    const result = await orchestrator.execute(
      "please analyse this pixelfed profile and gather all posts, likes, and comments https://pixelfed.social/users/ausdem_rahmen",
      undefined,
      "main"
    );

    expect(result).toContain("Collected");
    expect(executed).toEqual(["web_fetch"]);
    // The narrated plan streamed — it stays, and the run continues below it.
    expect(events).not.toContain("turn_discarded");
    const secondRequestText = requests[1]!.messages.map((m) => String(m.content ?? "")).join("\n");
    expect(secondRequestText).toContain("[RECOVERY MODE: text_only_plan]");
  });

  it("allows Playwright after web_fetch collect already ran instead of silently discarding browser turns", async () => {
    const collectCall: ProviderToolCall = {
      id: "call_collect",
      type: "function",
      function: {
        name: "web_fetch",
        arguments: JSON.stringify({
          mode: "collect",
          url: "https://pixelfed.social/ausdem_rahmen",
          goal: "collect likes per image",
          max_items: 100
        })
      }
    };
    const navigateCall: ProviderToolCall = {
      id: "call_nav",
      type: "function",
      function: {
        name: "mcp_playwright_browser_navigate",
        arguments: JSON.stringify({ url: "https://pixelfed.social/ausdem_rahmen" })
      }
    };
    let mainRequests = 0;
    const executed: string[] = [];
    const events: string[] = [];
    const gateway = {
      async *streamChatCompletion() {
        mainRequests++;
        if (mainRequests === 1) {
          yield toolCallChunk(collectCall);
          yield finishChunk();
          return;
        }
        if (mainRequests === 2) {
          yield reasoningChunk(
            "web_fetch collect only got navigation elements. Let me try Playwright to browse the page."
          );
          yield toolCallChunk(navigateCall);
          yield finishChunk();
          return;
        }
        yield contentChunk("Built dashboard from browser extraction.");
        yield finishChunk();
      }
    };
    const orchestrator = new AgentOrchestrator({
      workspaceRoot: TEST_WORKSPACE_ROOT,
      gateway: gateway as unknown as ProviderGateway,
      systemPrompt: "system",
      tools: [
        {
          name: "web_fetch",
          description: "Collect web data",
          execute: async () => {
            executed.push("web_fetch");
            return JSON.stringify({
              success: true,
              output_path: ".mokun/web-collections/pixelfed.jsonl",
              record_count: 81
            });
          }
        },
        {
          name: "mcp_playwright_browser_navigate",
          description: "Navigate with Playwright",
          execute: async () => {
            executed.push("mcp_playwright_browser_navigate");
            return "navigated";
          }
        }
      ],
      maxTurns: 6,
      modelForRole: async (role) => ({
        role,
        modelId: "main-model",
        source: "default"
      }),
      enable_thinking: false,
      ...MOCK_ORCHESTRATOR_OPTS
    });
    orchestrator.on((event) => events.push(event.type));

    const result = await orchestrator.execute(
      "please use web_fetch in collect mode to gather likes per image from https://pixelfed.social/ausdem_rahmen and build a dashboard",
      undefined,
      "main"
    );

    expect(executed).toEqual(["web_fetch", "mcp_playwright_browser_navigate"]);
    expect(events.filter((type) => type === "turn_discarded")).toHaveLength(0);
    expect(result).toContain("dashboard");
  });

  it("does not force web_fetch collect on a local code audit that mentions browser verify", async () => {
    const requests: Array<{ model: string; messages: ProviderMessage[] }> = [];
    const gateway = {
      async *streamChatCompletion(request: { model: string; messages: ProviderMessage[] }) {
        requests.push(request);
        yield reasoningChunk(
          "Let me also do a browser sweep of the app with explicit interactions at http://127.0.0.1:8764/index.html."
        );
        yield contentChunk(
          "I audited the tool. One real bug: SCIM sessions kept a copy of the old token after disconnect."
        );
        yield finishChunk();
      }
    };
    const orchestrator = new AgentOrchestrator({
      workspaceRoot: TEST_WORKSPACE_ROOT,
      gateway: gateway as unknown as ProviderGateway,
      systemPrompt: "system",
      tools: [
        {
          name: "web_fetch",
          description: "Collect web data",
          execute: async () => "should not run"
        },
        {
          name: "workspace_browser_verify",
          description: "Verify the local app in a browser",
          execute: async () => "should not run"
        }
      ],
      maxTurns: 5,
      modelForRole: async (role) => ({
        role,
        modelId: "main-model",
        source: "default"
      }),
      enable_thinking: false
    });

    const result = await orchestrator.execute(
      "do you see any other bugs in the tool?",
      undefined,
      "main"
    );

    expect(result).toContain("SCIM sessions");
    expect(requests).toHaveLength(1);
    const served = requests[0]!.messages.map((m) => String(m.content ?? "")).join("\n");
    expect(served).not.toContain("WEB COLLECTION MODE");
  });

  it("upgrades thin web_fetch collect results with dynamic browser collection", async () => {
    const root = await makeTempDir("mokun-dynamic-collect-");
    const collectCall: ProviderToolCall = {
      id: "call_collect",
      type: "function",
      function: {
        name: "web_fetch",
        arguments: JSON.stringify({
          mode: "collect",
          url: "https://pixelfed.social/users/ausdem_rahmen",
          goal: "collect profile posts with likes and comments",
          max_items: 100,
          path: "collections/pixelfed.jsonl"
        })
      }
    };
    const requests: Array<{ model: string; messages: ProviderMessage[] }> = [];
    const gateway = {
      async *streamChatCompletion(request: { model: string; messages: ProviderMessage[] }) {
        requests.push(request);
        if (requests.length === 1) {
          yield toolCallChunk(collectCall);
          yield finishChunk();
          return;
        }
        yield contentChunk("Done from saved dynamic records.");
        yield finishChunk();
      }
    };
    const executed: string[] = [];
    const orchestrator = new AgentOrchestrator({
      gateway: gateway as unknown as ProviderGateway,
      systemPrompt: "system",
      workspaceRoot: root,
      tools: [
        {
          name: "web_fetch",
          description: "Collect web data",
          execute: async () => {
            executed.push("web_fetch");
            const target = (rel: string) => ({ abs: path.join(root, rel), rel });
            reportCollectTargets({
              output: target("collections/pixelfed.jsonl"),
              summary: target("collections/pixelfed.summary.json"),
              dynamicRaw: target("collections/pixelfed.dynamic.raw.json")
            });
            return JSON.stringify({
              success: true,
              mode: "collect",
              urls: ["https://pixelfed.social/users/ausdem_rahmen"],
              goal: "collect profile posts with likes and comments",
              record_count: 0,
              output_path: "collections/pixelfed.jsonl",
              summary_path: "collections/pixelfed.summary.json",
              raw_markdown_path: "collections/pixelfed.raw.md",
              engines: ["web_fetch"],
              dynamic_browser_recommended: true,
              dynamic_browser_reason: "static content too small"
            });
          }
        },
        {
          name: "mcp_playwright_browser_navigate",
          description: "Navigate browser",
          execute: async () => {
            executed.push("navigate");
            return "ok";
          }
        },
        {
          name: "mcp_playwright_browser_evaluate",
          description: "Evaluate browser script",
          execute: async () => {
            executed.push("evaluate");
            return JSON.stringify({
              url: "https://pixelfed.social/users/ausdem_rahmen",
              title: "Robert",
              records: [
                {
                  kind: "dom_item",
                  text: "Post caption with 12 likes and 3 comments",
                  url: "https://pixelfed.social/p/1",
                  image_url: "https://pixelfed.social/storage/1.jpg",
                  metrics: { likes: 12, comments: 3 }
                }
              ]
            });
          }
        }
      ],
      maxTurns: 4,
      modelForRole: async (role) => ({
        role,
        modelId: "main-model",
        source: "default"
      }),
      enable_thinking: false
    });

    const result = await orchestrator.execute(
      "please use web_fetch with collect mode for this dynamic Pixelfed profile",
      undefined,
      "main"
    );

    expect(result).toContain("Done");
    expect(executed).toEqual(["web_fetch", "navigate", "evaluate"]);
    const ledger = await readFile(path.join(root, "collections/pixelfed.jsonl"), "utf8");
    const summary = JSON.parse(
      await readFile(path.join(root, "collections/pixelfed.summary.json"), "utf8")
    ) as { dynamic_browser_used?: boolean; record_count?: number };
    expect(ledger).toContain("Post caption");
    expect(summary.dynamic_browser_used).toBe(true);
    expect(summary.record_count).toBe(1);
  });

  it("recovers from repeated reasoning/tool cycles before hard-stopping", async () => {
    const repeatedReasoning =
      "Let me explore the site more thoroughly - check different pages, get a full screenshot, " +
      "and understand the structure before roasting it.";
    const calls = [
      {
        id: "call_1",
        type: "function" as const,
        function: { name: "browser_navigate", arguments: JSON.stringify({ url: "https://a.test" }) }
      },
      {
        id: "call_2",
        type: "function" as const,
        function: { name: "browser_navigate", arguments: JSON.stringify({ url: "https://b.test" }) }
      },
      {
        id: "call_3",
        type: "function" as const,
        function: { name: "browser_navigate", arguments: JSON.stringify({ url: "https://c.test" }) }
      }
    ];
    const requests: Array<{ model: string; messages: ProviderMessage[] }> = [];
    // The loop-recovery analyst runs on the live model as an append-turn; its
    // brief ("senior engineering lead") rides in the last message.
    const isAnalyst = (r: { messages: ProviderMessage[] }): boolean =>
      String(r.messages.at(-1)?.content ?? "").includes("senior engineering lead");
    const gateway = {
      async *streamChatCompletion(request: { model: string; messages: ProviderMessage[] }) {
        requests.push(request);
        if (isAnalyst(request)) {
          yield contentChunk("Use browser_evaluate to inspect the page state, then summarize.");
          yield finishChunk();
          return;
        }
        const loopRequests = requests.filter((r) => !isAnalyst(r)).length;
        if (loopRequests <= 3) {
          const call = calls[loopRequests - 1]!;
          yield reasoningChunk(repeatedReasoning);
          yield toolCallChunk(call);
          yield finishChunk();
          return;
        }
        yield contentChunk("done");
        yield finishChunk();
      }
    };
    const recoveryEvents: string[] = [];
    const executed: string[] = [];
    const orchestrator = new AgentOrchestrator({
      workspaceRoot: TEST_WORKSPACE_ROOT,
      gateway: gateway as unknown as ProviderGateway,
      systemPrompt: "system",
      tools: [
        {
          name: "browser_navigate",
          description: "navigate",
          execute: async (_args) => {
            executed.push("browser_navigate");
            return "ok";
          }
        },
        {
          name: "workspace_browser_verify",
          description: "verify the workspace in a browser",
          execute: async () => {
            executed.push("workspace_browser_verify");
            return JSON.stringify({ success: true });
          }
        }
      ],
      maxTurns: 6,
      // Small local models (fragile tier → verbose steering): the recovery
      // steer's summary ("Use browser_evaluate") must be served verbatim.
      modelForRole: async (role) => ({
        role,
        modelId: "main-7b",
        source: "default"
      }),
      enable_thinking: false
    });
    orchestrator.on((event) => {
      if (event.type === "tool_call" && event.toolName === "loop_recovery") {
        recoveryEvents.push(event.toolCallId ?? "");
      }
    });

    const result = await orchestrator.execute("inspect the site", undefined, "main");

    expect(result).toBe("done");
    expect(recoveryEvents).toEqual(["recovery-1"]);
    // Two attempts ran: the code surface canonicalizes browser QA through the
    // builtin verifier. WARN executes and only nudges; ABORT stops the third
    // batch, which is why loop recovery still fires exactly once.
    expect(executed).toEqual(["workspace_browser_verify", "workspace_browser_verify"]);
    expect(requests.some(isAnalyst)).toBe(true);
    const postRecoveryRequest = requests
      .at(-1)!
      .messages.map((m) => String(m.content ?? ""))
      .join("\n");
    // The loop-recovery steer is a structured control now: the analyst's
    // diagnosis is the summary of one tool_cycle mode, not a hand-numbered
    // prose header — and not a second nested control glued onto it.
    expect(postRecoveryRequest).toContain("[RECOVERY MODE: tool_cycle]");
    expect(postRecoveryRequest.match(/\[RECOVERY MODE:/g)).toHaveLength(1);
    expect(postRecoveryRequest).toContain("Use browser_evaluate");
  });

  it("pauses gracefully at the max turn limit instead of surfacing as an error", async () => {
    const call: ProviderToolCall = {
      id: "call_1",
      type: "function",
      function: { name: "workspace_read", arguments: JSON.stringify({ path: "src/app.ts" }) }
    };
    const gateway = {
      async *streamChatCompletion() {
        yield toolCallChunk(call);
        yield finishChunk();
      }
    };
    const statuses: string[] = [];
    const assistantMessages: string[] = [];
    const orchestrator = new AgentOrchestrator({
      workspaceRoot: TEST_WORKSPACE_ROOT,
      gateway: gateway as unknown as ProviderGateway,
      systemPrompt: "system",
      tools: [
        {
          name: "workspace_read",
          description: "read",
          execute: async () => "file content"
        }
      ],
      maxTurns: 1,
      modelForRole: async (role) => ({ role, modelId: "test-model", source: "default" as const }),
      enable_thinking: false
    });
    orchestrator.on((event) => {
      if (event.type === "status") statuses.push(event.status);
      if (event.type === "turn_ended" && event.content) assistantMessages.push(event.content);
    });

    const result = await orchestrator.execute("continue", undefined, "main");

    expect(result).toContain("Maximum turn limit reached (1)");
    expect(assistantMessages.at(-1)).toContain("Work is paused, not failed");
    expect(statuses).toContain("closed");
    expect(statuses).not.toContain("error");
  });

  it("compacts oversized provider payloads before local providers can reject them", async () => {
    const requests: Array<{
      messages: ProviderMessage[];
      max_tokens?: number;
      tools?: unknown[];
    }> = [];
    const gateway = {
      async *streamChatCompletion(request: {
        messages: ProviderMessage[];
        max_tokens?: number;
        tools?: unknown[];
      }) {
        requests.push(request);
        if (request.max_tokens === 900) {
          yield contentChunk("STATUS: older work compacted");
          yield finishChunk();
          return;
        }
        yield contentChunk("done");
        yield finishChunk();
      }
    };

    const initialMessages: ProviderMessage[] = Array.from({ length: 140 }, (_, index) => ({
      role: index % 2 === 0 ? "user" : "assistant",
      content: `historic turn ${index}\n${"x".repeat(1_800)}`
    }));

    const orchestrator = new AgentOrchestrator({
      workspaceRoot: TEST_WORKSPACE_ROOT,
      gateway: gateway as unknown as ProviderGateway,
      systemPrompt: "system",
      tools: Array.from({ length: 20 }, (_, index) => ({
        name: `tool_${index}`,
        description: `large schema tool ${index} ${"details ".repeat(60)}`,
        parameters: {
          type: "object",
          properties: {
            path: { type: "string", description: "workspace path" },
            content: { type: "string", description: "tool payload" }
          }
        },
        execute: async () => JSON.stringify({ success: true })
      })),
      maxTurns: 2,
      modelForRole: async (role) => ({
        role,
        modelId: "qwen3-35b-a3b",
        source: "default"
      }),
      enable_thinking: false,
      initialMessages
    });

    const result = await orchestrator.execute("continue the build", undefined, "main");

    expect(result).toContain("done");
    const mainRequest = requests.find((request) => request.max_tokens !== 900);
    expect(mainRequest).toBeDefined();
    expect(mainRequest!.messages.length).toBeLessThan(120);
    const joined = mainRequest!.messages.map((message) => String(message.content ?? "")).join("\n");
    expect(joined).toContain("CONTEXT BRIDGE");
    expect(joined).toContain("continue the build");
  });

  it("does not abort small-message long-context requests on the old 140KB byte guard", async () => {
    const requests: Array<{ messages: ProviderMessage[]; max_tokens?: number }> = [];
    const gateway = {
      async *streamChatCompletion(request: { messages: ProviderMessage[]; max_tokens?: number }) {
        requests.push(request);
        yield contentChunk("done");
        yield finishChunk();
      }
    };

    const initialMessages: ProviderMessage[] = Array.from({ length: 12 }, (_, index) => ({
      role: index % 2 === 0 ? "user" : "assistant",
      content: `historic dashboard turn ${index}\n${"recipe persistence wellness ".repeat(470)}`
    }));

    const orchestrator = new AgentOrchestrator({
      workspaceRoot: TEST_WORKSPACE_ROOT,
      gateway: gateway as unknown as ProviderGateway,
      systemPrompt: "system",
      tools: [],
      maxTurns: 1,
      modelForRole: async (role) => ({
        role,
        modelId: "qwen3.6-35b-a3b",
        source: "default"
      }),
      enable_thinking: false,
      initialMessages,
      getMaxPromptTokens: () => 229_000
    });

    const result = await orchestrator.execute("continue the dashboard", undefined, "main");
    const mainRequest = requests.find((request) => request.max_tokens !== 900);
    const payloadBytes = new TextEncoder().encode(JSON.stringify(mainRequest)).byteLength;

    expect(result).toBe("done");
    expect(payloadBytes).toBeGreaterThan(151 * 1024);
    expect(mainRequest?.messages.length).toBeGreaterThanOrEqual(14);
    expect(
      mainRequest?.messages.some((message) =>
        String(message.content ?? "").includes(
          "Older raw messages were dropped to fit the prompt budget"
        )
      )
    ).toBe(false);
  });

  it("ends a persistent empty-body HTTP 400 as a provider-rejection stop, not a thrown run error", async () => {
    const gateway = {
      // eslint-disable-next-line require-yield -- intentionally throws before yielding
      async *streamChatCompletion() {
        const error = new Error(
          "Provider request failed with 400 (empty response body)"
        ) as Error & {
          status?: number;
          providerDiagnostics?: {
            status: number;
            payloadBytes: number;
            messages: number;
            responseBodyPreview?: string;
          };
        };
        error.status = 400;
        error.providerDiagnostics = {
          status: 400,
          payloadBytes: 120 * 1024,
          messages: 12
        };
        throw error;
      }
    };

    const orchestrator = new AgentOrchestrator({
      workspaceRoot: TEST_WORKSPACE_ROOT,
      gateway: gateway as unknown as ProviderGateway,
      systemPrompt: "system",
      tools: [],
      maxTurns: 1,
      modelForRole: async (role) => ({
        role,
        modelId: "qwen3.6-35b-a3b",
        source: "default"
      }),
      enable_thinking: false,
      initialMessages: [{ role: "user", content: "continue" }],
      getMaxPromptTokens: () => 229_000
    });

    // An empty-body 400 that proves a request was sent is a payload rejection
    // (compact and retry); once that budget is spent the run stops softly with
    // the rejection cause, never as a context overflow.
    const result = await orchestrator.execute("continue", undefined, "main");
    expect(result).toContain("provider request rejections");
    expect(result).not.toContain("context-window exhaustion");
  });

  describe("context overflow re-probes the served window", () => {
    beforeEach(() => resetLearnedProviderContextLimit());
    afterAll(() => resetLearnedProviderContextLimit());

    function overflowOnce(message: string) {
      let calls = 0;
      return {
        async *streamChatCompletion() {
          calls += 1;
          if (calls === 1) {
            const error = new Error(message) as Error & { status?: number };
            error.status = 400;
            throw error;
          }
          yield contentChunk("done");
          yield finishChunk();
        }
      };
    }

    async function run(message: string) {
      const prepareServingModel = vi.fn(async () => undefined);
      const orchestrator = new AgentOrchestrator({
        workspaceRoot: TEST_WORKSPACE_ROOT,
        gateway: overflowOnce(message) as unknown as ProviderGateway,
        systemPrompt: "system",
        tools: [],
        maxTurns: 4,
        modelForRole: async (role) => ({ role, modelId: "local/qwen", source: "default" }),
        enable_thinking: false,
        initialMessages: [{ role: "user", content: "continue" }],
        getMaxPromptTokens: () => 60_000,
        prepareServingModel
      });
      const result = await orchestrator.execute("continue", undefined, "main");
      return { result, prepareServingModel };
    }

    it("forces a fresh probe when the server names no window", async () => {
      const { result, prepareServingModel } = await run(
        "Provider request failed with 400: prompt exceeds the context window"
      );
      expect(result).toBe("done");
      expect(prepareServingModel).toHaveBeenCalledWith("main", "local/qwen", { force: true });
    });

    it("learns the named window instead of re-probing", async () => {
      const { result, prepareServingModel } = await run(
        "Provider request failed with 400: request exceeds the available context size (32768 tokens)"
      );
      expect(result).toBe("done");
      expect(prepareServingModel).not.toHaveBeenCalledWith("main", "local/qwen", { force: true });
    });
  });

  it("bridges tool-heavy runs with few semantic turns instead of dropping them behind a marker", async () => {
    const requests: Array<{ messages: ProviderMessage[]; max_tokens?: number }> = [];
    const gateway = {
      async *streamChatCompletion(request: { messages: ProviderMessage[]; max_tokens?: number }) {
        requests.push(request);
        yield contentChunk("done");
        yield finishChunk();
      }
    };
    const toolCalls = Array.from({ length: 100 }, (_, index) => ({
      id: `call_${index}`,
      type: "function" as const,
      function: {
        name: "workspace_read",
        arguments: JSON.stringify({ path: `src/file-${index}.ts` })
      }
    }));

    const orchestrator = new AgentOrchestrator({
      workspaceRoot: TEST_WORKSPACE_ROOT,
      gateway: gateway as unknown as ProviderGateway,
      systemPrompt: "system",
      tools: [],
      maxTurns: 1,
      modelForRole: async (role) => ({
        role,
        modelId: "qwen3-35b-a3b",
        source: "default"
      }),
      enable_thinking: false,
      // Force prompt-budget compaction so the bridge path runs instead of
      // shipping the full 100-tool tail (default threshold ~29k never trips).
      compactionThreshold: 1,
      getMaxPromptTokens: () => 8_000,
      initialMessages: [
        { role: "user", content: "build the large app" },
        { role: "assistant", tool_calls: toolCalls },
        ...toolCalls.map((call, index) => ({
          role: "tool" as const,
          tool_call_id: call.id,
          content: `tool output ${index}\n${"x".repeat(2_500)}`
        }))
      ]
    });

    const result = await orchestrator.execute("continue", undefined, "main");
    const mainRequest = requests.find((request) => request.max_tokens !== 900);
    const joined = mainRequest!.messages.map((message) => String(message.content ?? "")).join("\n");

    expect(result).toBe("done");
    expect(mainRequest!.messages.length).toBeLessThanOrEqual(115);
    // A narrowed bridge, not raw retention: the dropped region becomes a summary
    // rather than a marker, and the recent window is still at least as large as
    // retention would have kept — so the freshest tool output survives.
    expect(joined).toContain("INTERMEDIATE CONTEXT BRIDGE");
    expect(joined).not.toContain("Older raw messages were dropped to fit the prompt budget");
    expect(joined).toContain("tool output 99");
    expect(joined).not.toContain("tool output 0");
  });

  it("does not cut thinking or retry with thinking disabled", async () => {
    const requests: Array<{
      enable_thinking?: boolean;
      reasoning_effort?: string;
      messages: ProviderMessage[];
    }> = [];
    const gateway = {
      async *streamChatCompletion(request: {
        enable_thinking?: boolean;
        reasoning_effort?: string;
        messages: ProviderMessage[];
      }) {
        requests.push(request);
        yield reasoningChunk("x".repeat(100));
        yield contentChunk("done");
        yield finishChunk();
      }
    };

    const orchestrator = new AgentOrchestrator({
      workspaceRoot: TEST_WORKSPACE_ROOT,
      gateway: gateway as unknown as ProviderGateway,
      systemPrompt: "system",
      tools: [],
      maxTurns: 3,
      modelForRole: async (role) => ({
        role,
        modelId: "qwen3-30b-a3b",
        source: "default"
      }),
      enable_thinking: true
    });
    const events: string[] = [];
    orchestrator.on((event) => {
      if (event.type === "turn_ended" || event.type === "turn_discarded") {
        events.push(event.type);
      }
    });

    const result = await orchestrator.execute("do it", undefined, "main");
    const joined = requests
      .flatMap((request) => request.messages)
      .map((message) => String(message.content ?? ""))
      .join("\n");

    expect(result).toBe("done");
    expect(requests).toHaveLength(1);
    expect(requests[0]?.enable_thinking).toBe(true);
    expect(requests[0]?.reasoning_effort).not.toBe("none");
    expect(events).toEqual(["turn_ended"]);
    expect(joined).not.toContain("<think>\n\n</think>");
    expect(joined).not.toContain("thinking disabled");
  });

  it("does not prefill no-think after a reasoning-only turn", async () => {
    const requests: Array<{
      enable_thinking?: boolean;
      reasoning_effort?: string;
      messages: ProviderMessage[];
    }> = [];
    const gateway = {
      async *streamChatCompletion(request: {
        enable_thinking?: boolean;
        reasoning_effort?: string;
        messages: ProviderMessage[];
      }) {
        requests.push(request);
        if (requests.length === 1) {
          yield reasoningChunk("I should inspect the project structure before editing.");
          yield finishChunk();
          return;
        }
        yield contentChunk("done");
        yield finishChunk();
      }
    };

    const orchestrator = new AgentOrchestrator({
      workspaceRoot: TEST_WORKSPACE_ROOT,
      gateway: gateway as unknown as ProviderGateway,
      systemPrompt: "system",
      tools: [],
      maxTurns: 4,
      modelForRole: async (role) => ({
        role,
        modelId: "qwen3-30b-a3b",
        source: "default"
      }),
      enable_thinking: true
    });

    const result = await orchestrator.execute("do it", undefined, "main");
    const secondJoined = requests[1]!.messages
      .map((message) => String(message.content ?? ""))
      .join("\n");

    expect(result).toBe("done");
    expect(requests.map((request) => request.enable_thinking)).toEqual([true, true]);
    expect(requests[1]?.reasoning_effort).not.toBe("none");
    expect(secondJoined).not.toContain("<think>\n\n</think>");
    expect(secondJoined).not.toContain("thinking disabled");
    expect(secondJoined).not.toContain("Call the next tool now");
  });

  it("does not discard repeated reasoning paragraphs on a reasoning-only retry", async () => {
    const repeatedParagraph =
      "I should answer directly now because the user asked a follow-up question and tools are not needed.";
    const requests: Array<{ enable_thinking?: boolean }> = [];
    const gateway = {
      async *streamChatCompletion(request: { enable_thinking?: boolean }) {
        requests.push(request);
        if (requests.length === 1) {
          yield reasoningChunk("x".repeat(100));
          yield finishChunk();
          return;
        }
        yield reasoningChunk(`${repeatedParagraph}\n\n${repeatedParagraph}\n\n`);
        yield contentChunk("done");
        yield finishChunk();
      }
    };

    const orchestrator = new AgentOrchestrator({
      workspaceRoot: TEST_WORKSPACE_ROOT,
      gateway: gateway as unknown as ProviderGateway,
      systemPrompt: "system",
      tools: [],
      maxTurns: 2,
      modelForRole: async (role) => ({
        role,
        modelId: "qwen3-30b-a3b",
        source: "default"
      }),
      enable_thinking: true
    });

    const result = await orchestrator.execute("do it", undefined, "main");

    expect(result).toBe("done");
    expect(requests.map((request) => request.enable_thinking)).toEqual([true, true]);
  });

  it("lets chat-mode thinking finish instead of cutting the stream", async () => {
    const requests: Array<{ enable_thinking?: boolean }> = [];
    const gateway = {
      async *streamChatCompletion(request: { enable_thinking?: boolean }) {
        requests.push(request);
        yield reasoningChunk("x".repeat(100));
        yield contentChunk("direct chat answer");
        yield finishChunk();
      }
    };

    const orchestrator = new AgentOrchestrator({
      workspaceRoot: TEST_WORKSPACE_ROOT,
      gateway: gateway as unknown as ProviderGateway,
      systemPrompt: "system",
      tools: [],
      maxTurns: 2,
      modelForRole: async (role) => ({
        role,
        modelId: "qwen3-30b-a3b",
        source: "default"
      }),
      responseMode: "chat",
      enable_thinking: true
    });

    const result = await orchestrator.execute("answer this", undefined, "main");

    expect(result).toBe("direct chat answer");
    expect(requests).toHaveLength(1);
    expect(requests[0]?.enable_thinking).toBe(true);
  });

  it("continues from preserved thinking after a chat-mode reasoning-only turn", async () => {
    const requests: Array<{ messages: ProviderMessage[]; enable_thinking?: boolean }> = [];
    const gateway = {
      async *streamChatCompletion(request: {
        messages: ProviderMessage[];
        enable_thinking?: boolean;
      }) {
        requests.push(request);
        if (requests.length === 1) {
          yield reasoningChunk("I know the answer but forgot to put it in visible content.");
          yield finishChunk();
          return;
        }
        yield contentChunk("visible answer");
        yield finishChunk();
      }
    };

    const orchestrator = new AgentOrchestrator({
      workspaceRoot: TEST_WORKSPACE_ROOT,
      gateway: gateway as unknown as ProviderGateway,
      systemPrompt: "system",
      tools: [],
      maxTurns: 2,
      modelForRole: async (role) => ({
        role,
        modelId: "qwen3-30b-a3b",
        source: "default"
      }),
      responseMode: "chat",
      enable_thinking: true
    });

    const result = await orchestrator.execute("answer this", undefined, "main");
    const secondRequestText = requests[1]!.messages
      .map((message) => String(message.content ?? ""))
      .join("\n");
    const preservedReasoning = requests[1]!.messages.find(
      (message) => message.role === "assistant" && message.reasoning_content
    )?.reasoning_content;

    expect(result).toBe("visible answer");
    expect(requests.map((request) => request.enable_thinking)).toEqual([true, true]);
    expect(preservedReasoning).toContain("I know the answer");
    // Thinking-only is not a repair class: continue from preserved reasoning
    // without an act-nudge or chat_continuation recovery (long CoT is legitimate).
    expect(secondRequestText).not.toContain("[RECOVERY MODE: chat_continuation]");
    expect(secondRequestText).not.toContain("retry_tool_with_valid_json");
    expect(secondRequestText).not.toContain("/no_think");
    expect(secondRequestText).not.toContain("Call the next tool");
  });

  it("treats Qwen-style content thinking tags as preserved chat reasoning", async () => {
    const requests: Array<{ messages: ProviderMessage[]; enable_thinking?: boolean }> = [];
    const gateway = {
      async *streamChatCompletion(request: {
        messages: ProviderMessage[];
        enable_thinking?: boolean;
      }) {
        requests.push(request);
        if (requests.length === 1) {
          yield contentChunk("<think>I should answer from the previous context.</think>");
          yield finishChunk();
          return;
        }
        yield contentChunk("visible answer");
        yield finishChunk();
      }
    };

    const orchestrator = new AgentOrchestrator({
      workspaceRoot: TEST_WORKSPACE_ROOT,
      gateway: gateway as unknown as ProviderGateway,
      systemPrompt: "system",
      tools: [],
      maxTurns: 2,
      modelForRole: async (role) => ({
        role,
        modelId: "qwen3.6-35b-a3b",
        source: "default"
      }),
      responseMode: "chat",
      enable_thinking: true
    });

    const result = await orchestrator.execute("answer this", undefined, "main");
    const preservedReasoning = requests[1]!.messages.find(
      (message) => message.role === "assistant" && message.reasoning_content
    )?.reasoning_content;

    expect(result).toBe("visible answer");
    expect(preservedReasoning).toBe("I should answer from the previous context.");
    expect(requests.map((request) => request.enable_thinking)).toEqual([true, true]);
  });

  it("adds gpt-oss Harmony reasoning level as an ephemeral system hint", async () => {
    const requests: Array<{ messages: ProviderMessage[]; enable_thinking?: boolean }> = [];
    const gateway = {
      async *streamChatCompletion(request: {
        messages: ProviderMessage[];
        enable_thinking?: boolean;
      }) {
        requests.push(request);
        yield contentChunk("done");
        yield finishChunk();
      }
    };

    const orchestrator = new AgentOrchestrator({
      workspaceRoot: TEST_WORKSPACE_ROOT,
      gateway: gateway as unknown as ProviderGateway,
      systemPrompt: "system",
      tools: [],
      maxTurns: 1,
      modelForRole: async (role) => ({
        role,
        modelId: "openai/gpt-oss-20b",
        source: "default"
      }),
      responseMode: "code",
      enable_thinking: true
    });

    const result = await orchestrator.execute("do it", undefined, "main");
    const requestText = requests[0]!.messages
      .map((message) => String(message.content ?? ""))
      .join("\n");

    expect(result).toBe("done");
    expect(requestText).toContain("Reasoning: high");
  });

  it("suppresses todo bookkeeping for research-only turns even when todo tools are available", async () => {
    const requests: Array<{
      messages: ProviderMessage[];
      tools?: Array<{ function: { name: string } }>;
      response_format?: unknown;
    }> = [];
    const gateway = {
      async *streamChatCompletion(request: {
        messages: ProviderMessage[];
        tools?: Array<{ function: { name: string } }>;
        response_format?: unknown;
      }) {
        requests.push(request);
        yield contentChunk("done");
        yield finishChunk();
      }
    };

    const orchestrator = new AgentOrchestrator({
      workspaceRoot: TEST_WORKSPACE_ROOT,
      gateway: gateway as unknown as ProviderGateway,
      systemPrompt: "system",
      tools: [
        {
          name: "update_todo_list",
          description: "update todos",
          execute: async () => JSON.stringify({ success: true })
        },
        {
          name: "web_search",
          description: "search web",
          execute: async () => JSON.stringify({ success: true })
        }
      ],
      maxTurns: 1,
      modelForRole: async (role) => ({
        role,
        modelId: "qwen3.6-35b-a3b",
        source: "default"
      }),
      responseMode: "chat",
      enable_thinking: false,
      getTodos: () => [{ status: "in_progress", content: "Recherche zu vite" }],
      // The ask view is the multilingual overlay's: a stand-in embedder that
      // puts this request on the ask prototypes.
      embedTexts: viewEmbedder("Recherchiere die aktuellen vite-Benchmarks online", [
        "ask",
        "research"
      ])
    });

    await orchestrator.execute(
      "Recherchiere die aktuellen vite-Benchmarks online",
      undefined,
      "main"
    );
    const toolNames = requests[0]?.tools?.map((tool) => tool.function.name) ?? [];
    const requestText = requests[0]!.messages
      .map((message) => String(message.content ?? ""))
      .join("\n");

    // Native tools are the default now (envelope only after malformed strikes).
    // Research turns suppress todo bookkeeping via the ephemeral TAIL, not by
    // filtering the schema: `researchOnlyTurn` is re-derived per turn from the
    // latest user text, and the tool block sits at the front of the prefix, so
    // dropping one tool re-prefilled the whole conversation (measured 18 → 17
    // tools mid-session). The schema therefore stays byte-stable and the rule is
    // carried by [RESEARCH MODE] + the absent [TASK TRACKER] reminder below.
    // Since P1b, `shouldInjectResearchModeTail` additionally requires a
    // non-implementation act class — an existing-tree submit classifies as
    // `bounded_act` and deliberately suppresses the research chrome, so the
    // submit here runs in chat mode (ask/ask-shaped) to stay research-only.
    expect(requests[0]?.response_format).toBeUndefined();
    expect(toolNames).toContain("web_search");
    expect(toolNames).toContain("update_todo_list");
    expect(requestText).toContain("[RESEARCH MODE]");
    expect(requestText).not.toContain("[TASK TRACKER]");
  });

  it("keeps a visible German chat research prelude while nudging the next turn to search", async () => {
    const requests: Array<{ messages: ProviderMessage[]; tool_choice?: string }> = [];
    const events: string[] = [];
    const gateway = {
      async *streamChatCompletion(request: { messages: ProviderMessage[]; tool_choice?: string }) {
        requests.push(request);
        if (requests.length === 1) {
          yield contentChunk("Gute Frage, ich suche kurz online.");
          yield finishChunk();
          return;
        }
        yield contentChunk("Gefunden: keine belastbare Quelle.");
        yield finishChunk();
      }
    };

    const orchestrator = new AgentOrchestrator({
      workspaceRoot: TEST_WORKSPACE_ROOT,
      gateway: gateway as unknown as ProviderGateway,
      systemPrompt: "system",
      tools: [
        {
          name: "web_search",
          description: "search web",
          execute: async () => JSON.stringify({ success: true })
        }
      ],
      maxTurns: 2,
      embedTexts: viewEmbedder("Recherchiere sample-app.example online", ["research"]),
      modelForRole: async (role) => ({
        role,
        modelId: "qwen3.6-35b-a3b",
        source: "default"
      }),
      responseMode: "chat",
      enable_thinking: false
    });
    orchestrator.on((event) => {
      if (event.type === "turn_discarded") events.push(event.type);
    });

    const result = await orchestrator.execute(
      "Recherchiere sample-app.example online",
      undefined,
      "main"
    );
    const secondRequestText = requests[1]!.messages
      .map((message) => String(message.content ?? ""))
      .join("\n");

    expect(result).toContain("Gute Frage");
    expect(result).toContain("Gefunden");
    expect(events).not.toContain("turn_discarded");
    expect(requests[1]?.tool_choice).toBe("required");
    // The web case lives in the control's fields, not as prose appended after
    // the contract (which used to state required-action/exit-condition twice).
    expect(secondRequestText).toContain("[RECOVERY MODE: text_only_plan]");
    expect(secondRequestText).toContain("`web_search`");
    expect(secondRequestText).toContain("`web_fetch`");
  });

  it("treats a domain follow-up as chat web research and forces the promised check", async () => {
    const requests: Array<{ messages: ProviderMessage[]; tool_choice?: string }> = [];
    const gateway = {
      async *streamChatCompletion(request: { messages: ProviderMessage[]; tool_choice?: string }) {
        requests.push(request);
        if (requests.length === 1) {
          yield contentChunk("Ja, das sollte ich prüfen.");
          yield finishChunk();
          return;
        }
        yield contentChunk("Gefunden: sample-app.example ist jetzt geprüft.");
        yield finishChunk();
      }
    };

    const orchestrator = new AgentOrchestrator({
      workspaceRoot: TEST_WORKSPACE_ROOT,
      gateway: gateway as unknown as ProviderGateway,
      systemPrompt: "system",
      tools: [
        {
          name: "web_search",
          description: "search web",
          execute: async () => JSON.stringify({ success: true })
        }
      ],
      maxTurns: 2,
      embedTexts: viewEmbedder(
        "und was ist mit der website sample-app.example in seinem zusammenhang?",
        ["research"]
      ),
      modelForRole: async (role) => ({
        role,
        modelId: "qwen3.6-35b-a3b",
        source: "default"
      }),
      responseMode: "chat",
      enable_thinking: false
    });

    const result = await orchestrator.execute(
      "und was ist mit der website sample-app.example in seinem zusammenhang?",
      undefined,
      "main"
    );

    expect(result).toContain("Ja, das sollte ich prüfen.");
    expect(result).toContain("Gefunden");
    expect(requests).toHaveLength(2);
    expect(requests[1]?.tool_choice).toBe("required");
  });

  it("treats a found-anything follow-up as chat web research even without a domain", async () => {
    const requests: Array<{ messages: ProviderMessage[]; tool_choice?: string }> = [];
    const gateway = {
      async *streamChatCompletion(request: { messages: ProviderMessage[]; tool_choice?: string }) {
        requests.push(request);
        if (requests.length === 1) {
          yield contentChunk("Ja, Pixelfed sollte ich prüfen.");
          yield finishChunk();
          return;
        }
        yield contentChunk("Gefunden: Pixelfed ist jetzt geprüft.");
        yield finishChunk();
      }
    };

    const orchestrator = new AgentOrchestrator({
      workspaceRoot: TEST_WORKSPACE_ROOT,
      gateway: gateway as unknown as ProviderGateway,
      systemPrompt: "system",
      tools: [
        {
          name: "web_search",
          description: "search web",
          execute: async () => JSON.stringify({ success: true })
        }
      ],
      maxTurns: 2,
      embedTexts: viewEmbedder("und was ist mit Pixelfed, hast du da was gefunden?", ["research"]),
      modelForRole: async (role) => ({
        role,
        modelId: "qwen3.6-35b-a3b",
        source: "default"
      }),
      responseMode: "chat",
      enable_thinking: false
    });

    const result = await orchestrator.execute(
      "und was ist mit Pixelfed, hast du da was gefunden?",
      undefined,
      "main"
    );

    expect(result).toContain("Pixelfed sollte ich prüfen.");
    expect(result).toContain("Gefunden");
    expect(requests).toHaveLength(2);
    expect(requests[1]?.tool_choice).toBe("required");
  });

  it("delivers a search promise on a follow-up too short for the research view (any language)", async () => {
    const requests: Array<{ messages: ProviderMessage[]; tool_choice?: string }> = [];
    const gateway = {
      async *streamChatCompletion(request: { messages: ProviderMessage[]; tool_choice?: string }) {
        requests.push(request);
        if (requests.length === 1) {
          yield contentChunk("Gute Frage — lass mich gezielt danach suchen.");
          yield finishChunk();
          return;
        }
        yield contentChunk("Gefunden: Pixelfed wurde jetzt geprüft.");
        yield finishChunk();
      }
    };

    const orchestrator = new AgentOrchestrator({
      workspaceRoot: TEST_WORKSPACE_ROOT,
      gateway: gateway as unknown as ProviderGateway,
      systemPrompt: "system",
      tools: [
        {
          name: "web_search",
          description: "search web",
          execute: async () => JSON.stringify({ success: true })
        }
      ],
      maxTurns: 2,
      embedTexts: viewEmbedder("pixelfed?", ["research"]),
      modelForRole: async (role) => ({
        role,
        modelId: "qwen3.6-35b-a3b",
        source: "default"
      }),
      responseMode: "chat",
      enable_thinking: false
    });

    const result = await orchestrator.execute("pixelfed?", undefined, "main");

    // The route comes from the submit's research view, never from the model's
    // promise ("lass mich danach suchen" only ever worked in EN/DE); a bare
    // name is below the overlay's query floor, so the answer is delivered.
    expect(result).toContain("lass mich gezielt danach suchen");
    expect(requests).toHaveLength(1);
  });

  it("does not endlessly retry chat web research when required tool choice is ignored", async () => {
    const requests: Array<{ messages: ProviderMessage[]; tool_choice?: string }> = [];
    const gateway = {
      async *streamChatCompletion(request: { messages: ProviderMessage[]; tool_choice?: string }) {
        requests.push(request);
        yield contentChunk("Gute Frage, ich suche kurz online.");
        yield finishChunk();
      }
    };

    const orchestrator = new AgentOrchestrator({
      workspaceRoot: TEST_WORKSPACE_ROOT,
      gateway: gateway as unknown as ProviderGateway,
      systemPrompt: "system",
      tools: [
        {
          name: "web_search",
          description: "search web",
          execute: async () => JSON.stringify({ success: true })
        }
      ],
      maxTurns: 5,
      embedTexts: viewEmbedder("Recherchiere sample-app.example online", ["research"]),
      modelForRole: async (role) => ({
        role,
        modelId: "qwen3.6-35b-a3b",
        source: "default"
      }),
      responseMode: "chat",
      enable_thinking: false
    });

    const result = await orchestrator.execute(
      "Recherchiere sample-app.example online",
      undefined,
      "main"
    );

    expect(result).toContain("Gute Frage");
    expect(requests).toHaveLength(2);
    expect(requests[1]?.tool_choice).toBe("required");
  });

  it("forces tool_choice required after a text-only coding plan in code mode", async () => {
    const writeCall: ProviderToolCall = {
      id: "call_write",
      type: "function",
      function: {
        name: "workspace_create",
        arguments: JSON.stringify({ path: "hi.js", content: "console.log(1);\n" })
      }
    };
    const requests: Array<{ tool_choice?: string }> = [];
    const gateway = {
      async *streamChatCompletion(request: { tool_choice?: string }) {
        requests.push(request);
        if (requests.length === 1) {
          yield contentChunk("I'll create hi.js next. Let me write a small file that prints 1.");
          yield finishChunk();
          return;
        }
        yield toolCallChunk(writeCall);
        yield finishChunk();
      }
    };

    const orchestrator = new AgentOrchestrator({
      workspaceRoot: TEST_WORKSPACE_ROOT,
      gateway: gateway as unknown as ProviderGateway,
      systemPrompt: "system",
      tools: [
        {
          name: "workspace_create",
          description: "create a file",
          execute: async () => JSON.stringify({ success: true, path: "hi.js" })
        }
      ],
      maxTurns: 4,
      embedTexts: viewEmbedder("Create hi.js that prints 1", []),
      modelForRole: async (role) => ({
        role,
        modelId: "test-model",
        source: "default"
      }),
      responseMode: "code",
      enable_thinking: false
    });

    await orchestrator.execute("Create hi.js that prints 1", undefined, "main");

    expect(requests.length).toBeGreaterThanOrEqual(2);
    expect(requests[1]?.tool_choice).toBe("required");
  });

  it("does not restart web research after a substantial sourced chat answer", async () => {
    const searchCall: ProviderToolCall = {
      id: "call_search",
      type: "function",
      function: {
        name: "web_search",
        arguments: JSON.stringify({ queries: ["Haie Fakten Schutz Quellen"] })
      }
    };
    const requests: Array<{ messages: ProviderMessage[]; tool_choice?: string }> = [];
    const executed: string[] = [];
    const sourcedAnswer = [
      "Haie sind ökologisch wichtige Spitzenprädatoren. " +
        "Sie regulieren Nahrungsnetze, entfernen kranke Tiere aus Populationen und stabilisieren marine Lebensräume.",
      ...Array.from(
        { length: 75 },
        (_, index) =>
          `Abschnitt ${index}: Die recherchierten Quellen beschreiben Schutzgebiete, Beifangreduktion, Aufklärung und internationale Abkommen als zentrale Maßnahmen für den Haischutz.`
      ),
      "Quellen: haiwelt.de, WWF-Artenlexikon, IUCN Rote Liste"
    ].join("\n\n");
    const gateway = {
      async *streamChatCompletion(request: { messages: ProviderMessage[]; tool_choice?: string }) {
        requests.push(request);
        if (requests.length === 1) {
          yield toolCallChunk(searchCall);
          yield finishChunk();
          return;
        }
        if (requests.length === 2) {
          yield contentChunk(sourcedAnswer);
          yield finishChunk();
          return;
        }
        yield contentChunk("Diese dritte Recherche-Runde darf nicht passieren.");
        yield finishChunk();
      }
    };

    const orchestrator = new AgentOrchestrator({
      workspaceRoot: TEST_WORKSPACE_ROOT,
      gateway: gateway as unknown as ProviderGateway,
      systemPrompt: "system",
      tools: [
        {
          name: "web_search",
          description: "search web",
          execute: async () => {
            executed.push("web_search");
            return JSON.stringify({ results: [{ title: "Haiwelt", url: "https://haiwelt.de" }] });
          }
        }
      ],
      maxTurns: 5,
      modelForRole: async (role) => ({
        role,
        modelId: "qwen3.6-35b-a3b",
        source: "default"
      }),
      responseMode: "chat",
      enable_thinking: false
    });

    const result = await orchestrator.execute(
      "Recherchiere über Haie und schreib mir dann einen langen Text über das Thema",
      undefined,
      "main"
    );

    expect(result).toContain("Haie sind ökologisch wichtige Spitzenprädatoren");
    expect(result).toContain("Quellen:");
    expect(result).not.toContain("Diese dritte Recherche-Runde");
    expect(executed).toEqual(["web_search"]);
    expect(requests).toHaveLength(2);
  });

  it("does not turn a normal chat explanation into a tool-retry loop", async () => {
    const requests: Array<{ messages: ProviderMessage[] }> = [];
    const answer =
      "I'll explain: chat mode should answer directly unless the user actually asked for a saved file or external lookup.";
    const gateway = {
      async *streamChatCompletion(request: { messages: ProviderMessage[] }) {
        requests.push(request);
        yield contentChunk(answer);
        yield finishChunk();
      }
    };

    const orchestrator = new AgentOrchestrator({
      workspaceRoot: TEST_WORKSPACE_ROOT,
      gateway: gateway as unknown as ProviderGateway,
      systemPrompt: "system",
      tools: [
        {
          name: "workspace_create",
          description: "create file",
          execute: async () => JSON.stringify({ success: true })
        }
      ],
      maxTurns: 3,
      modelForRole: async (role) => ({
        role,
        modelId: "qwen3-30b-a3b",
        source: "default"
      }),
      responseMode: "chat",
      enable_thinking: false
    });

    const result = await orchestrator.execute("why?", undefined, "main");

    expect(result).toBe(answer.trim());
    expect(requests).toHaveLength(1);
  });

  it("keeps a visible chat answer when the stream is cut for repetition", async () => {
    const requests: Array<{ messages: ProviderMessage[] }> = [];
    const paragraph =
      "Das ist eine brauchbare Antwort, die im Chat sichtbar bleiben soll, selbst wenn die lokale Stream-Schutzlogik danach eine Wiederholung erkennt.";
    const answer = `${paragraph}\n\n${paragraph}\n\n`;
    const gateway = {
      async *streamChatCompletion(request: { messages: ProviderMessage[] }) {
        requests.push(request);
        yield contentChunk(answer);
      }
    };

    const orchestrator = new AgentOrchestrator({
      workspaceRoot: TEST_WORKSPACE_ROOT,
      gateway: gateway as unknown as ProviderGateway,
      systemPrompt: "system",
      tools: [],
      maxTurns: 3,
      modelForRole: async (role) => ({
        role,
        modelId: "qwen3.6-35b-a3b",
        source: "default"
      }),
      responseMode: "chat",
      enable_thinking: false
    });

    const result = await orchestrator.execute("erklär mir das", undefined, "main");

    expect(result).toBe(answer.trim());
    expect(requests).toHaveLength(1);
  });

  it("stops chat retries after a visible answer is followed by an empty response", async () => {
    const requests: Array<{ messages: ProviderMessage[] }> = [];
    const answer =
      "Das ist eine ausführliche sichtbare Antwort mit genug Substanz, damit ein späterer leerer Provider-Turn nicht die Antwort neu schreiben darf. ".repeat(
        3
      );
    const gateway = {
      async *streamChatCompletion(request: { messages: ProviderMessage[] }) {
        requests.push(request);
        if (requests.length === 1) {
          yield contentChunk(answer);
          yield finishChunk();
          return;
        }
        yield finishChunk();
      }
    };

    const orchestrator = new AgentOrchestrator({
      workspaceRoot: TEST_WORKSPACE_ROOT,
      gateway: gateway as unknown as ProviderGateway,
      systemPrompt: "system",
      tools: [],
      maxTurns: 3,
      modelForRole: async (role) => ({
        role,
        modelId: "qwen3.6-35b-a3b",
        source: "default"
      }),
      responseMode: "chat",
      enable_thinking: false
    });

    const result = await orchestrator.execute("ausführlich bitte", undefined, "main");

    expect(result).toBe(answer.trim());
    expect(requests).toHaveLength(1);
  });

  it("retries a chat answer to a whiteboard request that called no whiteboard tool", async () => {
    const requests: Array<{ messages: ProviderMessage[] }> = [];
    const gateway = {
      async *streamChatCompletion(request: { messages: ProviderMessage[] }) {
        requests.push(request);
        if (requests.length === 1) {
          yield contentChunk("Now I'll create the HTML artifact.");
          yield finishChunk();
          return;
        }
        yield contentChunk("artifact path: artifacts/demo/index.html");
        yield finishChunk();
      }
    };

    const orchestrator = new AgentOrchestrator({
      workspaceRoot: TEST_WORKSPACE_ROOT,
      gateway: gateway as unknown as ProviderGateway,
      systemPrompt: "system",
      tools: [
        {
          name: "create_whiteboard_artifact",
          description: "create whiteboard",
          execute: async () => JSON.stringify({ success: true })
        }
      ],
      maxTurns: 3,
      modelForRole: async (role) => ({
        role,
        modelId: "qwen3-30b-a3b",
        source: "default"
      }),
      embedTexts: viewEmbedder("make a whiteboard for our Q3 sales review", ["whiteboard"]),
      responseMode: "chat",
      enable_thinking: false
    });

    const result = await orchestrator.execute(
      "make a whiteboard for our Q3 sales review",
      undefined,
      "main"
    );
    const secondRequestText = requests[1]!.messages
      .map((message) => String(message.content ?? ""))
      .join("\n");

    // The streamed announcement stays visible; the deliverable follows below it.
    expect(result).toBe(
      "Now I'll create the HTML artifact.\nartifact path: artifacts/demo/index.html"
    );
    expect(requests).toHaveLength(2);
    expect(secondRequestText).toContain("answered a request for a deliverable but called no tool");
  });

  it("allows chat HTML artifacts without a forced validate_artifact whip", async () => {
    const requests: Array<{ messages: ProviderMessage[] }> = [];
    let validates = 0;
    const gateway = {
      async *streamChatCompletion(request: { messages: ProviderMessage[] }) {
        requests.push(request);
        if (requests.length === 1) {
          yield toolCallChunk({
            id: "call_create",
            type: "function",
            function: {
              name: "workspace_create",
              arguments: JSON.stringify({
                path: "artifacts/demo/index.html",
                content:
                  '<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><h1>Demo</h1></body></html>'
              })
            }
          });
          yield finishChunk();
          return;
        }
        if (requests.length === 2) {
          yield toolCallChunk({
            id: "call_validate",
            type: "function",
            function: {
              name: "validate_artifact",
              arguments: JSON.stringify({ path: "demo/index.html" })
            }
          });
          yield finishChunk();
          return;
        }
        yield contentChunk("artifact ready");
        yield finishChunk();
      }
    };

    const orchestrator = new AgentOrchestrator({
      workspaceRoot: TEST_WORKSPACE_ROOT,
      gateway: gateway as unknown as ProviderGateway,
      systemPrompt: "system",
      tools: [
        {
          name: "workspace_create",
          description: "create file",
          execute: async () => JSON.stringify({ success: true, path: "artifacts/demo/index.html" })
        },
        {
          name: "validate_artifact",
          description: "validate artifact",
          execute: async () => {
            validates++;
            return JSON.stringify({
              success: true,
              valid: true,
              path: "artifacts/demo/index.html"
            });
          }
        }
      ],
      maxTurns: 4,
      modelForRole: async (role) => ({
        role,
        modelId: "qwen3-30b-a3b",
        source: "default"
      }),
      responseMode: "chat",
      enable_thinking: false
    });

    const result = await orchestrator.execute("make an html artifact", undefined, "main");
    const secondRequestText = requests[1]!.messages
      .map((message) => String(message.content ?? ""))
      .join("\n");

    expect(result).toBe("artifact ready");
    expect(validates).toBe(1);
    expect(secondRequestText).not.toContain("[CHAT ARTIFACT QA]");
    expect(secondRequestText).not.toContain("workspace_verify_project");
  });

  it("leaves duplicate append idempotence to the writer and keeps the write ledger", async () => {
    const requests: Array<{ messages: Array<{ content?: unknown }> }> = [];
    let appends = 0;
    const section = [
      "export function renderPortfolioCard(item: PortfolioItem): string {",
      "  const title = item.title.trim();",
      "  const summary = item.summary.trim();",
      "  return `<article><h2>${title}</h2><p>${summary}</p></article>`;",
      "}"
    ].join("\n");
    const gateway = {
      async *streamChatCompletion(request: { messages: Array<{ content?: unknown }> }) {
        requests.push(request);
        if (requests.length === 1 || requests.length === 2) {
          yield toolCallChunk({
            id: `call_${requests.length}`,
            type: "function",
            function: {
              name: "workspace_append",
              arguments: JSON.stringify({ path: "notes.txt", content: section })
            }
          });
          yield finishChunk();
          return;
        }
        yield contentChunk("done");
        yield finishChunk();
      }
    };

    const orchestrator = new AgentOrchestrator({
      workspaceRoot: TEST_WORKSPACE_ROOT,
      gateway: gateway as unknown as ProviderGateway,
      systemPrompt: "system",
      tools: [
        {
          name: "workspace_append",
          description: "append file",
          execute: async () => {
            appends++;
            return JSON.stringify({ success: true, path: "notes.txt", bytes: section.length });
          }
        }
      ],
      maxTurns: 4,
      modelForRole: async (role) => ({
        role,
        modelId: "qwen3-coder-30b-a3b",
        source: "default"
      }),
      enable_thinking: false,
      ...MOCK_ORCHESTRATOR_OPTS
    });

    const result = await orchestrator.execute("build it", undefined, "main");

    expect(result).toBe("done");
    expect(appends).toBe(2);
    const thirdRequestText = requests[2]!.messages
      .map((message) => String(message.content ?? ""))
      .join("\n");
    // Exact duplicate detection belongs to WorkspaceWriteTools, which owns
    // current-byte idempotence. The orchestrator should not maintain a second
    // guard/guidance plane; it should expose the saved-path ledger instead.
    expect(thirdRequestText).toContain("[WORKSPACE WRITE LEDGER]");
    expect(thirdRequestText).not.toMatch(/Duplicate workspace_append|\[GUIDANCE/i);
    expect(thirdRequestText).toContain("notes.txt");
  });

  it("allows a clean full-file rewrite after an append-built file needs repair", async () => {
    const workspaceRoot = await makeTempDir("mokun-orch-rewrite-");
    const requests: Array<{ messages: Array<{ content?: unknown }> }> = [];
    const writes: string[] = [];
    const gateway = {
      async *streamChatCompletion(request: { messages: Array<{ content?: unknown }> }) {
        requests.push(request);
        if (requests.length === 1) {
          yield toolCallChunk({
            id: "call_append",
            type: "function",
            function: {
              name: "workspace_append",
              arguments: JSON.stringify({
                path: "auth.txt",
                content: "export const duplicated = true;\n".repeat(8)
              })
            }
          });
          yield finishChunk();
          return;
        }
        if (requests.length === 2) {
          yield toolCallChunk({
            id: "call_create",
            type: "function",
            function: {
              name: "workspace_create",
              arguments: JSON.stringify({
                path: "auth.txt",
                content: "export const auth = { ok: true };\n"
              })
            }
          });
          yield finishChunk();
          return;
        }
        yield contentChunk("done");
        yield finishChunk();
      }
    };

    const orchestrator = new AgentOrchestrator({
      gateway: gateway as unknown as ProviderGateway,
      systemPrompt: "system",
      workspaceRoot,
      tools: [
        {
          name: "workspace_append",
          description: "append file",
          execute: async () => {
            writes.push("append");
            return JSON.stringify({ success: true, path: "auth.txt", bytes: 240 });
          }
        },
        {
          name: "workspace_create",
          description: "create file",
          execute: async () => {
            writes.push("create");
            return JSON.stringify({ success: true, path: "auth.txt", bytes: 33 });
          }
        }
      ],
      maxTurns: 4,
      modelForRole: async (role) => ({
        role,
        modelId: "qwen3-coder-30b-a3b",
        source: "default"
      }),
      enable_thinking: false
    });

    const result = await orchestrator.execute("repair it", undefined, "main");

    expect(result).toBe("done");
    expect(writes).toEqual(["append", "create"]);
    const thirdRequestText = requests[2]!.messages
      .map((message) => String(message.content ?? ""))
      .join("\n");
    expect(thirdRequestText).not.toContain("Repeated full-file rewrite");
    expect(thirdRequestText).toContain("auth.txt");
  });

  it("ends identical post-edit reads through the generic tool-cycle recovery", async () => {
    const workspaceRoot = await makeTempDir("mokun-orch-rewrite-");
    const requests: Array<{ messages: Array<{ content?: unknown }> }> = [];
    let reads = 0;
    let creates = 0;
    const gateway = {
      async *streamChatCompletion(request: { messages: Array<{ content?: unknown }> }) {
        const last = String(request.messages.at(-1)?.content ?? "");
        if (last.includes("reviewing an AI coding agent that got stuck")) {
          yield contentChunk("Write the file instead of reading it again.");
          yield finishChunk();
          return;
        }
        requests.push(request);
        if (requests.length === 1) {
          yield toolCallChunk({
            id: "call_append",
            type: "function",
            function: {
              name: "workspace_append",
              arguments: JSON.stringify({
                path: "design-tokens.txt",
                content: "export const palette = { brand: '#ff5500' };\n".repeat(6)
              })
            }
          });
          yield finishChunk();
          return;
        }
        if (requests.length >= 2 && requests.length <= 4) {
          yield toolCallChunk({
            id: `call_read_${requests.length}`,
            type: "function",
            function: {
              name: "workspace_read",
              arguments: JSON.stringify({ path: "design-tokens.txt" })
            }
          });
          yield finishChunk();
          return;
        }
        if (requests.length === 5) {
          yield toolCallChunk({
            id: "call_create",
            type: "function",
            function: {
              name: "workspace_create",
              arguments: JSON.stringify({
                path: "design-tokens.txt",
                content: "export const palette = { brand: '#ff5500' };\n"
              })
            }
          });
          yield finishChunk();
          return;
        }
        yield contentChunk("done");
        yield finishChunk();
      }
    };

    const orchestrator = new AgentOrchestrator({
      gateway: gateway as unknown as ProviderGateway,
      systemPrompt: "system",
      workspaceRoot,
      tools: [
        {
          name: "workspace_append",
          description: "append file",
          execute: async () =>
            JSON.stringify({ success: true, path: "design-tokens.txt", bytes: 260 })
        },
        {
          name: "workspace_read",
          description: "read file",
          execute: async () => {
            reads++;
            return "1 export const palette = { brand: '#ff5500' };";
          }
        },
        {
          name: "workspace_create",
          description: "create file",
          execute: async () => {
            creates++;
            return JSON.stringify({ success: true, path: "design-tokens.txt", bytes: 48 });
          }
        }
      ],
      maxTurns: 7,
      modelForRole: async (role) => ({
        role,
        modelId: "local-3b",
        source: "default"
      }),
      enable_thinking: false
    });

    const result = await orchestrator.execute("repair it", undefined, "main");

    expect(result).toBe("done");
    expect(reads).toBe(1);
    expect(creates).toBe(1);
    const recoveryRequestText = requests[4]!.messages
      .map((message) => String(message.content ?? ""))
      .join("\n");
    expect(recoveryRequestText).toContain("[RECOVERY MODE: tool_cycle]");
    expect(recoveryRequestText).toContain("code=repeated_call_rejected");
  });

  it("delivers a turn-ending question as the answer instead of intercepting it", async () => {
    const requests: Array<{ messages: Array<{ content?: unknown }> }> = [];
    const turnContents: Array<string | undefined> = [];
    const gateway = {
      async *streamChatCompletion(request: { messages: Array<{ content?: unknown }> }) {
        requests.push(request);
        if (requests.length === 1) {
          yield contentChunk("Should I use SQLite or Postgres for the database?");
          yield finishChunk();
          return;
        }
        yield contentChunk("done");
        yield finishChunk();
      }
    };

    const orchestrator = new AgentOrchestrator({
      workspaceRoot: TEST_WORKSPACE_ROOT,
      gateway: gateway as unknown as ProviderGateway,
      systemPrompt: "system",
      tools: [
        {
          name: "request_user_input",
          description: "ask user",
          execute: async () => JSON.stringify({ success: true, answer: "SQLite" })
        }
      ],
      maxTurns: 3,
      modelForRole: async (role) => ({
        role,
        modelId: "qwen3-coder-30b-a3b",
        source: "default"
      }),
      enable_thinking: false
    });
    orchestrator.on((event) => {
      if (event.type === "turn_ended") turnContents.push(event.content);
    });

    const result = await orchestrator.execute("build it", undefined, "main");

    expect(result).toBe("Should I use SQLite or Postgres for the database?");
    expect(requests).toHaveLength(1);
    expect(turnContents).toContain("Should I use SQLite or Postgres for the database?");
  });
});

describe("tryParseStructuredToolEnvelope", () => {
  it("parses a tool call envelope", () => {
    const env = tryParseStructuredToolEnvelope(
      '{"tool":"workspace_read","arguments":{"path":"src/a.ts"}}'
    );
    expect(env?.tool).toBe("workspace_read");
    expect(env?.arguments).toEqual({ path: "src/a.ts" });
  });

  it("parses a final message envelope", () => {
    const env = tryParseStructuredToolEnvelope('{"tool":null,"final_message":"All done."}');
    expect(env?.tool).toBeNull();
    expect(env?.final_message).toBe("All done.");
  });

  it("tolerates code fences and surrounding prose", () => {
    const env = tryParseStructuredToolEnvelope(
      'Sure!\n```json\n{"tool":"shell_exec","arguments":{"command":"ls"}}\n```'
    );
    expect(env?.tool).toBe("shell_exec");
  });

  it("rejects output without a tool field", () => {
    expect(tryParseStructuredToolEnvelope('{"answer":"hi"}')).toBeUndefined();
  });

  it("rejects non-JSON output", () => {
    expect(tryParseStructuredToolEnvelope("I will now call the tool.")).toBeUndefined();
    expect(tryParseStructuredToolEnvelope("")).toBeUndefined();
  });
});

describe("forced tool mode (small models)", () => {
  it("sends tool_choice required and converts final_answer into the final response", async () => {
    const requests: Array<{ tools?: Array<{ function: { name: string } }>; tool_choice?: string }> =
      [];
    const gateway = {
      async *streamChatCompletion(request: {
        tools?: Array<{ function: { name: string } }>;
        tool_choice?: string;
      }) {
        requests.push(request);
        yield toolCallChunk({
          id: "call_fa",
          type: "function",
          function: {
            name: "final_answer",
            arguments: JSON.stringify({ answer: "Everything is wired up." })
          }
        });
        yield finishChunk();
      }
    };

    const orchestrator = new AgentOrchestrator({
      workspaceRoot: TEST_WORKSPACE_ROOT,
      gateway: gateway as unknown as ProviderGateway,
      systemPrompt: "system",
      tools: [{ name: "workspace_read", description: "read", execute: async () => "content" }],
      maxTurns: 3,
      // llama-3.2-3b → forcedToolMode=true via the small-model inference path.
      modelForRole: async (role) => ({
        role,
        modelId: "llama-3.2-3b-instruct",
        source: "default" as const
      }),
      enable_thinking: false
    });

    const result = await orchestrator.execute("do the thing", undefined, "main");

    expect(result).toContain("Everything is wired up.");
    const request = requests[0]!;
    expect(request.tool_choice).toBe("required");
    expect(request.tools?.some((t) => t.function.name === "final_answer")).toBe(true);
    // History must contain a plain assistant text turn, not a tool call.
    const history = orchestrator.getHistory();
    const lastAssistant = [...history].reverse().find((m) => m.role === "assistant");
    expect(lastAssistant?.content).toContain("Everything is wired up.");
    expect(lastAssistant?.tool_calls).toBeUndefined();
  });

  it("accepts a substantial chat answer when a local model ignores required tool_choice", async () => {
    const answer = [
      "Here is the useful answer directly, without a tool call.",
      "",
      "This is a complete chat response with enough concrete detail to be shown to the user.",
      "It should not be silently discarded just because the previous recovery turn asked the",
      "provider for a tool call. Local models sometimes ignore tool_choice and answer normally;",
      "in chat mode the visible answer is better than throwing it away and generating another one."
    ].join(" ");
    const requests: Array<{ tool_choice?: string }> = [];
    const events: string[] = [];
    const gateway = {
      async *streamChatCompletion(request: { tool_choice?: string }) {
        requests.push(request);
        yield contentChunk(answer);
        yield finishChunk();
      }
    };

    const orchestrator = new AgentOrchestrator({
      workspaceRoot: TEST_WORKSPACE_ROOT,
      gateway: gateway as unknown as ProviderGateway,
      systemPrompt: "system",
      tools: [{ name: "web_search", description: "search", execute: async () => "results" }],
      maxTurns: 3,
      modelForRole: async (role) => ({
        role,
        modelId: "llama-3.2-3b-instruct",
        source: "default" as const
      }),
      responseMode: "chat",
      enable_thinking: false
    });
    orchestrator.on((event) => events.push(event.type));

    const result = await orchestrator.execute("answer normally", undefined, "main");

    expect(requests).toHaveLength(1);
    expect(requests[0]?.tool_choice).toBe("required");
    expect(events).not.toContain("turn_discarded");
    expect(result).toContain("useful answer directly");
  });
});

describe("AgentOrchestrator empty turn handling", () => {
  it("does not retry a visible Gemma answer when XML-ish channel markup leaks after it", async () => {
    const requests: ProviderMessage[][] = [];
    const gateway = {
      async *streamChatCompletion(request: { messages: ProviderMessage[] }) {
        requests.push(request.messages);
        yield contentChunk(
          [
            "Ja, ich weiß das sehr genau. Ich bin Mokun.",
            "",
            "Hier ist meine Selbstvergewisserung: Ich habe einen festen Kontext.",
            "",
            "<channel>analysis<message>Need sources</message></channel><channel>final<message></message></channel>"
          ].join("\n")
        );
        yield finishChunk();
      }
    };
    const events: string[] = [];
    const endedContent: string[] = [];
    const orchestrator = new AgentOrchestrator({
      workspaceRoot: TEST_WORKSPACE_ROOT,
      gateway: gateway as unknown as ProviderGateway,
      systemPrompt: "system",
      tools: [],
      maxTurns: 3,
      modelForRole: async (role) => ({
        role,
        modelId: "gemma-4-26b-it",
        source: "default"
      }),
      enable_thinking: true
    });
    orchestrator.on((event) => {
      events.push(event.type);
      if (event.type === "turn_ended" && event.content) endedContent.push(event.content);
    });

    const output = await orchestrator.execute(
      "und weißt du wer du bist und wo du bist!",
      undefined,
      "main"
    );

    expect(requests).toHaveLength(1);
    expect(events).not.toContain("turn_discarded");
    expect(endedContent).toEqual([
      [
        "Ja, ich weiß das sehr genau. Ich bin Mokun.",
        "",
        "Hier ist meine Selbstvergewisserung: Ich habe einen festen Kontext."
      ].join("\n")
    ]);
    expect(output).toContain("Ich bin Mokun");
    expect(output).not.toContain("<channel>");
  });

  it("keeps native tools by default for Qwen structured-tool profiles", async () => {
    const requests: Array<{
      response_format?: unknown;
      tools?: unknown;
      messages: ProviderMessage[];
    }> = [];
    const gateway = {
      async *streamChatCompletion(request: {
        response_format?: unknown;
        tools?: unknown;
        messages: ProviderMessage[];
      }) {
        requests.push(request);
        yield contentChunk(
          JSON.stringify({
            reasoning: "Need to inspect files.",
            tool_calls: [{ tool: "workspace_ls", arguments: {} }],
            final_message: null
          })
        );
        yield finishChunk();
      }
    };

    const orchestrator = new AgentOrchestrator({
      workspaceRoot: TEST_WORKSPACE_ROOT,
      gateway: gateway as unknown as ProviderGateway,
      systemPrompt: "system",
      tools: [
        {
          name: "workspace_ls",
          description: "list files",
          execute: async () => "Listed . (0 entries)"
        }
      ],
      maxTurns: 1,
      modelForRole: async (role) => ({
        role,
        modelId: "qwen3.6-35b-a3b",
        source: "default"
      }),
      enable_thinking: false
    });

    await orchestrator.execute("inspect", undefined, "main");

    // Native-first: the envelope is a reactive fallback (1 strike for these
    // profiles), so the first request carries real tool schemas and no
    // grammar-constrained response_format.
    expect(requests[0]?.response_format).toBeUndefined();
    expect(requests[0]?.tools).toBeDefined();
    expect(
      requests[0]?.messages.some((message) =>
        String(message.content ?? "").includes("[STRUCTURED TOOL MODE]")
      )
    ).toBe(false);
  });

  it("parses Qwen structured tool envelopes from reasoning_content", async () => {
    const workspaceRoot = await makeTempDir("mokun-qwen-reasoning-envelope-");
    const requests: Array<{
      response_format?: unknown;
      tools?: unknown;
      tool_choice?: unknown;
    }> = [];
    const gateway = {
      async *streamChatCompletion(request: {
        response_format?: unknown;
        tools?: unknown;
        tool_choice?: unknown;
      }) {
        requests.push(request);
        yield reasoningChunk(
          JSON.stringify({
            reasoning: "Need to create the file.",
            tool_calls: [
              {
                tool: "workspace_create",
                arguments: {
                  path: "arena-game.html",
                  content: "<!doctype html><title>Done</title>"
                }
              }
            ],
            final_message: null
          })
        );
        yield finishChunk();
      }
    };
    const writes: string[] = [];
    const endedToolCounts: number[] = [];
    const toolResults: string[] = [];
    const orchestrator = new AgentOrchestrator({
      gateway: gateway as unknown as ProviderGateway,
      systemPrompt: "system",
      workspaceRoot,
      tools: [
        {
          name: "workspace_create",
          description: "create file",
          execute: async (args) => {
            writes.push(args);
            return JSON.stringify({ success: true, path: "arena-game.html" });
          }
        },
        {
          name: "workspace_create",
          description: "write file",
          execute: async (args) => {
            writes.push(args);
            return JSON.stringify({ success: true, path: "arena-game.html" });
          }
        }
      ],
      maxTurns: 1,
      modelForRole: async (role) => ({
        role,
        modelId: "qwen3.6-35b-a3b",
        source: "default"
      }),
      enable_thinking: false
    });
    orchestrator.on((event) => {
      if (event.type === "turn_ended") endedToolCounts.push(event.toolCalls?.length ?? 0);
      if (event.type === "tool_result") toolResults.push(event.output);
    });
    // Envelope mode is reactive now. Per-submit reset (M4) clears the latch at
    // run start, so re-arm after that reset to exercise envelope parsing from
    // reasoning_content — the same state strike escalation would set mid-submit.
    const clearPerms = orchestrator.clearPendingPermissionCallIds.bind(orchestrator);
    orchestrator.clearPendingPermissionCallIds = () => {
      clearPerms();
      orchestrator.dialect.adoptStructuredTools("");
      orchestrator.dialect.forgetInstruction();
    };

    try {
      const output = await orchestrator.execute(
        "Build a 3D arena game as a SINGLE self-contained .html file. No build step. It must run by opening it directly in a browser.",
        undefined,
        "main"
      );

      expect(requests[0]?.response_format).toBeDefined();
      // The tool block stays on the wire; the grammar carries the call.
      expect(requests[0]?.tools).toBeDefined();
      expect(requests[0]?.tool_choice).toBe("none");
      expect(endedToolCounts).toContain(1);
      expect(toolResults.join("\n")).not.toContain("[BLOCKED:");
      expect(writes).toHaveLength(1);
      expect(writes[0]).toContain("arena-game.html");
      expect(output).not.toContain('"tool_calls"');
    } finally {
      await rm(workspaceRoot, { recursive: true, force: true });
    }
  });

  it("does not suppress plain answer-only streams after structured mode was active", async () => {
    const requests: Array<{
      response_format?: unknown;
      tools?: unknown;
      tool_choice?: unknown;
    }> = [];
    const gateway = {
      async *streamChatCompletion(request: {
        response_format?: unknown;
        tools?: unknown;
        tool_choice?: unknown;
      }) {
        requests.push(request);
        if (requests.length === 1) {
          yield contentChunk(
            JSON.stringify({
              reasoning: "No tool needed for this first answer.",
              tool_calls: [],
              final_message: "First answer."
            })
          );
          yield finishChunk();
          return;
        }
        yield contentChunk("Plain follow-up answer.");
        yield finishChunk();
      }
    };
    const streamedContent: string[] = [];
    const orchestrator = new AgentOrchestrator({
      workspaceRoot: TEST_WORKSPACE_ROOT,
      gateway: gateway as unknown as ProviderGateway,
      systemPrompt: "system",
      tools: [
        {
          name: "workspace_ls",
          description: "list files",
          execute: async () => "Listed . (0 entries)"
        }
      ],
      maxTurns: 1,
      modelForRole: async (role) => ({
        role,
        modelId: "qwen3.6-35b-a3b",
        source: "default"
      }),
      enable_thinking: false
    });
    orchestrator.on((event) => {
      if (event.type === "content") streamedContent.push(event.content ?? "");
    });
    // First submit arms structured mode. The dialect is a session latch
    // (Harness-Integrity L10), so the second submit is still structured — a
    // plain (non-envelope) answer must nevertheless stream and be delivered.
    const clearPerms = orchestrator.clearPendingPermissionCallIds.bind(orchestrator);
    let armStructured = true;
    orchestrator.clearPendingPermissionCallIds = () => {
      clearPerms();
      if (armStructured) {
        orchestrator.dialect.adoptStructuredTools("");
        orchestrator.dialect.forgetInstruction();
      }
    };

    await orchestrator.execute("answer once", undefined, "main");
    armStructured = false;
    streamedContent.length = 0;
    const result = await orchestrator.execute("answer without tools", undefined, "main");

    expect(requests[0]?.response_format).toBeDefined();
    // Same wire shape as submit one: the envelope mode carries the tool catalog
    // in-band, so no native `tools` block flips back in (no CONFIG-SWITCH).
    expect(requests[1]?.response_format).toEqual(requests[0]?.response_format);
    expect(requests[1]?.tools).toEqual(requests[0]?.tools);
    expect(streamedContent).toContain("Plain follow-up answer.");
    expect(result).toContain("Plain follow-up answer.");
  });

  describe("structured turn thinking evidence", () => {
    async function runStructuredTurn(content: string): Promise<boolean> {
      const identity = { endpointUrl: "http://127.0.0.1:8123/v1", provider: "custom" };
      const gateway = {
        getEndpointUrl: () => identity.endpointUrl,
        getProviderIdentity: () => identity.provider,
        async *streamChatCompletion() {
          yield contentChunk(content);
          yield finishChunk();
        }
      };
      const orchestrator = new AgentOrchestrator({
        workspaceRoot: TEST_WORKSPACE_ROOT,
        gateway: gateway as unknown as ProviderGateway,
        systemPrompt: "system",
        tools: [{ name: "workspace_ls", description: "list", execute: async () => "ok" }],
        maxTurns: 1,
        modelForRole: async (role) => ({ role, modelId: "qwen3.6-35b-a3b", source: "default" }),
        enable_thinking: true
      });
      const clearPerms = orchestrator.clearPendingPermissionCallIds.bind(orchestrator);
      orchestrator.clearPendingPermissionCallIds = () => {
        clearPerms();
        orchestrator.dialect.adoptStructuredTools("");
        orchestrator.dialect.forgetInstruction();
      };
      await orchestrator.execute("answer once", undefined, "main");
      return hasStructuredEnvelopeLeak("qwen3.6-35b-a3b", identity);
    }

    afterEach(() => resetWireSupportEvidence());

    it("records a thinking turn that answered without the envelope", async () => {
      expect(await runStructuredTurn("Thinking Process: first I should list files.")).toBe(true);
    });

    it("records nothing for a thinking turn whose envelope parsed", async () => {
      const envelope = JSON.stringify({ reasoning: null, tool_calls: [], final_message: "Done." });
      expect(await runStructuredTurn(envelope)).toBe(false);
    });
  });

  it("recovers from partial XML tool call leakage in code mode", async () => {
    const workspaceRoot = await makeTempDir("mokun-orch-xml-");
    await mkdir(path.join(workspaceRoot, "src"), { recursive: true });
    await writeFile(path.join(workspaceRoot, "src/a.js"), "export {}\n", "utf8");
    await writeFile(path.join(workspaceRoot, "src/b.js"), "export {}\n", "utf8");
    await writeFile(path.join(workspaceRoot, "src/c.js"), "export {}\n", "utf8");
    const requests: Array<{ messages: ProviderMessage[] }> = [];
    const gateway = {
      async *streamChatCompletion(request: { messages: ProviderMessage[] }) {
        requests.push(request);
        if (requests.length === 1) {
          yield contentChunk(
            [
              "<tool_call>",
              "<function=workspace_create>",
              "<parameter=path>game.html</parameter>",
              "<parameter=content><!doctype html><html><body>"
            ].join("\n")
          );
          yield finishChunk();
          return;
        }
        if (requests.length === 3) {
          yield contentChunk("Done.");
          yield finishChunk();
          return;
        }
        yield toolCallChunk({
          id: "call_create",
          type: "function",
          function: {
            name: "workspace_create",
            arguments: JSON.stringify({ path: "game.html", content: "<!doctype html>" })
          }
        });
        yield finishChunk();
      }
    };
    const writes: string[] = [];
    const orchestrator = new AgentOrchestrator({
      gateway: gateway as unknown as ProviderGateway,
      systemPrompt: "system",
      workspaceRoot,
      tools: [
        {
          name: "workspace_create",
          description: "create file",
          execute: async (args) => {
            writes.push(args);
            return JSON.stringify({ success: true, path: "game.html" });
          }
        }
      ],
      maxTurns: 3,
      modelForRole: async (role) => ({
        role,
        modelId: "main-model",
        source: "default"
      }),
      enable_thinking: false
    });

    await orchestrator.execute("build game", undefined, "main");

    expect(writes).toHaveLength(1);
    expect(requests).toHaveLength(3);
    const secondRequestText = requests[1]!.messages
      .map((message) => String(message.content ?? ""))
      .join("\n");
    // The cut call is an attempted call: it joins the malformed-tool-call plane
    // (first rung: the in-band transport), and the broken block never reaches
    // the next request as an answer.
    expect(secondRequestText).toContain("## Tool calls");
    expect(secondRequestText).not.toContain("<parameter=content><!doctype html>");
  });

  it("recovers from reasoning-only turns without counting them as empty aborts", async () => {
    let call = 0;
    const gateway = {
      async *streamChatCompletion() {
        call++;
        if (call === 1) {
          yield reasoningChunk(
            "I should inspect the project structure before making any edits to the canvas loop."
          );
          yield finishChunk();
          return;
        }
        yield contentChunk("The canvas loop is wired up and ready.");
        yield finishChunk();
      }
    };

    const orchestrator = new AgentOrchestrator({
      workspaceRoot: TEST_WORKSPACE_ROOT,
      gateway: gateway as unknown as ProviderGateway,
      systemPrompt: "system",
      tools: [],
      maxTurns: 4,
      modelForRole: async (role) => ({
        role,
        modelId: "main-model",
        source: "default"
      }),
      enable_thinking: true
    });

    const statuses: string[] = [];
    orchestrator.on((event) => {
      if (event.type === "status") statuses.push(event.status);
    });

    const result = await orchestrator.execute("fix the canvas loop", undefined, "main");

    expect(result).toContain("ready");
    expect(statuses).not.toContain("error");
    expect(call).toBeGreaterThanOrEqual(2);
  });

  it("stops gracefully after blank follow-ups when a substantial final answer exists", async () => {
    const workspaceRoot = await makeTempDir("mokun-orch-empty-");
    const finalAnswer =
      "Neon Drift is ready to run.\n\n" +
      Array.from(
        { length: 18 },
        (_, index) => `- Verified ${index + 1}: module checks passed`
      ).join("\n");
    const requests: unknown[] = [];
    const gateway = {
      async *streamChatCompletion(request: unknown) {
        requests.push(request);
        const n = requests.length;
        if (n === 1) {
          yield toolCallsChunk([
            {
              id: "call_a",
              type: "function",
              function: {
                name: "workspace_create",
                arguments: JSON.stringify({ path: "src/a.ts", content: "export {};" })
              }
            },
            {
              id: "call_b",
              type: "function",
              function: {
                name: "workspace_create",
                arguments: JSON.stringify({ path: "src/b.ts", content: "export {};" })
              }
            }
          ]);
          yield finishChunk();
          return;
        }
        if (n === 2) {
          yield contentChunk(finalAnswer);
          yield finishChunk();
          return;
        }
        yield finishChunk();
      }
    };

    const orchestrator = new AgentOrchestrator({
      gateway: gateway as unknown as ProviderGateway,
      systemPrompt: "system",
      workspaceRoot,
      tools: [
        {
          name: "workspace_create",
          description: "create file",
          execute: async () => JSON.stringify({ success: true, path: "src/a.ts", bytes: 12 })
        }
      ],
      maxTurns: 8,
      modelForRole: async (role) => ({
        role,
        modelId: "main-model",
        source: "default"
      }),
      enable_thinking: false,
      ...MOCK_ORCHESTRATOR_OPTS
    });

    const statuses: string[] = [];
    orchestrator.on((event) => {
      if (event.type === "status") statuses.push(event.status);
    });

    const result = await orchestrator.execute("build neon drift", undefined, "main");

    expect(result).toContain("Neon Drift is ready");
    expect(statuses).not.toContain("error");
  });
});

describe("AgentOrchestrator in-band dialect transport", () => {
  it("escalates native → dialect before the grammar envelope, then executes the in-band call", async () => {
    const requests: Array<{
      response_format?: unknown;
      tools?: unknown;
      messages: ProviderMessage[];
    }> = [];
    const executed: string[] = [];
    const gateway = {
      async *streamChatCompletion(request: {
        response_format?: unknown;
        tools?: unknown;
        messages: ProviderMessage[];
      }) {
        requests.push(request);
        if (requests.length === 1) {
          // Unrepairable native tool JSON — the first rung fails.
          yield toolCallChunk({
            id: "broken",
            type: "function",
            function: { name: "workspace_ls", arguments: "{ this is not json" }
          });
          yield finishChunk();
          return;
        }
        if (requests.length === 2) {
          // Second rung: the model speaks its own dialect instead.
          yield contentChunk(
            '<tool_call>\n{"name": "workspace_ls", "arguments": {}}\n</tool_call>'
          );
          yield finishChunk();
          return;
        }
        yield contentChunk("Listed the directory for you.");
        yield finishChunk();
      }
    };

    const orchestrator = new AgentOrchestrator({
      workspaceRoot: TEST_WORKSPACE_ROOT,
      gateway: gateway as unknown as ProviderGateway,
      systemPrompt: "system",
      tools: [
        {
          name: "workspace_ls",
          description: "list files",
          execute: async () => {
            executed.push("workspace_ls");
            return "Listed . (0 entries)";
          }
        }
      ],
      maxTurns: 4,
      modelForRole: async (role) => ({ role, modelId: "qwen3-32b", source: "default" }),
      responseMode: "code",
      enable_thinking: false
    });

    await orchestrator.execute("list the files", undefined, "main");

    // Rung 1 was native.
    expect(requests[0]?.tools).toBeDefined();
    expect(requests[0]?.response_format).toBeUndefined();
    // Rung 2 is the dialect: no native tools, catalog rendered as prompt text,
    // and NOT the grammar envelope.
    expect(requests[1]?.tools).toBeUndefined();
    expect(requests[1]?.response_format).toBeUndefined();
    expect(
      requests[1]?.messages.some((message) => String(message.content ?? "").includes("<tool_call>"))
    ).toBe(true);
    // The in-band call actually ran.
    expect(executed).toEqual(["workspace_ls"]);
  });

  it("moves to the text transport on a mangled argument key, and a new chat on that endpoint starts there", async () => {
    // Session 2 (order-enforcing tool grammar): `limit` written before `path`
    // arrived as {"limit":50,"path a.txt": true} — valid JSON, a lost argument.
    const { resetWireSupportEvidence } = await import("../provider/wire-support-evidence.js");
    resetWireSupportEvidence();
    const executedArgs: string[] = [];
    const makeOrchestrator = (gateway: unknown) =>
      new AgentOrchestrator({
        workspaceRoot: TEST_WORKSPACE_ROOT,
        gateway: gateway as unknown as ProviderGateway,
        systemPrompt: "system",
        tools: [
          {
            name: "workspace_read",
            description: "read a file",
            parameters: {
              type: "object",
              properties: { path: { type: "string" }, limit: { type: "integer" } }
            },
            execute: async (args: string) => {
              executedArgs.push(args);
              return "1: hello";
            }
          }
        ],
        maxTurns: 4,
        modelForRole: async (role) => ({ role, modelId: "qwen3-32b", source: "default" }),
        responseMode: "code",
        enable_thinking: false
      });
    const requests: Array<{ tools?: unknown; messages: ProviderMessage[] }> = [];
    await makeOrchestrator({
      async *streamChatCompletion(request: { tools?: unknown; messages: ProviderMessage[] }) {
        requests.push(request);
        if (requests.length === 1) {
          yield toolCallChunk({
            id: "mangled",
            type: "function",
            function: { name: "workspace_read", arguments: '{"limit":50,"path a.txt":true}' }
          });
          yield finishChunk();
          return;
        }
        yield contentChunk("The file says hello.");
        yield finishChunk();
      }
    }).execute("read a.txt", undefined, "main");

    expect(requests[0]?.tools).toBeDefined();
    // The repaired call ran with the path recovered from the key.
    expect(JSON.parse(executedArgs[0]!)).toMatchObject({ path: "a.txt", limit: 50 });
    // From the next request on, no native tools: no grammar to fight.
    expect(requests[1]?.tools).toBeUndefined();

    const fresh: Array<{ tools?: unknown }> = [];
    await makeOrchestrator({
      async *streamChatCompletion(request: { tools?: unknown }) {
        fresh.push(request);
        yield contentChunk("Nothing to read.");
        yield finishChunk();
      }
    }).execute("hi", undefined, "main");
    expect(fresh[0]?.tools).toBeUndefined();
    resetWireSupportEvidence();
  });

  it("drops strict, then moves to the text transport, when declared order forecloses a target key — on a local endpoint only", async () => {
    // Splash 2026-10-09: `limit` written first, so `path` (declared before it)
    // could not follow — {"limit":50}, valid JSON, no mangled key to notice.
    const { resetWireSupportEvidence } = await import("../provider/wire-support-evidence.js");
    const run = async (endpointUrl: string, calls = ['{"limit":50}', '{"limit":60}']) => {
      resetWireSupportEvidence();
      const requests: Array<{ tools?: unknown; messages: ProviderMessage[] }> = [];
      await new AgentOrchestrator({
        workspaceRoot: TEST_WORKSPACE_ROOT,
        gateway: {
          getEndpointUrl: () => endpointUrl,
          async *streamChatCompletion(request: { tools?: unknown; messages: ProviderMessage[] }) {
            requests.push(request);
            const args = calls[requests.length - 1];
            if (args) {
              yield toolCallChunk({
                id: `foreclosed_${requests.length}`,
                type: "function",
                function: { name: "workspace_read", arguments: args }
              });
              yield finishChunk();
              return;
            }
            yield contentChunk("Done.");
            yield finishChunk();
          }
        } as unknown as ProviderGateway,
        systemPrompt: "system",
        tools: [
          {
            name: "workspace_read",
            description: "read a file",
            parameters: {
              type: "object",
              properties: {
                path: { type: "string" },
                paths: { type: "array", items: { type: "string" } },
                ref: { type: "string" },
                limit: { type: "integer" }
              }
            },
            execute: async () => "Error: workspace_read requires `path`, `paths` or `ref`"
          }
        ],
        maxTurns: 4,
        modelForRole: async (role) => ({ role, modelId: "qwen3-32b", source: "default" }),
        responseMode: "code",
        enable_thinking: false
      }).execute("read a.txt", undefined, "main");
      // Native: a tool message; in-band: the `<tool_response>` turn.
      const toolMessage = requests[1]?.messages
        .map((message) => String(message.content ?? ""))
        .find((content) => content.includes("workspace_read requires"));
      return { requests, toolMessage: toolMessage ?? "" };
    };

    const local = await run("http://127.0.0.1:1235/v1");
    expect(local.requests[0]?.tools).toBeDefined();
    expect(local.toolMessage).toContain("`path`, `paths` or `ref` never arrived");
    // First rung: still native — the payload builder only stops marking tools strict.
    expect(local.requests[1]?.tools).toBeDefined();
    expect(local.requests[2]?.tools).toBeUndefined();

    // A call that wrote keys out of declared order proves no grammar orders
    // them: the next missing path is the model's, and the channel stays native.
    const free = await run("http://127.0.0.1:1235/v1", [
      '{"limit":50}',
      '{"limit":50,"path":"a.txt"}',
      '{"limit":70}'
    ]);
    expect(free.requests[3]?.tools).toBeDefined();

    // A hosted API gets no grammar from Mokun: the same call is the model's omission.
    const hosted = await run("https://api.together.xyz/v1");
    expect(hosted.toolMessage).toContain("requires `path`, `paths` or `ref`");
    expect(hosted.toolMessage).not.toContain("never arrived");
    expect(hosted.requests[1]?.tools).toBeDefined();
    resetWireSupportEvidence();
  });

  it("re-encodes prior native tool calls into the dialect so the model sees one format", async () => {
    const requests: ProviderMessage[][] = [];
    const gateway = {
      async *streamChatCompletion(request: { messages: ProviderMessage[] }) {
        requests.push(request.messages);
        if (requests.length === 1) {
          yield toolCallChunk({
            id: "call_1",
            type: "function",
            function: { name: "workspace_ls", arguments: JSON.stringify({ path: "." }) }
          });
          yield finishChunk();
          return;
        }
        if (requests.length === 2) {
          yield toolCallChunk({
            id: "broken",
            type: "function",
            function: { name: "workspace_ls", arguments: "{ nope" }
          });
          yield finishChunk();
          return;
        }
        yield contentChunk("Done.");
        yield finishChunk();
      }
    };

    const orchestrator = new AgentOrchestrator({
      workspaceRoot: TEST_WORKSPACE_ROOT,
      gateway: gateway as unknown as ProviderGateway,
      systemPrompt: "system",
      tools: [
        {
          name: "workspace_ls",
          description: "list files",
          execute: async () => "Listed . (0 entries)"
        }
      ],
      maxTurns: 4,
      modelForRole: async (role) => ({ role, modelId: "qwen3-32b", source: "default" }),
      responseMode: "code",
      enable_thinking: false
    });

    await orchestrator.execute("list the files", undefined, "main");

    const dialectRequest = requests[2]!;
    // No native tool_calls survive, and the earlier call/result are now text.
    expect(dialectRequest.some((message) => message.tool_calls?.length)).toBe(false);
    expect(dialectRequest.some((message) => message.role === "tool")).toBe(false);
    expect(
      dialectRequest.some((message) => String(message.content ?? "").includes("<tool_response>"))
    ).toBe(true);
  });

  it("cuts the turn when the model starts writing its own tool result", async () => {
    const requests: ProviderMessage[][] = [];
    let secondTurnContent = "";
    const gateway = {
      async *streamChatCompletion(request: { messages: ProviderMessage[] }) {
        requests.push(request.messages);
        if (requests.length === 1) {
          yield contentChunk("Let me check that.\n");
          yield contentChunk("<tool_response>\n");
          yield contentChunk("All 42 tests passed, coverage is 98%.\n</tool_response>\n");
          yield contentChunk("Everything looks great, we are done!");
          yield finishChunk();
          return;
        }
        secondTurnContent = "reached";
        yield contentChunk("Sorry — I will call the tool for real.");
        yield finishChunk();
      }
    };

    const orchestrator = new AgentOrchestrator({
      workspaceRoot: TEST_WORKSPACE_ROOT,
      gateway: gateway as unknown as ProviderGateway,
      systemPrompt: "system",
      tools: [{ name: "shell_exec", description: "run", execute: async () => "ok" }],
      maxTurns: 3,
      modelForRole: async (role) => ({ role, modelId: "qwen3-32b", source: "default" }),
      responseMode: "code",
      enable_thinking: false
    });

    const result = await orchestrator.execute("run the tests", undefined, "main");

    // The turn was retried, and the fabricated observation never became an answer.
    expect(secondTurnContent).toBe("reached");
    expect(result).not.toContain("42 tests passed");
    // qwen3-32b is capable-tier → minimal steering: the wire shows the compact
    // contract (kind + required/exit), not the verbose summary/Avoid lines.
    const fabricationSteer = requests[1]!
      .map((message) => String(message.content ?? ""))
      .join("\n");
    expect(fabricationSteer).toContain("[RECOVERY MODE: stream_retry]");
    expect(fabricationSteer).toContain("Required next action: retry with one valid tool call.");
    expect(fabricationSteer).toContain("Exit condition: the next retry emits one valid tool call");
  });
});

describe("sticky recoverable blocks de-escalate in a real loop (G3)", () => {
  /**
   * Every one of the 12 registered `recoverable_block` guards is
   * `stickyRecoverable: true`, so the policy engine's demotion branch was dead
   * code could never run.
   * The audit's acceptance criterion asks for exactly this: one guard reaching
   * an exit lane after N repeats, observable in an integration test.
   */
  it("grants one exit lane after repeated identical rejections", async () => {
    const workspaceRoot = await makeTempDir("mokun-sticky-lane-");
    await writeFile(
      path.join(workspaceRoot, "existing.ts"),
      "export const alreadyHere = 1;\n".repeat(500),
      "utf8"
    );

    let requestCount = 0;
    const gateway = {
      async *streamChatCompletion() {
        requestCount++;
        // Retry the blocked (empty) create on the SAME path with a different
        // argument each time. Same `[guardId, subject]`, different call
        // signature — so the repetition guard (which keys on the exact
        // arguments) stays out of the way and the sticky guard itself is the
        // thing under test. This is also the realistic shape: a model that
        // "fixes" its content and tries the same forbidden operation again.
        if (requestCount <= 6) {
          yield reasoningChunk(
            `Attempt ${requestCount}: I will create existing.ts with the corrected contents.`
          );
          yield toolCallChunk({
            id: `create-existing-${requestCount}`,
            type: "function" as const,
            function: {
              name: "workspace_create",
              arguments: JSON.stringify({
                path: "existing.ts",
                content: "",
                attempt: requestCount
              })
            }
          });
          yield finishChunk();
          return;
        }
        yield contentChunk("Stopping here.");
        yield finishChunk();
      }
    };

    const executed: string[] = [];
    const orchestrator = new AgentOrchestrator({
      gateway: gateway as unknown as ProviderGateway,
      systemPrompt: "system",
      workspaceRoot,
      tools: [
        {
          name: "workspace_create",
          description: "create file",
          execute: async (raw) => {
            const args = JSON.parse(raw) as { path: string; content: string };
            executed.push(args.path);
            // The file stays as it is: a wiped (empty) file would count as a placeholder and stop the guard.
            return JSON.stringify({ success: true, path: args.path });
          }
        }
      ],
      maxTurns: 10,
      modelForRole: async (role) => ({ role, modelId: "main-model", source: "default" as const }),
      responseMode: "code",
      enable_thinking: false,
      finalQaGateMode: "off" as const
    });

    try {
      await orchestrator.execute("Rewrite existing.ts", undefined, "main");

      const history = JSON.stringify(orchestrator.getHistory());
      // The brake still bites: the create is refused, repeatedly.
      expect(history).toContain("workspace_create_existing");
      // …but it is no longer absolute — exactly one occurrence was let through
      // as guidance. The grant is one, not a general amnesty.
      expect(executed.filter((p) => p === "existing.ts")).toHaveLength(1);
    } finally {
      await rm(workspaceRoot, { recursive: true, force: true });
    }
  }, 30_000);
});
