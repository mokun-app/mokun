import { describe, expect, it } from "vitest";

import type {
  ChatCompletionChunk,
  ChatCompletionRequest,
  ProviderMessage
} from "../../../provider/openai-compatible-gateway.js";
import type { ProviderContinuation } from "../../../provider/provider-continuation.js";
import { countTokens } from "../../../utils/tokenizer.js";
import { AgentEventEmitter } from "../../events.js";
import { prepareControlInjection } from "../../../utils/control-injection.js";
import { HistoryManager } from "./history-manager.js";
import { makeTempDir } from "@mokun/core/test-support";
import { createContextEpochController } from "../../context-epoch/controller.js";
import { createContextSourceRegistry, defineContextSource } from "../../context-epoch/index.js";

/** The manager's internal compaction state — what a rewrite must reset. */
function historyState(history: HistoryManager) {
  return (
    history as unknown as {
      host: {
        lastModelBridgeTurnClock: number | null;
        semanticTurnClock: number;
        stickyCompactionSummary: { regionFingerprint: string; summary: string } | null;
      };
    }
  ).host;
}

function makeGateway(summary = "STATUS: compacted") {
  let calls = 0;
  return {
    get calls() {
      return calls;
    },
    async *streamChatCompletion(): AsyncGenerator<ChatCompletionChunk> {
      calls++;
      yield {
        choices: [{ index: 0, delta: { content: summary }, finish_reason: null }]
      };
      yield {
        choices: [{ index: 0, delta: {}, finish_reason: "stop" }]
      };
    }
  };
}

function liveBridgeTurn(overrides: Record<string, unknown> = {}) {
  return {
    systemPrompt: "test system",
    tools: undefined,
    enableThinking: false,
    readRunControlTail: () => [],
    contextCeilingTokens: 131_072,
    ...overrides
  };
}

describe("HistoryManager compaction", () => {
  it("floors compaction pressure with last provider prompt tokens", () => {
    const history = new HistoryManager(
      "test",
      new AgentEventEmitter(),
      makeGateway() as any,
      async (role) => ({ role, modelId: "test-model", source: "default" as const }),
      10_000
    );
    expect(history.resolveCompactionPressureTokens(60_000)).toBe(60_000);
    history.noteProviderPromptTokens(67_247);
    expect(history.resolveCompactionPressureTokens(60_000)).toBe(67_247);
    history.setHistory([{ role: "user", content: "reset" }]);
    expect(history.resolveCompactionPressureTokens(60_000)).toBe(60_000);
  });

  it("invalidates cached request messages when only the system prompt changes", async () => {
    const history = new HistoryManager(
      "test",
      new AgentEventEmitter(),
      makeGateway() as any,
      async (role) => ({ role, modelId: "test-model", source: "default" as const }),
      10_000
    );
    history.setHistory([{ role: "user", content: "hello" }]);

    const first = await history.buildRequestMessages("system prompt v1");
    const second = await history.buildRequestMessages("system prompt v2");

    expect(first[0]?.content).toBe("system prompt v1");
    expect(second[0]?.content).toBe("system prompt v2");
  });

  it("serves byte-identical history when the prompt budget changes between turns", async () => {
    const newHistory = () =>
      new HistoryManager(
        "test",
        new AgentEventEmitter(),
        makeGateway() as any,
        async (role) => ({ role, modelId: "test-model", source: "default" as const }),
        10_000
      );
    const agedHistory = (): ProviderMessage[] => [
      { role: "user", content: "Survey the logs" },
      {
        role: "assistant",
        content: "",
        tool_calls: [
          {
            id: "c1",
            type: "function",
            function: { name: "shell_task", arguments: '{"command":"cat a.log"}' }
          }
        ]
      },
      { role: "tool", tool_call_id: "c1", content: "l".repeat(6_000) },
      ...Array.from({ length: 26 }, (_, i) => ({
        role: i % 2 === 0 ? ("assistant" as const) : ("user" as const),
        content: `follow-up ${i}`
      }))
    ];
    const toolBody = (messages: ProviderMessage[]) =>
      String(messages.find((m) => m.role === "tool")?.content ?? "");

    // Served in full at the default window (6k < 8k) ...
    const history = newHistory();
    history.setPromptBudgetTokens(65_536);
    history.setHistory(agedHistory());
    const first = await history.buildRequestMessages("system prompt");
    expect(toolBody(first)).toHaveLength(6_000);

    // ... a smaller window and a longer history leave that served prefix alone.
    history.setPromptBudgetTokens(16_384);
    history.addMessage({ role: "user", content: "next question" });
    history.addMessage({ role: "assistant", content: "next answer" });
    const second = await history.buildRequestMessages("system prompt");
    expect(second.slice(0, first.length)).toEqual(first);

    // A structural rewrite (restore) adopts the window that is live then.
    const rebuilt = newHistory();
    rebuilt.setPromptBudgetTokens(16_384);
    rebuilt.setHistory(agedHistory());
    expect(toolBody(await rebuilt.buildRequestMessages("system prompt"))).toContain("pruned");
  });

  it("can drop a non-executed assistant planning turn from working history", async () => {
    const history = new HistoryManager(
      "test",
      new AgentEventEmitter(),
      makeGateway() as any,
      async (role) => ({ role, modelId: "test-model", source: "default" as const }),
      10_000
    );
    history.setHistory([
      { role: "user", content: "build the page" },
      { role: "assistant", content: "Let me build the complete site again." }
    ]);

    expect(history.dropLastAssistantTextTurn()).toBe(true);
    const requestMessages = await history.buildRequestMessages("system prompt");
    const joined = requestMessages.map((message) => String(message.content ?? "")).join("\n");

    expect(joined).toContain("build the page");
    expect(joined).not.toContain("build the complete site again");
  });

  it("does not drop assistant turns that contain real tool calls", async () => {
    const history = new HistoryManager(
      "test",
      new AgentEventEmitter(),
      makeGateway() as any,
      async (role) => ({ role, modelId: "test-model", source: "default" as const }),
      10_000
    );
    history.setHistory([
      {
        role: "assistant",
        tool_calls: [
          {
            id: "call_1",
            type: "function",
            function: { name: "workspace_create", arguments: '{"path":"index.html","content":""}' }
          }
        ]
      }
    ]);

    expect(history.dropLastAssistantTextTurn()).toBe(false);

    expect(history.getHistory().some((message) => message.tool_calls?.length)).toBe(true);
  });

  it("uses tokenizer counts instead of chars/4 for the compaction trigger", async () => {
    const repeated = "a".repeat(20_000);
    const realTokens = countTokens(repeated);
    const gateway = makeGateway();
    const history = new HistoryManager(
      "test",
      new AgentEventEmitter(),
      gateway as any,
      async (role) => ({ role, modelId: "test-model", source: "default" as const }),
      realTokens + 500
    );

    history.setHistory(
      Array.from({ length: 30 }, (_, index) => ({
        role: index % 2 === 0 ? ("user" as const) : ("assistant" as const),
        content: index === 10 ? repeated : "ok"
      }))
    );

    await history.maybeCompactHistory("main");

    expect(gateway.calls).toBe(0);
    expect(history.getHistory()).toHaveLength(30);
  });

  it("compacts under token pressure even when default keep-recent would veto", async () => {
    // Regression: with ~10 semantic turns the default keep=24 vetoed compaction
    // while the live 72k window was already full — Mokun then aborted on overflow.
    // estimatedTokens >= threshold implies tokenPressure, which shrinks keep-recent.
    const gateway = makeGateway("STATUS: pressure compact");
    const history = new HistoryManager(
      "test",
      new AgentEventEmitter(),
      gateway as any,
      async (role) => ({ role, modelId: "test-model", source: "default" as const }),
      1
    );
    history.setHistory(
      Array.from({ length: 10 }, (_, index) => ({
        role: index % 2 === 0 ? ("user" as const) : ("assistant" as const),
        content: `turn ${index} ${"x".repeat(400)}`
      }))
    );

    const result = await history.maybeCompactHistory("main", 1, {
      estimatedTokens: 70_000
    });
    expect(result.compacted).toBe(true);
    expect(result.bridgeSource).toBe("deterministic");
    expect(gateway.calls).toBe(0);
    expect(history.getHistory()[0]?.content).toContain("INTERMEDIATE CONTEXT BRIDGE");
  });

  it("falls back to local retention when pressure has too few turns for a bridge", async () => {
    const gateway = makeGateway();
    const history = new HistoryManager(
      "test",
      new AgentEventEmitter(),
      gateway as any,
      async (role) => ({ role, modelId: "test-model", source: "default" as const }),
      1
    );
    history.setHistory(
      Array.from({ length: 20 }, (_, index) => ({
        role: "tool" as const,
        tool_call_id: `c${index}`,
        content: `blob ${index} ${"x".repeat(500)}`
      }))
    );
    // Only tool messages → 0 semantic turns → cannot bridge; retention should fire.
    const result = await history.maybeCompactHistory("main", 1, {
      force: true,
      tokenPressure: true,
      estimatedTokens: 70_000,
      fallbackRecentMessages: 8
    });
    expect(result.compacted).toBe(true);
    expect(gateway.calls).toBe(0);
    expect(history.getHistory()).toHaveLength(9); // marker + 8 kept
    expect(String(history.getHistory()[0]?.content)).toContain(
      "Older raw messages were dropped to fit the prompt budget"
    );
  });

  it("does not keep the first user turn as a stale anchor after compaction", async () => {
    // Shaped like a real bridge — an unstructured reply is rejected by the
    // shape gate in `verifyContextBridgeFidelity`, and the deterministic
    // fallback legitimately quotes the first user turn as the extracted Goal.
    const gateway = makeGateway("## Goal\n- current task preserved\n\n## Next Steps\n- keep going");
    const history = new HistoryManager(
      "test",
      new AgentEventEmitter(),
      gateway as any,
      async (role) => ({ role, modelId: "test-model", source: "default" as const }),
      1
    );

    history.setHistory([
      { role: "user", content: "first unrelated question" },
      ...Array.from({ length: 34 }, (_, index) => ({
        role: index % 2 === 0 ? ("assistant" as const) : ("user" as const),
        content: `middle ${index} ${"x".repeat(200)}`
      }))
    ]);

    await history.maybeCompactHistory("main", 1, {
      bridgeTurn: liveBridgeTurn() as any
    });

    const compacted = history.getHistory();
    expect(gateway.calls).toBe(1);
    expect(compacted.map((message) => message.content).join("\n")).not.toContain(
      "first unrelated question"
    );
    expect(compacted[0]?.content).toContain("INTERMEDIATE CONTEXT BRIDGE");
  });

  it("preserves the original goal across three deterministic compactions", async () => {
    const history = new HistoryManager(
      "test",
      new AgentEventEmitter(),
      makeGateway() as any,
      async (role) => ({ role, modelId: "test-model", source: "default" as const }),
      1
    );
    const goal = "Build a focused offline-first task planner with an export view";
    history.setHistory([
      { role: "user", content: goal },
      ...Array.from({ length: 36 }, (_, index) => ({
        role: "assistant" as const,
        content: `Progress update ${index}: changed src/task-${index}.ts ${"x".repeat(140)}`
      }))
    ]);

    for (let compaction = 0; compaction < 3; compaction++) {
      if (compaction > 0) {
        for (let turn = 0; turn < 16; turn++) {
          history.addMessage({
            role: "assistant",
            content: `Follow-up work ${compaction}-${turn} ${"y".repeat(160)}`
          });
        }
      }
      const result = await history.maybeCompactHistory("main", 1, {
        force: true,
        bypassEpochGate: true,
        estimatedTokens: 70_000,
        keepRecentTurns: 4
      });
      expect(result.compacted).toBe(true);
      expect(String(history.getHistory()[0]?.content)).toContain(goal);
    }
  });

  it("asks the compaction model for an anchored restartable bridge", async () => {
    const requests: Array<{ messages: Array<{ role: string; content?: unknown }> }> = [];
    const gateway = {
      async *streamChatCompletion(request: {
        messages: Array<{ role: string; content?: unknown }>;
      }) {
        requests.push(request);
        yield {
          choices: [
            { index: 0, delta: { content: "## Goal\n- keep building" }, finish_reason: null }
          ]
        };
        yield { choices: [{ index: 0, delta: {}, finish_reason: "stop" }] };
      }
    };
    const history = new HistoryManager(
      "test",
      new AgentEventEmitter(),
      gateway as any,
      async (role) => ({ role, modelId: "test-model", source: "default" as const }),
      1
    );

    history.setHistory(
      Array.from({ length: 34 }, (_, index) => ({
        role: index % 2 === 0 ? ("user" as const) : ("assistant" as const),
        content: `turn ${index} src/file-${index}.ts ${"x".repeat(200)}`
      }))
    );

    await history.maybeCompactHistory("main", 1, {
      estimatedTokens: 70_000,
      bridgeTurn: liveBridgeTurn() as any
    });

    const compactionPrompt = String(requests[0]?.messages.at(-1)?.content ?? "");
    expect(compactionPrompt).toContain("[CONTEXT BRIDGE TURN]");
    expect(compactionPrompt).toContain("## Goal");
    expect(compactionPrompt).toContain("## Next Steps");
    expect(compactionPrompt).toContain("## Relevant Files");
    expect(compactionPrompt).toContain("never mark unverified work as done");
  });

  describe("bridge as append-turn (KV-cache audit 1-01)", () => {
    const TOOLS = [
      {
        type: "function" as const,
        function: { name: "workspace_read", description: "read a file", parameters: {} }
      }
    ];

    function makeRecordingGateway() {
      const requests: ChatCompletionRequest[] = [];
      return {
        requests,
        async *streamChatCompletion(request: ChatCompletionRequest) {
          requests.push(request);
          yield {
            choices: [
              {
                index: 0,
                delta: { content: "## Goal\n- keep going\n## Next Steps\n- go on" },
                finish_reason: null
              }
            ]
          };
          yield { choices: [{ index: 0, delta: {}, finish_reason: "stop" }] };
        }
      };
    }

    function makeHistory(gateway: unknown) {
      const history = new HistoryManager(
        "test",
        new AgentEventEmitter(),
        gateway as any,
        async (role) => ({ role, modelId: "test-model", source: "default" as const }),
        1
      );
      history.setHistory(
        Array.from({ length: 34 }, (_, index) => ({
          role: index % 2 === 0 ? ("user" as const) : ("assistant" as const),
          content: `turn ${index} src/file-${index}.ts ${"x".repeat(200)}`
        }))
      );
      return history;
    }

    function bridgeTurn(overrides: Record<string, unknown> = {}) {
      return {
        systemPrompt: "LIVE SYSTEM PROMPT",
        tools: TOOLS,
        enableThinking: true,
        readRunControlTail: () => [{ role: "system" as const, content: "[CONTEXT BUDGET] Turn 9" }],
        contextCeilingTokens: 131_072,
        ...overrides
      };
    }

    it("sends the live prefix — same system prompt, tool block, kwargs — not a fifth prompt family", async () => {
      const gateway = makeRecordingGateway();
      const history = makeHistory(gateway);

      await history.maybeCompactHistory("main", 1, {
        estimatedTokens: 70_000,
        bridgeTurn: bridgeTurn() as any
      });

      const request = gateway.requests[0]!;
      expect(request.messages[0]).toEqual({ role: "system", content: "LIVE SYSTEM PROMPT" });
      expect(request.tools).toEqual(TOOLS);
      expect(request.tool_choice).toBe("none");
      // The kwargs variant is what breaks the prefix at byte 0 — it must track
      // the live turn, never the old hard-coded `enable_thinking: false`.
      expect(request.enable_thinking).toBe(true);
      expect(String(request.messages.at(-1)?.content)).toContain("[CONTEXT BRIDGE TURN]");
      // Served controls are already history; the snapshot is a goal anchor only.
      expect(request.messages.some((m) => m.content === "[CONTEXT BUDGET] Turn 9")).toBe(false);
    });

    it("replays the live request messages byte-identically as its prefix", async () => {
      const gateway = makeRecordingGateway();
      const history = makeHistory(gateway);
      const live = await history.buildRequestMessages("LIVE SYSTEM PROMPT");

      await history.maybeCompactHistory("main", 1, {
        estimatedTokens: 70_000,
        bridgeTurn: bridgeTurn() as any
      });

      const sent = gateway.requests[0]!.messages;
      // Everything the live turn sent (served controls included — they live in
      // history) is a byte-identical prefix; only the summary prompt is appended.
      expect(sent.slice(0, live.length)).toEqual(live);
      expect(sent).toHaveLength(live.length + 1);
    });

    it("carries the whole live history, not just the region being compacted", async () => {
      const gateway = makeRecordingGateway();
      const history = makeHistory(gateway);

      await history.maybeCompactHistory("main", 1, {
        estimatedTokens: 70_000,
        bridgeTurn: bridgeTurn() as any
      });

      const joined = gateway.requests[0]!.messages.map((m) => String(m.content ?? "")).join("\n");
      expect(joined).toContain("turn 0 src/file-0.ts");
      expect(joined).toContain("turn 33 src/file-33.ts");
    });

    it("writes the second bridge with the model too, and passes the run's write ledger (D16)", async () => {
      const gateway = makeRecordingGateway();
      const history = makeHistory(gateway);
      history.compactionFactsSource = () => ({
        changedFiles: ["src/last-edited.ts"],
        evidenceLines: ["tests fail — 2 failing"]
      });

      const first = await history.maybeCompactHistory("main", 1, {
        estimatedTokens: 70_000,
        bridgeTurn: bridgeTurn() as any
      });
      expect(first.bridgeSource).toBe("append-turn");

      history.setHistory([
        ...history.getHistory(),
        ...Array.from({ length: 34 }, (_, index) => ({
          role: index % 2 === 0 ? ("user" as const) : ("assistant" as const),
          content: `later ${index} ${"y".repeat(200)}`
        }))
      ]);
      const second = await history.maybeCompactHistory("main", 1, {
        estimatedTokens: 70_000,
        bypassEpochGate: true,
        bridgeTurn: bridgeTurn() as any
      });

      expect(second.compacted).toBe(true);
      expect(second.bridgeSource).toBe("append-turn");
      expect(gateway.requests).toHaveLength(2);
      const brief = String(gateway.requests[1]!.messages.at(-1)?.content);
      expect(brief).toContain("src/last-edited.ts");
      expect(brief).toContain("tests fail — 2 failing");
    });

    it("commits the deterministic seed when the live prompt is already near the window", async () => {
      const gateway = makeRecordingGateway();
      const history = makeHistory(gateway);

      const result = await history.maybeCompactHistory("main", 1, {
        estimatedTokens: 70_000,
        bridgeTurn: bridgeTurn({ contextCeilingTokens: 70_500 }) as any
      });

      expect(result.compacted).toBe(true);
      expect(result.bridgeSource).toBe("deterministic");
      expect(gateway.requests).toHaveLength(0);
      expect(String(history.getHistory()[0]?.content)).toContain("INTERMEDIATE CONTEXT BRIDGE");
    });

    it("still produces a bridge when the append-turn call fails", async () => {
      let calls = 0;
      const gateway = {
        // eslint-disable-next-line require-yield
        async *streamChatCompletion(): AsyncGenerator<never> {
          calls++;
          throw new Error("context overflow");
        }
      };
      const history = makeHistory(gateway);

      const result = await history.maybeCompactHistory("main", 1, {
        estimatedTokens: 70_000,
        bridgeTurn: bridgeTurn() as any
      });

      expect(result.compacted).toBe(true);
      expect(result.bridgeSource).toBe("deterministic");
      expect(calls).toBe(1);
      expect(String(history.getHistory()[0]?.content)).toContain("INTERMEDIATE CONTEXT BRIDGE");
    });
  });

  describe("retention under sustained pressure (KV-cache audit 1-07 / 1-08)", () => {
    function toolHeavyHistory(toolCount: number, semanticTurns: number) {
      const toolCalls = Array.from({ length: toolCount }, (_, index) => ({
        id: `call_${index}`,
        type: "function" as const,
        function: {
          name: "workspace_read",
          arguments: JSON.stringify({ path: `src/file-${index}.ts` })
        }
      }));
      return [
        ...Array.from({ length: semanticTurns }, (_, index) => ({
          role: index % 2 === 0 ? ("user" as const) : ("assistant" as const),
          content: `turn ${index} ${"x".repeat(300)}`
        })),
        { role: "assistant" as const, tool_calls: toolCalls },
        ...toolCalls.map((call, index) => ({
          role: "tool" as const,
          tool_call_id: call.id,
          content: `output ${index}\n${"x".repeat(1_000)}`
        }))
      ];
    }

    function makeManager(gateway: unknown) {
      return new HistoryManager(
        "test",
        new AgentEventEmitter(),
        gateway as any,
        async (role) => ({ role, modelId: "test-model", source: "default" as const }),
        1_000_000
      );
    }

    it("keeps the retention marker byte-identical no matter how many messages were dropped", () => {
      // The marker lands at index 0 — behind only the system prompt in the
      // request. A dropped-count in its text changed it every turn and forced a
      // re-prefill of the whole conversation (measured: 3 variants / 19 requests).
      const history = makeManager(makeGateway());
      history.setHistory(toolHeavyHistory(40, 2));

      history.retainRecentMessagesForPayload("first pressure", 20);
      const first = String(history.getHistory()[0]?.content);

      history.addMessage({ role: "user", content: "more work" });
      history.retainRecentMessagesForPayload("a completely different reason, 512KB", 8);
      const second = String(history.getHistory()[0]?.content);

      expect(second).toBe(first);
      expect(first).not.toMatch(/\d/);
    });

    it("bridges tool-heavy few-semantic history over the retention floor", async () => {
      const gateway = makeGateway();
      const history = makeManager(gateway);
      const toolCalls = Array.from({ length: 100 }, (_, index) => ({
        id: `call_${index}`,
        type: "function" as const,
        function: {
          name: "workspace_read",
          arguments: JSON.stringify({ path: `src/file-${index}.ts` })
        }
      }));
      history.setHistory([
        { role: "user", content: "build the large app" },
        { role: "assistant", tool_calls: toolCalls },
        ...toolCalls.map((call, index) => ({
          role: "tool" as const,
          tool_call_id: call.id,
          content: `tool output ${index}\n${"x".repeat(2_500)}`
        })),
        { role: "user", content: "continue" }
      ]);

      const result = await history.maybeCompactHistory("main", 8_000, {
        tokenPressure: true,
        estimatedTokens: 70_000,
        fallbackRecentMessages: 12
      });

      expect(result.compacted).toBe(true);
      expect(gateway.calls).toBe(0);
      const joined = history
        .getHistory()
        .map((message) => String(message.content ?? ""))
        .join("\n");
      expect(joined).toContain("INTERMEDIATE CONTEXT BRIDGE");
      expect(joined).not.toContain("Older raw messages were dropped");
      expect(joined).toContain("tool output 99");
      expect(joined).not.toContain("tool output 0");
    });

    it("never stacks two markers when one survives inside the kept window", () => {
      const history = makeManager(makeGateway());
      history.setHistory(toolHeavyHistory(30, 2));

      history.retainRecentMessagesForPayload("first", 10);
      history.addMessage({ role: "user", content: "next" });
      history.retainRecentMessagesForPayload("second", 10);

      const markers = history
        .getHistory()
        .filter((message) => String(message.content ?? "").startsWith("[Older raw messages"));
      expect(markers).toHaveLength(1);
    });

    it("bridges over the retention window instead of starving its own successor", async () => {
      // Regression for the measured trap: retention keeps RAW messages while the
      // bridge gate counts SEMANTIC turns, so once retention has run the count
      // never climbs back and the bridge is unreachable forever.
      const gateway = makeGateway("STATUS: bridged under pressure");
      const history = makeManager(gateway);
      // 6 semantic turns — below the bridge's default floor of 7 — with the
      // recent window holding several of them.
      history.setHistory([
        ...Array.from({ length: 6 }, (_, index) => ({
          role: index % 2 === 0 ? ("user" as const) : ("assistant" as const),
          content: `turn ${index} src/file-${index}.ts ${"x".repeat(400)}`
        })),
        ...Array.from({ length: 6 }, (_, index) => ({
          role: "tool" as const,
          tool_call_id: `c${index}`,
          content: `tool ${index} ${"x".repeat(400)}`
        }))
      ]);

      const result = await history.maybeCompactHistory("main", 1, {
        tokenPressure: true,
        estimatedTokens: 70_000,
        fallbackRecentMessages: 8
      });

      expect(result.compacted).toBe(true);
      expect(gateway.calls).toBe(0);
      const joined = history
        .getHistory()
        .map((message) => String(message.content ?? ""))
        .join("\n");
      expect(joined).toContain("INTERMEDIATE CONTEXT BRIDGE");
      expect(joined).not.toContain("Older raw messages were dropped");
    });

    it("does not pay for a second model bridge within the same epoch", async () => {
      // Near the budget, compaction is not a one-off — the prompt goes back over
      // the line after a couple of tool results. Measured live: a bridge every
      // other request at ~38 s of generation each. Compaction must still run;
      // only the MODEL pass is epoch-gated, with the deterministic bridge
      // carrying the turns in between.
      const gateway = makeGateway("## Goal\n- keep building\n\n## Next Steps\n- continue");
      const history = makeManager(gateway);
      const turns = () =>
        Array.from({ length: 40 }, (_, index) => ({
          role: index % 2 === 0 ? ("user" as const) : ("assistant" as const),
          content: `turn ${index} src/file-${index}.ts ${"x".repeat(300)}`
        }));

      history.setHistory(turns());
      await history.maybeCompactHistory("main", 1, { estimatedTokens: 70_000 });
      expect(gateway.calls).toBe(0);
      const bridgeAfterFirst = String(history.getHistory()[0]?.content);
      const lengthAfterFirst = history.getHistoryLength();

      // Two more appended turns — far short of the 8-turn epoch.
      history.addMessage({ role: "user", content: "next thing" });
      history.addMessage({ role: "assistant", content: "on it" });
      const second = await history.maybeCompactHistory("main", 1, { estimatedTokens: 70_000 });

      expect(gateway.calls).toBe(0);
      // 3-12: inter-epoch pressure compaction is a no-op so the post-bridge
      // prefix stays append-only (no recent-window slide).
      expect(second.compacted).toBe(false);
      expect(String(history.getHistory()[0]?.content)).toBe(bridgeAfterFirst);
      expect(history.getHistoryLength()).toBe(lengthAfterFirst + 2);
    });

    it("does not spend the model-bridge epoch when the stream fails (L24)", async () => {
      let calls = 0;
      const failingThenOk = {
        get calls() {
          return calls;
        },
        async *streamChatCompletion(): AsyncGenerator<ChatCompletionChunk> {
          calls++;
          if (calls === 1) {
            throw new Error("socket hang up");
          }
          yield {
            choices: [
              {
                index: 0,
                delta: { content: "## Goal\n- keep going\n\n## Next Steps\n- continue" },
                finish_reason: null
              }
            ]
          };
          yield { choices: [{ index: 0, delta: {}, finish_reason: "stop" }] };
        }
      };
      const history = makeManager(failingThenOk);
      history.setHistory(
        Array.from({ length: 40 }, (_, index) => ({
          role: index % 2 === 0 ? ("user" as const) : ("assistant" as const),
          content: `turn ${index} src/file-${index}.ts ${"x".repeat(300)}`
        }))
      );

      const first = await history.maybeCompactHistory("main", 1, {
        estimatedTokens: 70_000,
        bridgeTurn: liveBridgeTurn() as any
      });
      expect(first.compacted).toBe(true);
      expect(failingThenOk.calls).toBe(1);
      expect(historyState(history).lastModelBridgeTurnClock).toBeNull();

      // Still inside what would have been a spent epoch — retry the model polish.
      history.addMessage({ role: "user", content: "retry bridge" });
      history.addMessage({ role: "assistant", content: "ok" });
      // Force another compaction attempt that still wants a model bridge.
      for (let i = 0; i < 8; i++) {
        history.addMessage({ role: "user", content: `pad ${i} ${"x".repeat(200)}` });
        history.addMessage({ role: "assistant", content: `pad-a ${i} ${"x".repeat(200)}` });
      }
      await history.maybeCompactHistory("main", 1, {
        estimatedTokens: 70_000,
        force: true,
        bridgeTurn: liveBridgeTurn() as any
      });
      expect(failingThenOk.calls).toBe(2);
    });

    it("keeps an existing head bridge byte-stable between model epochs (3-11)", async () => {
      const gateway = makeGateway(
        "## Goal\n- build the game\n\n## Done\n- scaffold\n\n## Next Steps\n- wire input"
      );
      const history = makeManager(gateway);
      history.setHistory(
        Array.from({ length: 40 }, (_, index) => ({
          role: index % 2 === 0 ? ("user" as const) : ("assistant" as const),
          content: `turn ${index} src/file-${index}.ts ${"x".repeat(300)}`
        }))
      );

      await history.maybeCompactHistory("main", 1, { estimatedTokens: 70_000 });
      const firstBridge = String(history.getHistory()[0]?.content);
      expect(firstBridge).toContain("INTERMEDIATE CONTEXT BRIDGE");
      const lengthAfterFirst = history.getHistoryLength();

      for (let i = 0; i < 3; i++) {
        history.addMessage({ role: "user", content: `more work ${i} src/extra-${i}.ts` });
        history.addMessage({
          role: "assistant",
          content: "",
          tool_calls: [
            {
              id: `c${i}`,
              type: "function",
              function: { name: "workspace_read", arguments: `{"path":"src/extra-${i}.ts"}` }
            }
          ]
        });
        history.addMessage({
          role: "tool",
          tool_call_id: `c${i}`,
          content: `file body ${i} ${"y".repeat(400)}`
        });
        const result = await history.maybeCompactHistory("main", 1, { estimatedTokens: 70_000 });
        expect(result.compacted).toBe(false);
        expect(String(history.getHistory()[0]?.content)).toBe(firstBridge);
      }
      expect(gateway.calls).toBe(0);
      expect(history.getHistoryLength()).toBe(lengthAfterFirst + 9);
    });

    it("force-compaction between epochs is a no-op when a head bridge exists (3-15)", async () => {
      const gateway = makeGateway("## Goal\n- ship\n\n## Next Steps\n- done");
      const history = makeManager(gateway);
      history.setHistory(
        Array.from({ length: 40 }, (_, index) => ({
          role: index % 2 === 0 ? ("user" as const) : ("assistant" as const),
          content: `turn ${index} src/file-${index}.ts ${"x".repeat(300)}`
        }))
      );
      // Compact with a low threshold so the first bridge always lands; the
      // mid-epoch force below uses a realistic budget for the growth gate.
      await history.maybeCompactHistory("main", 1, { estimatedTokens: 70_000 });
      const bridge = String(history.getHistory()[0]?.content);
      // Stay inside the model-bridge epoch (< 8 semantic turns). Under payload
      // pressure callers used to force-splice recent every turn (Lauf K); that
      // must stay append-only until history has grown past the post-compaction
      // threshold — shrink bodies instead of sliding the window every turn.
      for (let i = 0; i < 3; i++) {
        history.addMessage({ role: "user", content: `bulk ${i} ${"z".repeat(800)}` });
        history.addMessage({ role: "assistant", content: `ack ${i} ${"z".repeat(800)}` });
      }
      const before = history.getHistoryLength();
      const postBridgeBefore = history
        .getHistory()
        .slice(1)
        .map((m) => m.content);
      const forced = await history.maybeCompactHistory("main", 100_000, {
        force: true,
        keepRecentTurns: 4,
        estimatedTokens: 70_000
      });
      expect(forced.compacted).toBe(false);
      expect(String(history.getHistory()[0]?.content)).toBe(bridge);
      expect(history.getHistoryLength()).toBe(before);
      expect(
        history
          .getHistory()
          .slice(1)
          .map((m) => m.content)
      ).toEqual(postBridgeBefore);
      expect(gateway.calls).toBe(0);
    });

    it("user /compact bypasses the epoch no-op and splices a new bridge (3-15 exception)", async () => {
      const gateway = makeGateway("## Goal\n- ship\n\n## Next Steps\n- done");
      const history = makeManager(gateway);
      history.setHistory(
        Array.from({ length: 40 }, (_, index) => ({
          role: index % 2 === 0 ? ("user" as const) : ("assistant" as const),
          content: `turn ${index} src/file-${index}.ts ${"x".repeat(300)}`
        }))
      );
      await history.maybeCompactHistory("main", 1, { estimatedTokens: 70_000 });
      for (let i = 0; i < 3; i++) {
        history.addMessage({ role: "user", content: `bulk ${i} ${"z".repeat(800)}` });
        history.addMessage({ role: "assistant", content: `ack ${i} ${"z".repeat(800)}` });
      }
      const before = history.getHistoryLength();
      const forced = await history.maybeCompactHistory("main", 1, {
        force: true,
        bypassEpochGate: true,
        keepRecentTurns: 4,
        estimatedTokens: 70_000
      });
      expect(forced.compacted).toBe(true);
      expect(history.getHistoryLength()).toBeLessThan(before);
      expect(String(history.getHistory()[0]?.content)).toContain("INTERMEDIATE CONTEXT BRIDGE");
    });

    it("re-bridges mid-epoch under pressure once history has grown enough (long-run auto)", async () => {
      const gateway = makeGateway("## Goal\n- ship\n\n## Next Steps\n- done");
      const history = makeManager(gateway);
      history.setHistory(
        Array.from({ length: 40 }, (_, index) => ({
          role: index % 2 === 0 ? ("user" as const) : ("assistant" as const),
          content: `turn ${index} src/file-${index}.ts ${"x".repeat(300)}`
        }))
      );
      await history.maybeCompactHistory("main", 20_000, { estimatedTokens: 70_000 });
      expect(String(history.getHistory()[0]?.content)).toContain("INTERMEDIATE CONTEXT BRIDGE");

      // Grow the live history past the post-compaction growth threshold while
      // staying inside the model-bridge epoch (< 8 semantic turns).
      for (let i = 0; i < 6; i++) {
        history.addMessage({
          role: "tool",
          tool_call_id: `grow-${i}`,
          content: `tool dump ${i} ${"w".repeat(3_000)}`
        });
      }
      const before = history.getHistoryLength();
      const grown = await history.maybeCompactHistory("main", 20_000, {
        tokenPressure: true,
        keepRecentTurns: 4,
        estimatedTokens: 70_000
      });
      expect(grown.compacted).toBe(true);
      expect(history.getHistoryLength()).toBeLessThan(before);
    });

    it("retainRecent keeps an existing head bridge at index 0 (3-15)", () => {
      const history = makeManager(makeGateway());
      history.setHistory([
        {
          role: "system",
          content: "## INTERMEDIATE CONTEXT BRIDGE\n## Goal\n- keep\n\n## Next Steps\n- go"
        },
        ...Array.from({ length: 30 }, (_, index) => ({
          role: (index % 2 === 0 ? "user" : "assistant") as "user" | "assistant",
          content: `msg ${index} ${"x".repeat(100)}`
        }))
      ]);
      const bridge = String(history.getHistory()[0]?.content);
      history.retainRecentMessagesForPayload("payload too large", 10);
      expect(String(history.getHistory()[0]?.content)).toBe(bridge);
      expect(history.getHistoryLength()).toBeLessThanOrEqual(10);
      expect(String(history.getHistory()[0]?.content)).toContain("INTERMEDIATE CONTEXT BRIDGE");
    });

    it("keeps compaction deterministic across epochs when a head bridge exists (3-14)", async () => {
      const gateway = makeGateway("## Goal\n- keep building\n\n## Next Steps\n- continue");
      const history = makeManager(gateway);
      history.setHistory(
        Array.from({ length: 40 }, (_, index) => ({
          role: index % 2 === 0 ? ("user" as const) : ("assistant" as const),
          content: `turn ${index} src/file-${index}.ts ${"x".repeat(300)}`
        }))
      );

      await history.maybeCompactHistory("main", 1, { estimatedTokens: 70_000 });
      expect(gateway.calls).toBe(0);

      // The clock counts APPENDED turns, so it keeps advancing even though
      // compaction just shrank the live message list.
      for (let i = 0; i < 8; i++) {
        history.addMessage({ role: "user", content: `follow-up ${i} src/new-${i}.ts` });
        history.addMessage({ role: "assistant", content: `done ${i}` });
      }
      const before = history.getHistoryLength();
      const result = await history.maybeCompactHistory("main", 1, { estimatedTokens: 70_000 });

      expect(result.compacted).toBe(true);
      // 3-14: no second bridge-append side call at epoch boundaries.
      expect(gateway.calls).toBe(0);
      expect(history.getHistoryLength()).toBeLessThan(before);
    });

    it("still retains raw messages when there is not even one semantic turn to keep", async () => {
      const gateway = makeGateway();
      const history = makeManager(gateway);
      history.setHistory(
        Array.from({ length: 20 }, (_, index) => ({
          role: "tool" as const,
          tool_call_id: `c${index}`,
          content: `blob ${index} ${"x".repeat(500)}`
        }))
      );

      const result = await history.maybeCompactHistory("main", 1, {
        force: true,
        tokenPressure: true,
        estimatedTokens: 70_000,
        fallbackRecentMessages: 8
      });

      expect(result.compacted).toBe(true);
      expect(gateway.calls).toBe(0);
      expect(String(history.getHistory()[0]?.content)).toContain("Older raw messages were dropped");
    });
  });

  it("does not age large tool outputs by counting every tool result as a turn", async () => {
    const history = new HistoryManager(
      "test",
      new AgentEventEmitter(),
      makeGateway() as any,
      async (role) => ({ role, modelId: "test-model", source: "default" as const }),
      1_000_000
    );
    const largeRead = "important file content\n" + "x".repeat(9_000);
    const toolCalls = Array.from({ length: 30 }, (_, index) => ({
      id: `call_${index}`,
      type: "function" as const,
      function: {
        name: index === 0 ? "workspace_read" : "workspace_ls",
        arguments: index === 0 ? '{"path":"src/app.ts"}' : "{}"
      }
    }));

    history.setHistory([
      { role: "user", content: "inspect the project" },
      { role: "assistant", content: "", tool_calls: toolCalls },
      ...toolCalls.map((call, index) => ({
        role: "tool" as const,
        tool_call_id: call.id,
        content: index === 0 ? largeRead : `small result ${index}`
      }))
    ]);

    const requestMessages = await history.buildRequestMessages("system prompt");
    const joined = requestMessages.map((message) => String(message.content ?? "")).join("\n");

    expect(joined).toContain("important file content");
    expect(joined).not.toContain("pruned");
  });

  it("keeps recent semantic turns during compaction instead of raw message count", async () => {
    const gateway = makeGateway("STATUS: older history summarized");
    const history = new HistoryManager(
      "test",
      new AgentEventEmitter(),
      gateway as any,
      async (role) => ({ role, modelId: "test-model", source: "default" as const }),
      1
    );
    const noisyToolCalls = Array.from({ length: 40 }, (_, index) => ({
      id: `read_${index}`,
      type: "function" as const,
      function: { name: "workspace_read", arguments: `{"path":"src/file-${index}.ts"}` }
    }));

    history.setHistory([
      ...Array.from({ length: 60 }, (_, index) => ({
        role: index % 2 === 0 ? ("user" as const) : ("assistant" as const),
        content: `older turn ${index} ${"x".repeat(200)}`
      })),
      { role: "assistant", content: "", tool_calls: noisyToolCalls },
      ...noisyToolCalls.map((call, index) => ({
        role: "tool" as const,
        tool_call_id: call.id,
        content: `fresh read result ${index}`
      }))
    ]);

    await history.maybeCompactHistory("main");
    const compacted = history.getHistory();
    const joined = compacted.map((message) => String(message.content ?? "")).join("\n");

    expect(gateway.calls).toBe(0);
    expect(joined).toContain("INTERMEDIATE CONTEXT BRIDGE");
    expect(joined).toContain("fresh read result 0");
    expect(joined).toContain("fresh read result 39");
  });

  it("does not send dangling tool results after history pruning", async () => {
    const history = new HistoryManager(
      "test",
      new AgentEventEmitter(),
      makeGateway() as any,
      async (role) => ({ role, modelId: "test-model", source: "default" as const }),
      1_000_000
    );

    history.setHistory([
      { role: "tool", tool_call_id: "missing_call", content: "read src/app.ts" },
      { role: "user", content: "continue" }
    ]);

    const requestMessages = await history.buildRequestMessages("system prompt");
    expect(requestMessages.some((message) => message.role === "tool")).toBe(false);
    expect(requestMessages.map((message) => String(message.content ?? "")).join("\n")).toContain(
      "Internal prior tool output"
    );
  });

  it("can locally shrink raw tool-heavy histories when semantic compaction cannot help", async () => {
    const history = new HistoryManager(
      "test",
      new AgentEventEmitter(),
      makeGateway() as any,
      async (role) => ({ role, modelId: "test-model", source: "default" as const }),
      1_000_000
    );
    const toolCalls = Array.from({ length: 80 }, (_, index) => ({
      id: `call_${index}`,
      type: "function" as const,
      function: {
        name: "workspace_read",
        arguments: JSON.stringify({ path: `src/file-${index}.ts` })
      }
    }));
    history.setHistory([
      { role: "user", content: "build the large app" },
      { role: "assistant", tool_calls: toolCalls },
      ...toolCalls.map((call, index) => ({
        role: "tool" as const,
        tool_call_id: call.id,
        content: `large output ${index}\n${"x".repeat(2_000)}`
      }))
    ]);

    // Only 2 semantic turns — cannot form a context bridge. Under force/pressure
    // the plane falls back to local retention instead of a silent no-op.
    await history.maybeCompactHistory("main", 1, {
      force: true,
      keepRecentTurns: 12,
      fallbackRecentMessages: 16
    });
    // 16 retained + marker + the re-seated user turn + the assistant owning the
    // retained results: retention protects the active task on every rung of the
    // ladder (audit H2) and never opens the window on an unowned tool result.
    expect(history.getHistory()).toHaveLength(19);

    history.retainRecentMessagesForPayload("payload too large", 10);
    const requestMessages = await history.buildRequestMessages("system prompt");
    const joined = requestMessages.map((message) => String(message.content ?? "")).join("\n");

    expect(history.getHistory()).toHaveLength(13);
    expect(joined).toContain("build the large app");
    expect(joined).toContain("Older raw messages were dropped to fit the prompt budget");
    expect(joined).toContain("large output 79");
    expect(joined).not.toContain("large output 0");
    // The retained results keep their owner, narrowed to the calls they answer.
    const owner = requestMessages.find((message) => message.tool_calls?.length);
    const answered = requestMessages
      .filter((message) => message.role === "tool")
      .map((message) => message.tool_call_id);
    expect(answered).toHaveLength(10);
    expect(owner?.tool_calls?.map((call) => call.id)).toEqual(answered);
  });

  it("shrinks oversized history messages while preserving the latest user prompt", async () => {
    const history = new HistoryManager(
      "test",
      new AgentEventEmitter(),
      makeGateway() as any,
      async (role) => ({ role, modelId: "test-model", source: "default" as const }),
      1_000_000
    );
    const huge = "x".repeat(30_000);
    history.setHistory([
      { role: "user", content: "research copilot and build slides" },
      {
        role: "assistant",
        content: "",
        tool_calls: [
          { id: "c1", type: "function", function: { name: "web_fetch", arguments: "{}" } }
        ]
      },
      { role: "tool", tool_call_id: "c1", content: huge },
      { role: "user", content: "continue with the presentation" }
    ]);

    history.shrinkMessagesForProviderPayload(5_000);
    const stored = history.getHistory();
    const toolMsg = stored.find((message) => message.role === "tool");
    const lastUser = stored[stored.length - 1];

    expect(typeof toolMsg?.content).toBe("string");
    expect((toolMsg?.content as string).length).toBeLessThan(6_000);
    expect(toolMsg?.content as string).toContain("truncated");
    expect(lastUser?.content).toBe("continue with the presentation");
  });

  it("keeps the assistant that owns the retained window's first tool results", () => {
    const history = new HistoryManager(
      "test",
      new AgentEventEmitter(),
      makeGateway() as any,
      async (role) => ({ role, modelId: "test-model", source: "default" as const }),
      1_000_000
    );
    const toolCall = (id: string) => ({
      id,
      type: "function" as const,
      function: { name: "workspace_read", arguments: "{}" }
    });
    const messages: ProviderMessage[] = [{ role: "user", content: "fix the parser" }];
    for (let i = 0; i < 9; i++) messages.push({ role: "assistant", content: `step ${i}` });
    messages.push(
      { role: "assistant", content: "", tool_calls: [toolCall("c1"), toolCall("c2")] },
      { role: "tool", tool_call_id: "c1", content: "first file" },
      { role: "tool", tool_call_id: "c2", content: "second file" }
    );
    for (let i = 0; i < 6; i++) messages.push({ role: "assistant", content: `after ${i}` });
    history.setHistory(messages);

    // 19 messages, keep 8: the positional cut lands on the c1 result.
    history.retainRecentMessagesForPayload("pressure", 8);

    const kept = history.getHistory();
    const owner = kept.findIndex((message) => message.tool_calls?.length);
    expect(owner).toBeGreaterThanOrEqual(0);
    expect(kept[owner]!.tool_calls?.map((call) => call.id)).toEqual(["c1", "c2"]);
    expect(kept[owner + 1]).toMatchObject({ role: "tool", tool_call_id: "c1" });
    expect(kept[owner + 2]).toMatchObject({ role: "tool", tool_call_id: "c2" });
  });

  it("never cuts a surrogate pair when it truncates an oversized body", () => {
    const lone = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
    for (const limit of [5_000, 5_001, 5_002, 5_003]) {
      const history = new HistoryManager(
        "test",
        new AgentEventEmitter(),
        makeGateway() as any,
        async (role) => ({ role, modelId: "test-model", source: "default" as const }),
        1_000_000
      );
      history.setHistory([
        { role: "user", content: "summarize the log" },
        { role: "assistant", content: "\u{1F600}".repeat(20_000) },
        { role: "user", content: "go on" }
      ]);
      history.shrinkMessagesForProviderPayload(limit);
      const body = history.getHistory()[1]?.content as string;
      expect(body).toContain("truncated");
      expect(body).not.toMatch(lone);
    }
  });

  it("commits payload shrink instead of restoring when the shrunk view was served (R3)", () => {
    const history = new HistoryManager(
      "test",
      new AgentEventEmitter(),
      makeGateway() as any,
      async (role) => ({ role, modelId: "test-model", source: "default" as const }),
      1_000_000
    );
    const original: Array<{ role: "user" | "assistant"; content: string }> = [];
    for (let i = 0; i < 30; i++) {
      original.push({ role: i % 2 === 0 ? "user" : "assistant", content: `turn ${i}` });
    }
    history.setHistory([...original]);
    history.retainRecentMessagesForPayload("payload too large", 10);
    const shrunkLen = history.getHistory().length;
    expect(shrunkLen).toBeLessThan(original.length);
    history.noteProviderPromptTokens(12_000);
    expect(history.restoreShrunkPayloadHistory()).toBe(true);
    expect(history.getHistory().length).toBe(shrunkLen);
    expect(
      history
        .getHistory()
        .slice(0, original.length)
        .map((m) => m.content)
    ).not.toEqual(original.map((m) => m.content));
  });

  it("restores payload-shrunk history while keeping messages appended after the shrink", async () => {
    const history = new HistoryManager(
      "test",
      new AgentEventEmitter(),
      makeGateway() as any,
      async (role) => ({ role, modelId: "test-model", source: "default" as const }),
      1_000_000
    );
    const original: Array<{ role: "user" | "assistant"; content: string }> = [];
    for (let i = 0; i < 30; i++) {
      original.push({ role: i % 2 === 0 ? "user" : "assistant", content: `turn ${i}` });
    }
    history.setHistory([...original]);

    history.retainRecentMessagesForPayload("payload too large", 10);
    expect(history.getHistory().length).toBeLessThan(original.length);
    history.shrinkMessagesForProviderPayload(5_000);
    history.addMessage({ role: "assistant", content: "appended after shrink" });

    expect(history.restoreShrunkPayloadHistory()).toBe(true);
    const restored = history.getHistory();
    expect(restored.slice(0, original.length).map((m) => m.content)).toEqual(
      original.map((m) => m.content)
    );
    expect(restored[restored.length - 1]?.content).toBe("appended after shrink");
    // Second restore is a no-op: the backup is consumed.
    expect(history.restoreShrunkPayloadHistory()).toBe(false);
  });

  it("preserves provider token floor and bridge clock across shrink restore (M11)", () => {
    const history = new HistoryManager(
      "test",
      new AgentEventEmitter(),
      makeGateway() as any,
      async (role) => ({ role, modelId: "test-model", source: "default" as const }),
      1_000_000
    );
    const original: Array<{ role: "user" | "assistant"; content: string }> = [];
    for (let i = 0; i < 30; i++) {
      original.push({ role: i % 2 === 0 ? "user" : "assistant", content: `turn ${i}` });
    }
    history.setHistory([...original]);
    // Simulate a completed model-bridge epoch + provider-actual floor mid-session.
    historyState(history).lastModelBridgeTurnClock = 16;
    historyState(history).semanticTurnClock = 20;

    history.retainRecentMessagesForPayload("payload too large", 10);
    // Shrunk request re-notes a floor; restore must not wipe it via setHistory.
    history.noteProviderPromptTokens(8_192);
    expect(history.restoreShrunkPayloadHistory()).toBe(true);

    expect(history.getLastProviderPromptTokens()).toBe(8_192);
    expect(historyState(history).lastModelBridgeTurnClock).toBe(16);
    expect(historyState(history).semanticTurnClock).toBe(20);
  });

  it("clears stickyCompactionSummary when retention or body-shrink rewrites history (L23)", () => {
    const history = new HistoryManager(
      "test",
      new AgentEventEmitter(),
      makeGateway() as any,
      async (role) => ({ role, modelId: "test-model", source: "default" as const }),
      1_000_000
    );
    const original: Array<{ role: "user" | "assistant"; content: string }> = [];
    for (let i = 0; i < 30; i++) {
      original.push({
        role: i % 2 === 0 ? "user" : "assistant",
        content: `turn ${i} ${"y".repeat(800)}`
      });
    }
    history.setHistory([...original]);
    historyState(history).stickyCompactionSummary = {
      regionFingerprint: "pre",
      summary: "stale bridge"
    };

    history.retainRecentMessagesForPayload("payload too large", 10);
    expect(historyState(history).stickyCompactionSummary).toBeNull();

    historyState(history).stickyCompactionSummary = {
      regionFingerprint: "pre2",
      summary: "stale again"
    };
    history.shrinkMessagesForProviderPayload(200);
    expect(historyState(history).stickyCompactionSummary).toBeNull();
  });

  it("commits payload shrink so the next submit cannot re-inflate a failing request", () => {
    const history = new HistoryManager(
      "test",
      new AgentEventEmitter(),
      makeGateway() as any,
      async (role) => ({ role, modelId: "test-model", source: "default" as const }),
      1_000_000
    );
    const original: Array<{ role: "user" | "assistant"; content: string }> = [];
    for (let i = 0; i < 30; i++) {
      original.push({ role: i % 2 === 0 ? "user" : "assistant", content: `turn ${i}` });
    }
    history.setHistory([...original]);
    history.retainRecentMessagesForPayload("payload too large", 10);
    const compactedLength = history.getHistory().length;
    expect(compactedLength).toBeLessThan(original.length);

    expect(history.commitPayloadShrinkAsDurable()).toBe(true);
    expect(history.restoreShrunkPayloadHistory()).toBe(false);
    expect(history.getHistory()).toHaveLength(compactedLength);
    // Second commit is a no-op once the backup is gone.
    expect(history.commitPayloadShrinkAsDurable()).toBe(false);
  });

  it("drops the shrink backup when semantic compaction durably rewrites history", async () => {
    const history = new HistoryManager(
      "test",
      new AgentEventEmitter(),
      makeGateway() as any,
      async (role) => ({ role, modelId: "test-model", source: "default" as const }),
      1_000_000
    );
    const messages: Array<{ role: "user" | "assistant"; content: string }> = [];
    for (let i = 0; i < 60; i++) {
      messages.push({
        role: i % 2 === 0 ? "user" : "assistant",
        content: `turn ${i} ${"x".repeat(200)}`
      });
    }
    history.setHistory([...messages]);
    history.retainRecentMessagesForPayload("payload too large", 40);

    await history.maybeCompactHistory("main", 1, { force: true, keepRecentTurns: 8 });
    const compactedLength = history.getHistory().length;

    // The pre-shrink snapshot is stale once compaction rewrote history —
    // restoring it would resurrect the uncompacted messages.
    expect(history.restoreShrunkPayloadHistory()).toBe(false);
    expect(history.getHistory()).toHaveLength(compactedLength);
  });

  it("keeps messages appended during the compaction await (M12)", async () => {
    const historyRef: { current?: HistoryManager } = {};
    const gateway = {
      async *streamChatCompletion(): AsyncGenerator<ChatCompletionChunk> {
        historyRef.current!.addMessage({ role: "user", content: "appended-during-bridge" });
        yield {
          choices: [
            {
              index: 0,
              delta: { content: "STATUS: compacted\nGoal: keep going" },
              finish_reason: null
            }
          ]
        };
        yield {
          choices: [{ index: 0, delta: {}, finish_reason: "stop" }]
        };
      }
    };
    const history = new HistoryManager(
      "test",
      new AgentEventEmitter(),
      gateway as any,
      async (role) => ({ role, modelId: "test-model", source: "default" as const }),
      1_000_000
    );
    historyRef.current = history;
    const messages: Array<{ role: "user" | "assistant"; content: string }> = [];
    for (let i = 0; i < 60; i++) {
      messages.push({
        role: i % 2 === 0 ? "user" : "assistant",
        content: `turn ${i} ${"x".repeat(200)}`
      });
    }
    history.setHistory([...messages]);

    const result = await history.maybeCompactHistory("main", 1, {
      force: true,
      keepRecentTurns: 8,
      bridgeTurn: liveBridgeTurn() as any
    });
    expect(result.compacted).toBe(true);
    expect(
      history.getHistory().some((message) => message.content === "appended-during-bridge")
    ).toBe(true);
  });

  it("strips orphaned assistant tool calls without leaking tool syntax into context", async () => {
    const history = new HistoryManager(
      "test",
      new AgentEventEmitter(),
      makeGateway() as any,
      async (role) => ({ role, modelId: "test-model", source: "default" as const }),
      1_000_000
    );

    history.setHistory([
      {
        role: "assistant",
        content: "",
        tool_calls: [
          {
            id: "call_1",
            type: "function",
            function: { name: "workspace_read", arguments: '{"path":"src/app.ts"}' }
          }
        ]
      },
      { role: "user", content: "what did you find?" }
    ]);

    const requestMessages = await history.buildRequestMessages("system prompt");
    const joined = requestMessages.map((message) => String(message.content ?? "")).join("\n");
    expect(requestMessages.some((message) => message.tool_calls?.length)).toBe(false);
    expect(joined).not.toContain("Tool calls made in this assistant turn");
    expect(joined).not.toContain("workspace_read");
  });

  it("preserves a mixed tool turn when a system nudge is interleaved between results", async () => {
    const history = new HistoryManager(
      "test",
      new AgentEventEmitter(),
      makeGateway() as any,
      async (role) => ({ role, modelId: "test-model", source: "default" as const }),
      1_000_000
    );

    history.setHistory([
      {
        role: "assistant",
        content: "",
        tool_calls: [
          {
            id: "call_regular",
            type: "function",
            function: { name: "workspace_read", arguments: '{"path":"src/app.ts"}' }
          },
          {
            id: "call_spawn",
            type: "function",
            function: { name: "spawn_subagent", arguments: '{"goal":"build feature"}' }
          }
        ]
      },
      { role: "tool", tool_call_id: "call_regular", content: "file contents" },
      // A system nudge lands between the regular and spawn tool results — the
      // exact shape mixed regular+spawn turns produce in practice.
      { role: "system", content: "[SYSTEM: sub-agents completed, continue.]" },
      { role: "tool", tool_call_id: "call_spawn", content: "sub-agent done" },
      { role: "user", content: "what changed?" }
    ]);

    const requestMessages = await history.buildRequestMessages("system prompt");

    // The structured tool turn survives: the assistant keeps both tool_calls and
    // both tool results are present (contiguous, right after the assistant).
    const assistant = requestMessages.find((m) => m.role === "assistant" && m.tool_calls?.length);
    expect(assistant?.tool_calls?.map((c) => c.id)).toEqual(["call_regular", "call_spawn"]);
    const toolResultIds = requestMessages
      .filter((m) => m.role === "tool")
      .map((m) => m.tool_call_id);
    expect(toolResultIds).toEqual(["call_regular", "call_spawn"]);

    const assistantIdx = requestMessages.indexOf(assistant!);
    expect(requestMessages[assistantIdx + 1]?.role).toBe("tool");
    expect(requestMessages[assistantIdx + 2]?.role).toBe("tool");
  });

  it("scrubs previously leaked tool-call transcript text from saved assistant content", async () => {
    const history = new HistoryManager(
      "test",
      new AgentEventEmitter(),
      makeGateway() as any,
      async (role) => ({ role, modelId: "test-model", source: "default" as const }),
      1_000_000
    );

    history.setHistory([
      {
        role: "assistant",
        content:
          'The page is loading.\n[Tool calls made in this assistant turn:]\nmcp_playwright_browser_navigate({"url":"http://localhost:8080"})\nshell_wait({"task_id":"shell_123","timeout_ms":3000})\nNow I will inspect the screenshot.'
      },
      { role: "user", content: "continue" }
    ]);

    const requestMessages = await history.buildRequestMessages("system prompt");
    const joined = requestMessages.map((message) => String(message.content ?? "")).join("\n");

    expect(joined).toContain("The page is loading.");
    expect(joined).toContain("Now I will inspect the screenshot.");
    expect(joined).not.toContain("Tool calls made in this assistant turn");
    expect(joined).not.toContain("mcp_playwright_browser_navigate");
    expect(joined).not.toContain("shell_wait");
  });
});

describe("HistoryManager optimization epochs (KV/prefix-cache stability)", () => {
  function makeHistoryManager() {
    return new HistoryManager(
      "test",
      new AgentEventEmitter(),
      makeGateway() as any,
      async (role) => ({ role, modelId: "test-model", source: "default" as const }),
      1_000_000
    );
  }

  function readTurn(callId: string, path: string, content: string) {
    return [
      {
        role: "assistant" as const,
        tool_calls: [
          {
            id: callId,
            type: "function" as const,
            function: { name: "workspace_read", arguments: JSON.stringify({ path }) }
          }
        ]
      },
      { role: "tool" as const, tool_call_id: callId, content }
    ];
  }

  it("keeps old-message renders byte-stable between epochs after a file re-read", async () => {
    const history = makeHistoryManager();
    const bigContent = "x".repeat(1_000);
    history.setHistory([
      { role: "user", content: "look at the file" },
      ...readTurn("call_1", "src/app.ts", bigContent)
    ]);

    // First build establishes the optimization checkpoint.
    const first = await history.buildRequestMessages("sys");
    const firstRead = first.find((m) => m.tool_call_id === "call_1");
    expect(firstRead?.content).toBe(bigContent);

    // A re-read of the same file would (without epoch gating) immediately
    // prune the older read — mutating an old message and breaking the
    // provider's prefix cache mid-conversation. Within the same epoch the
    // older read must stay byte-identical.
    for (const msg of readTurn("call_2", "src/app.ts", bigContent + "v2")) {
      history.addMessage(msg);
    }
    const second = await history.buildRequestMessages("sys");
    const secondRead = second.find((m) => m.tool_call_id === "call_1");
    expect(secondRead?.content).toBe(bigContent);

    // After enough semantic turns the next epoch begins. The OLD read was
    // already served as full content — stubbing it now would rewrite the
    // cached prefix (soak: f_keep ~0.6–0.8). Keep it byte-stable; the newer
    // read at call_2 already carries the changed bytes for the model.
    for (let i = 0; i < 9; i++) {
      history.addMessage({ role: "user", content: `turn ${i}` });
    }
    const third = await history.buildRequestMessages("sys");
    const thirdRead = third.find((m) => m.tool_call_id === "call_1");
    expect(String(thirdRead?.content)).toBe(bigContent);
    const newerRead = third.find((m) => m.tool_call_id === "call_2");
    expect(String(newerRead?.content)).toBe(bigContent + "v2");
  });

  it("recomputes optimizations immediately after a structural rewrite", async () => {
    const history = makeHistoryManager();
    const bigContent = "y".repeat(1_000);
    history.setHistory([
      { role: "user", content: "start" },
      ...readTurn("call_1", "a.ts", bigContent),
      ...readTurn("call_2", "a.ts", bigContent + "v2")
    ]);

    // setHistory bumps the structure version, so the very first build already
    // reflects the dedup (no stale checkpoint survives structural rewrites).
    const built = await history.buildRequestMessages("sys");
    const olderRead = built.find((m) => m.tool_call_id === "call_1");
    // Content differs (v2 suffix), so the OLD read is stubbed (backward dedup for changed content).
    expect(String(olderRead?.content)).toContain("pruned");
    expect(String(olderRead?.content)).toContain("modified");
  });
});

describe("HistoryManager image attachments", () => {
  const RED_PNG = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    "base64"
  );

  async function makeAttachment() {
    const { writeFile } = await import("node:fs/promises");
    const path = await import("node:path");
    const dir = await makeTempDir("mokun-hm-img-");
    const imgPath = path.join(dir, "red.png");
    await writeFile(imgPath, RED_PNG);
    return {
      id: "att-1",
      sessionId: "s",
      originalPath: imgPath,
      tempPath: imgPath,
      mimeType: "image/png" as const,
      extension: ".png" as const,
      sizeBytes: RED_PNG.length,
      width: 1,
      height: 1,
      createdAt: Date.now()
    };
  }

  function makeHistory() {
    return new HistoryManager(
      "test",
      new AgentEventEmitter(),
      makeGateway() as any,
      async (role) => ({ role, modelId: "test-model", source: "default" as const }),
      10_000
    );
  }

  const hasImage = (messages: Array<{ content?: unknown }>) =>
    messages.some(
      (m) =>
        Array.isArray(m.content) &&
        (m.content as Array<{ type: string }>).some((c) => c.type === "image_url")
    );

  it("keeps the image across repeated request builds (compaction/payload rebuilds)", async () => {
    const history = makeHistory();
    history.addAttachments([await makeAttachment()]);
    history.addMessage({ role: "user", content: "what color is this?" });

    // The orchestrator rebuilds the request several times before the provider
    // call (post-compaction, payload-too-large recompute). Every build must
    // carry the image — the old behavior cleared attachments after the first
    // build, so long sessions silently lost vision.
    const first = await history.buildRequestMessages("sys");
    history.addMessage({ role: "system", content: "[nudge] compaction happened" });
    const second = await history.buildRequestMessages("sys");

    expect(hasImage(first)).toBe(true);
    expect(hasImage(second)).toBe(true);
  });

  it("injects the run's image only into the message it was sent with, never a steered one", async () => {
    const imageCount = (messages: Array<{ content?: unknown }>) =>
      messages.filter(
        (m) =>
          Array.isArray(m.content) &&
          (m.content as Array<{ type: string }>).some((c) => c.type === "image_url")
      ).length;
    for (const order of ["message-first", "attachments-first"] as const) {
      const history = makeHistory();
      if (order === "message-first") {
        history.addMessage({ role: "user", content: "what color is this?" });
        history.addAttachments([await makeAttachment()]);
      } else {
        history.addAttachments([await makeAttachment()]);
        history.addMessage({ role: "user", content: "what color is this?" });
      }
      const first = await history.buildRequestMessages("sys");
      history.addMessage({
        role: "assistant",
        content: "",
        tool_calls: [
          { id: "c1", type: "function", function: { name: "workspace_ls", arguments: "{}" } }
        ]
      });
      history.addMessage({ role: "tool", content: "listing", tool_call_id: "c1" });
      history.addMessage({ role: "user", content: "also check the border" });
      const second = await history.buildRequestMessages("sys");

      expect(imageCount(second), order).toBe(1);
      const steered = second.find((m) => m.content === "also check the border");
      expect(steered, order).toBeDefined();
      // Append-only: the first request is a byte-identical prefix of the second.
      expect(JSON.stringify(second.slice(0, first.length)), order).toBe(JSON.stringify(first));
    }
  });

  it("keeps the image on tool-loop turns where the last message is not a user message", async () => {
    const history = makeHistory();
    history.addAttachments([await makeAttachment()]);
    history.addMessage({ role: "user", content: "what color is this?" });
    await history.buildRequestMessages("sys");

    history.addMessage({
      role: "assistant",
      content: "",
      tool_calls: [
        { id: "c1", type: "function", function: { name: "workspace_ls", arguments: "{}" } }
      ]
    });
    history.addMessage({ role: "tool", content: "listing", tool_call_id: "c1" });

    const toolTurnBuild = await history.buildRequestMessages("sys");
    expect(hasImage(toolTurnBuild)).toBe(true);
  });

  it("freezes served image on the prior user turn after pending attachments clear (R2)", async () => {
    const history = makeHistory();
    history.addAttachments([await makeAttachment()]);
    history.addMessage({ role: "user", content: "what color is this?" });
    await history.buildRequestMessages("sys");

    history.addMessage({ role: "assistant", content: "Red" });
    history.clearPendingAttachments();
    history.addMessage({ role: "user", content: "unrelated follow-up without image" });

    const next = await history.buildRequestMessages("sys");
    const textOf = (content: unknown) =>
      typeof content === "string"
        ? content
        : Array.isArray(content)
          ? content
              .filter((b) => typeof b === "object" && b && (b as { type?: string }).type === "text")
              .map((b) => (b as { text?: string }).text ?? "")
              .join("")
          : "";
    const imageUser = next.find(
      (m) => m.role === "user" && textOf(m.content).includes("what color")
    );
    const followUp = next.find(
      (m) => m.role === "user" && textOf(m.content).includes("unrelated follow-up")
    );
    expect(imageUser && hasImage([imageUser])).toBe(true);
    expect(followUp && hasImage([followUp])).toBe(false);
  });
});

describe("HistoryManager reasoning demotion across model families", () => {
  function makeHistory() {
    return new HistoryManager(
      "test",
      new AgentEventEmitter(),
      {
        async createChatCompletion() {
          return { choices: [{ message: { content: "" } }] };
        }
      } as any,
      async (role) => ({ role, modelId: "test-model", source: "default" as const }),
      10_000
    );
  }

  it("replays reasoning_content untouched while the family stays the same", async () => {
    const history = makeHistory();
    history.noteProviderPromptTokens(100, "qwen3-32b");
    history.addMessage({
      role: "assistant",
      content: "answer",
      reasoning_content: "chain of thought"
    });
    history.noteProviderPromptTokens(100, "qwen3.6-30b-a3b");
    const built = await history.buildRequestMessages("sys");
    const assistant = built.find((m) => m.role === "assistant");
    expect(assistant?.reasoning_content).toBe("chain of thought");
  });

  it("demotes stored reasoning into content once the family changes", async () => {
    const history = makeHistory();
    history.noteProviderPromptTokens(100, "qwen3-32b");
    history.addMessage({
      role: "assistant",
      content: "answer",
      reasoning_content: "chain of thought"
    });
    history.noteProviderPromptTokens(100, "claude-opus-5");
    const built = await history.buildRequestMessages("sys");
    const assistant = built.find((m) => m.role === "assistant");
    expect(assistant?.reasoning_content).toBeUndefined();
    // Anthropic gets it as bare prose — a wrapper trips the reasoning classifier.
    expect(String(assistant?.content)).toBe("chain of thought\n\nanswer");
  });

  it("stays demoted after switching back, instead of rewriting the prefix twice", async () => {
    const history = makeHistory();
    history.noteProviderPromptTokens(100, "qwen3-32b");
    history.addMessage({
      role: "assistant",
      content: "answer",
      reasoning_content: "chain of thought"
    });
    history.noteProviderPromptTokens(100, "claude-opus-5");
    await history.buildRequestMessages("sys");
    history.noteProviderPromptTokens(100, "qwen3-32b");
    const built = await history.buildRequestMessages("sys");
    const assistant = built.find((m) => m.role === "assistant");
    expect(assistant?.reasoning_content).toBeUndefined();
    expect(String(assistant?.content)).toContain("<think>");
  });
});

describe("HistoryManager.addSystemNoticeOnce", () => {
  const makeHistory = () =>
    new HistoryManager(
      "test",
      new AgentEventEmitter(),
      makeGateway() as any,
      async (role) => ({ role, modelId: "test-model", source: "default" as const }),
      10_000
    );

  it("appends the first notice and suppresses an identical repeat", () => {
    const history = makeHistory();
    history.setHistory([{ role: "user", content: "go" }]);

    expect(history.addSystemNoticeOnce("[WORKSPACE WRITE LEDGER] saved a.ts")).toBe(true);
    expect(history.addSystemNoticeOnce("[WORKSPACE WRITE LEDGER] saved a.ts")).toBe(false);

    const notices = history
      .getHistory()
      .filter((m) => m.role === "system" && String(m.content).includes("WRITE LEDGER"));
    expect(notices).toHaveLength(1);
  });

  it("appends a CHANGED snapshot and leaves the earlier one in place", () => {
    const history = makeHistory();
    history.setHistory([{ role: "user", content: "go" }]);

    history.addSystemNoticeOnce("[WORKSPACE WRITE LEDGER] saved a.ts");
    history.addMessage({ role: "assistant", content: "working" });
    expect(history.addSystemNoticeOnce("[WORKSPACE WRITE LEDGER] saved a.ts, b.ts")).toBe(true);

    // Append-only: the already-sent bytes must not be rewritten, or the whole
    // KV prefix after them re-prefills. Durable notices store the wrapped
    // (control-audience) form — assert the real stored bytes so a future change
    // to how they render is caught here.
    const contents = history.getHistory().map((m) => String(m.content));
    expect(contents).toEqual([
      "go",
      prepareControlInjection("[WORKSPACE WRITE LEDGER] saved a.ts"),
      "working",
      prepareControlInjection("[WORKSPACE WRITE LEDGER] saved a.ts, b.ts")
    ]);
    // The earlier snapshot is untouched; only the new one is appended.
    expect(contents[1]).toBe(prepareControlInjection("[WORKSPACE WRITE LEDGER] saved a.ts"));
  });

  it("suppresses a repeat even when other messages came in between", () => {
    const history = makeHistory();
    history.setHistory([{ role: "user", content: "go" }]);

    history.addSystemNoticeOnce("[AUTO VERIFY] ok");
    history.addMessage({ role: "assistant", content: "step" });
    history.addMessage({ role: "tool", content: "result", tool_call_id: "t1" });
    expect(history.addSystemNoticeOnce("[AUTO VERIFY] ok")).toBe(false);

    expect(history.getHistory().filter((m) => m.role === "system")).toHaveLength(1);
  });

  it("remembers the origin a writer gives, also for a notice already in history", () => {
    const history = makeHistory();
    const restored = prepareControlInjection("## Project Knowledge\n- seeds live in plots.json");
    history.setHistory([
      { role: "user", content: "go" },
      { role: "system", content: restored }
    ]);

    expect(
      history.addSystemNoticeOnce("## Project Knowledge\n- seeds live in plots.json", {
        origin: "memory"
      })
    ).toBe(false);
    history.addSystemNoticeOnce("Calendar date updated:\n2031-04-02", {
      origin: "session_context"
    });
    history.addSystemNoticeOnce("[AUTO VERIFY] ok");

    const served = history.getHistory().map((m) => String(m.content));
    expect(served.map((content) => history.noticeOriginOf(content))).toEqual([
      undefined,
      "memory",
      "session_context",
      undefined
    ]);

    history.setHistory([{ role: "user", content: "fresh" }]);
    expect(history.noticeOriginOf(restored)).toBeUndefined();
  });
});

describe("bridge compaction side effects", () => {
  const longHistory = () => [
    { role: "user" as const, content: "Build a small planner" },
    ...Array.from({ length: 36 }, (_, index) => ({
      role: index % 2 === 0 ? ("assistant" as const) : ("user" as const),
      content: `middle ${index} ${"x".repeat(200)}`
    }))
  ];

  it("does not commit a second bridge when a listener throws after the first", async () => {
    const emitter = new AgentEventEmitter();
    emitter.on((event) => {
      if (event.type === "context_compacted") throw new Error("listener failed");
    });
    const history = new HistoryManager(
      "test",
      emitter,
      makeGateway("## Goal\n- planner\n\n## Next Steps\n- go") as any,
      async (role) => ({ role, modelId: "test-model", source: "default" as const }),
      1
    );
    history.setHistory(longHistory());

    const result = await history.maybeCompactHistory("main", 1, {
      bridgeTurn: liveBridgeTurn() as any
    });

    expect(result.compacted).toBe(true);
    const bridges = history
      .getHistory()
      .filter((message) => String(message.content).includes("INTERMEDIATE CONTEXT BRIDGE"));
    expect(bridges).toHaveLength(1);
  });

  it("leaves history untouched when the run is cancelled during the bridge call", async () => {
    const controller = new AbortController();
    const gateway = {
      // eslint-disable-next-line require-yield
      async *streamChatCompletion(
        _request: unknown,
        _hooks: unknown,
        signal?: AbortSignal
      ): AsyncGenerator<ChatCompletionChunk> {
        await new Promise<void>((_resolve, reject) => {
          if (signal?.aborted) reject(new Error("aborted"));
          signal?.addEventListener("abort", () => reject(new Error("aborted")));
          controller.abort();
        });
      }
    };
    const history = new HistoryManager(
      "test",
      new AgentEventEmitter(),
      gateway as any,
      async (role) => ({ role, modelId: "test-model", source: "default" as const }),
      1
    );
    history.setHistory(longHistory());
    const before = history.getHistory().length;

    const result = await history.maybeCompactHistory("main", 1, {
      bridgeTurn: liveBridgeTurn({ abortSignal: controller.signal }) as any
    });

    expect(result.compacted).toBe(false);
    expect(history.getHistory()).toHaveLength(before);
  });
});

describe("context epoch notices in history", () => {
  const makeHistory = () =>
    new HistoryManager(
      "test",
      new AgentEventEmitter(),
      makeGateway() as any,
      async (role) => ({ role, modelId: "test-model", source: "default" as const }),
      10_000
    );

  it("states a value again when it returns after a different one was announced", async () => {
    let folder = "none";
    const source = defineContextSource({
      key: "mokun/stub-folder",
      load: () => folder,
      renderBaseline: (value) => `BASE:${value}`,
      renderUpdate: (_previous, current) => `[WORKING FOLDER] now ${current}`
    });
    const controller = createContextEpochController(
      createContextSourceRegistry([source]),
      () => "e1"
    );
    const history = makeHistory();
    history.setHistory([{ role: "user", content: "go" }]);

    await controller.admitAtBoundary(history);
    for (const next of ["F", "none", "F"]) {
      folder = next;
      history.addMessage({ role: "assistant", content: `turn ${next}` });
      await controller.admitAtBoundary(history);
    }

    const notices = history
      .getHistory()
      .filter((message) => message.role === "system")
      .map((message) => String(message.content));
    expect(notices).toHaveLength(3);
    expect(notices.at(-1)).toContain("now F");
  });

  it("does not repeat a notice that is already the latest system message", () => {
    const history = makeHistory();
    history.setHistory([{ role: "user", content: "go" }]);

    expect(history.addSystemNoticeOnce("[WORKING FOLDER] now F", { latestOnly: true })).toBe(true);
    history.addMessage({ role: "assistant", content: "step" });
    expect(history.addSystemNoticeOnce("[WORKING FOLDER] now F", { latestOnly: true })).toBe(false);
  });
});

describe("HistoryManager provider continuation hand-off", () => {
  it("attaches the model call's continuation to exactly one assistant message", () => {
    const history = new HistoryManager(
      "test",
      new AgentEventEmitter(),
      makeGateway() as any,
      async (role) => ({ role, modelId: "test-model", source: "default" as const }),
      10_000
    );
    let pending: ProviderContinuation[] | undefined = [
      { wire: "openai-responses", origin: "o", items: [{ id: "rs_1" }] }
    ];
    history.assistantContinuationSource = () => {
      const taken = pending;
      pending = undefined;
      return taken;
    };
    history.addMessage({ role: "user", content: "q" });
    // A synthetic harness reply never takes the model call's signed state.
    history.addMessage({ role: "assistant", content: "harness stop" });
    history.addMessage({ role: "assistant", content: "a", reasoning_content: "why" });
    history.addMessage({ role: "assistant", content: "b", reasoning_content: "again" });
    const [, synthetic, first, second] = history.getHistory();
    expect(synthetic?.continuation).toBeUndefined();
    expect(first?.continuation?.[0]?.items).toEqual([{ id: "rs_1" }]);
    expect(second?.continuation).toBeUndefined();
  });
});
