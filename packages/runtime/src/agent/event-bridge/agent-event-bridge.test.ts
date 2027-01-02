import { describe, expect, it } from "vitest";

import { AgentEventBridge } from "./agent-event-bridge.js";
import { ProviderNetworkError } from "../../provider/openai-error-mapping.js";
import { AgentStore } from "../store/agent-store.js";
import { localizeWireMessages } from "../presentation/localize-wire.js";
import { renderStepPhrase } from "../../display-catalog/step-phrases.js";
import { openTurnTranscriptSeed } from "./event-bridge-turn-presentation.js";
import type { AgentEventHandler, AnyAgentEvent, EventSubscription } from "../events.js";

class FakeOrchestrator {
  private handler: AgentEventHandler | null = null;

  on(handler: AgentEventHandler): EventSubscription {
    this.handler = handler;
    return {
      unsubscribe: () => {
        this.handler = null;
      }
    };
  }

  emit(event: AnyAgentEvent): void {
    this.handler?.(event);
  }

  getQaGateState(): Record<string, unknown> | undefined {
    return undefined;
  }

  getEvidenceLedger(): undefined {
    return undefined;
  }

  getSlicePlanActive(): boolean {
    return false;
  }
}

function createBridgeHarness(): {
  store: AgentStore;
  orchestrator: FakeOrchestrator;
  bridge: AgentEventBridge;
} {
  const store = new AgentStore({ messages: [] });
  const orchestrator = new FakeOrchestrator();
  const bridge = new AgentEventBridge(
    orchestrator as never,
    store,
    0,
    {},
    undefined,
    undefined,
    null
  );
  bridge.attach();
  return { store, orchestrator, bridge };
}

describe("AgentEventBridge streaming tool identity", () => {
  it("keeps an unchanged streamed tool call's message and rail step identical across flushes", () => {
    const { store, orchestrator } = createBridgeHarness();
    const toolCall = {
      id: "call-read",
      type: "function" as const,
      function: { name: "workspace_read", arguments: '{"path":"src/app.ts"}' }
    };
    orchestrator.emit({ type: "turn_started", orchestratorId: "main" });
    orchestrator.emit({ type: "content", orchestratorId: "main", toolCalls: [toolCall] });
    const firstMessage = store.getState().messages.find((m) => m.toolCallId === "call-read");
    const firstStep = store
      .getState()
      .liveTurnPresentation?.steps.find((s) => s.toolCallId === "call-read");
    expect(firstMessage).toBeDefined();
    expect(firstStep).toBeDefined();

    // Providers repeat every call on each content event; nothing changed here.
    orchestrator.emit({
      type: "content",
      orchestratorId: "main",
      content: "more",
      toolCalls: [toolCall]
    });
    const secondMessage = store.getState().messages.find((m) => m.toolCallId === "call-read");
    const secondStep = store
      .getState()
      .liveTurnPresentation?.steps.find((s) => s.toolCallId === "call-read");
    expect(secondMessage).toBe(firstMessage);
    expect(secondStep).toBe(firstStep);

    orchestrator.emit({
      type: "content",
      orchestratorId: "main",
      toolCalls: [
        { ...toolCall, function: { ...toolCall.function, arguments: '{"path":"src/b.ts"}' } }
      ]
    });
    const updated = store.getState().messages.find((m) => m.toolCallId === "call-read");
    expect(updated).not.toBe(firstMessage);
    expect(firstMessage?.presentation?.startedAt).toEqual(expect.any(Number));
    expect(updated?.presentation?.startedAt).toBe(firstMessage?.presentation?.startedAt);
  });
});

describe("AgentEventBridge streaming preservation", () => {
  it("shows a tool placeholder as soon as a tool call streams in", () => {
    const { store, orchestrator } = createBridgeHarness();

    orchestrator.emit({ type: "turn_started", orchestratorId: "main" });
    orchestrator.emit({
      type: "content",
      orchestratorId: "main",
      reasoningContent: "I should create the deck file first.",
      toolCalls: [
        {
          id: "call-create",
          type: "function",
          function: {
            name: "workspace_create",
            arguments: '{"path":"artifacts/deck.pptx"'
          }
        }
      ]
    });

    const messages = store.getState().messages;
    const assistantMessages = messages.filter((message) => message.role === "assistant");
    const toolMessages = messages.filter((message) => message.role === "tool");
    expect(assistantMessages).toHaveLength(1);
    expect(assistantMessages[0]?.reasoning).toBe("I should create the deck file first.");
    expect(toolMessages).toHaveLength(1);
    expect(toolMessages[0]?.toolName).toBe("workspace_create");
    expect(toolMessages[0]?.toolCallId).toBe("call-create");
    expect(toolMessages[0]?.presentation?.kind).toBe("tool");
    expect(toolMessages[0]?.presentation?.phase).toBe("running");
    expect(toolMessages[0]?.text).toMatch(/…|\.\.\./);
    expect(assistantMessages[0]!.order).toBeLessThan(toolMessages[0]!.order);
    expect(store.getState().activeTool).toBe("workspace_create");
    expect(store.getState().activeToolCallId).toBe("call-create");
  });

  it("finalizes an in-flight tool as cancelled across live, transcript, and restore projections", () => {
    const { store, orchestrator, bridge } = createBridgeHarness();

    orchestrator.emit({ type: "turn_started", orchestratorId: "main" });
    orchestrator.emit({
      type: "content",
      orchestratorId: "main",
      toolCalls: [
        {
          id: "call-analysis",
          type: "function",
          function: {
            name: "run_analysis",
            arguments: '{"file":"uploads/current.csv","code":"result = df.head()"}'
          }
        }
      ]
    });

    bridge.cancelInFlightTools();
    const cancelledTool = store
      .getState()
      .messages.find((message) => message.toolCallId === "call-analysis");
    expect(cancelledTool?.presentation?.phase).toBe("cancelled");
    expect(cancelledTool?.modelText).toBe("[run_analysis stopped before it finished: no result]");
    expect(store.getState().liveTurnPresentation?.steps).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ toolCallId: "call-analysis", phase: "cancelled" })
      ])
    );

    bridge.finalizeUserTurnPresentation("cancelled");
    const assistant = [...store.getState().messages]
      .reverse()
      .find((message) => message.role === "assistant");
    expect(assistant?.turnPresentation?.steps).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ toolCallId: "call-analysis", phase: "cancelled" })
      ])
    );

    store.clearToolCallRecords();
    store.reprojectToolCallRecordsFromLog();
    expect(store.getState().toolCallRecords).toEqual([
      expect.objectContaining({ id: "call-analysis", status: "cancelled" })
    ]);

    // A late provider result must not resurrect the cancelled row.
    orchestrator.emit({
      type: "tool_result",
      orchestratorId: "main",
      toolName: "run_analysis",
      toolCallId: "call-analysis",
      output: JSON.stringify({ success: true, result: { rows: 1 } })
    });
    expect(
      store.getState().messages.filter((message) => message.toolCallId === "call-analysis")
    ).toHaveLength(1);
    expect(
      store.getState().messages.find((message) => message.toolCallId === "call-analysis")
        ?.presentation?.phase
    ).toBe("cancelled");
  });

  it("keeps streamed answer text out of the turn stub until the turn ends", () => {
    const { store, orchestrator } = createBridgeHarness();

    orchestrator.emit({ type: "turn_started", orchestratorId: "main" });
    orchestrator.emit({
      type: "content",
      orchestratorId: "main",
      content: "Let me check the file."
    });
    orchestrator.emit({
      type: "content",
      orchestratorId: "main",
      toolCalls: [
        {
          id: "call-read",
          type: "function",
          function: { name: "workspace_read", arguments: '{"path":"src/app.ts"}' }
        }
      ]
    });

    // The stub anchors the turn but must not freeze the streamed prefix —
    // otherwise the same text renders twice (timeline + streaming row).
    const stub = store.getState().messages.find((message) => message.role === "assistant");
    expect(stub?.text).toBe("");
    expect(store.getState().streamingText).toBe("Let me check the file.");

    orchestrator.emit({
      type: "turn_ended",
      orchestratorId: "main",
      content: "Let me check the file.",
      toolCalls: [
        {
          id: "call-read",
          type: "function",
          function: { name: "workspace_read", arguments: '{"path":"src/app.ts"}' }
        }
      ]
    });

    const finalized = store.getState().messages.filter((message) => message.role === "assistant");
    expect(finalized).toHaveLength(1);
    expect(finalized[0]?.text).toBe("Let me check the file.");
    expect(store.getState().streamingText).toBeNull();
    // The rail names the row it paints, so clients leave that row out by id.
    const answer = store
      .getState()
      .liveTurnPresentation?.steps.find((step) => step.kind === "answer");
    expect(answer?.messageId).toBe(finalized[0]?.id);
  });

  it("keeps the answer written beside follow-up chips off the rail", () => {
    const { store, orchestrator } = createBridgeHarness();
    orchestrator.emit({ type: "turn_started", orchestratorId: "main" });
    orchestrator.emit({
      type: "turn_ended",
      orchestratorId: "main",
      content: "Tomorrow: rain, 7 °C.",
      toolCalls: [
        {
          id: "call-chips",
          type: "function",
          function: { name: "suggest_followups", arguments: '{"suggestions":["And Monday?"]}' }
        }
      ]
    });
    const answer = store.getState().messages.find((message) => message.role === "assistant");
    expect(answer?.text).toBe("Tomorrow: rain, 7 °C.");
    expect(
      store.getState().liveTurnPresentation?.steps.some((step) => step.kind === "answer") ?? false
    ).toBe(false);
  });

  it("shows the stream's last delta on streamingText before the turn ends", () => {
    const { store, orchestrator } = createBridgeHarness();
    const seen: Array<string | null> = [];
    store.subscribe((state) => {
      if (seen.at(-1) !== state.streamingText) seen.push(state.streamingText);
    });

    orchestrator.emit({ type: "turn_started", orchestratorId: "main" });
    orchestrator.emit({ type: "content", orchestratorId: "main", content: "Take an umbrella" });
    // Inside the throttle window: this delta waits for the next flush.
    orchestrator.emit({
      type: "content",
      orchestratorId: "main",
      content: "Take an umbrella with you."
    });
    orchestrator.emit({
      type: "turn_ended",
      orchestratorId: "main",
      content: "Take an umbrella with you."
    });

    // A subscriber following the live stream (talk speaks it) sees the whole answer before the commit.
    expect(seen).toContain("Take an umbrella with you.");
    expect(store.getState().streamingText).toBeNull();
    const answer = store.getState().messages.find((message) => message.role === "assistant");
    expect(answer?.text).toBe("Take an umbrella with you.");
  });

  it("puts the harness stop code on the committed final message", () => {
    const { store, orchestrator } = createBridgeHarness();
    orchestrator.emit({ type: "turn_started", orchestratorId: "main" });
    orchestrator.emit({
      type: "turn_ended",
      orchestratorId: "main",
      content: "Maximum turn limit reached (40).",
      toolCalls: [],
      stopCode: "max_turns"
    });
    const finalMessage = store
      .getState()
      .messages.filter((message) => message.role === "assistant")
      .at(-1);
    expect(finalMessage?.stopCode).toBe("max_turns");
  });

  it("marks the plan-mode final answer so the approval card has one owner", () => {
    const { store, orchestrator } = createBridgeHarness();
    store.setState((prev) => ({ ...prev, approvalMode: "plan" }));
    orchestrator.emit({ type: "turn_started", orchestratorId: "main" });
    orchestrator.emit({
      type: "turn_ended",
      orchestratorId: "main",
      content: "Plan: rename the file.",
      toolCalls: []
    });
    expect(store.getState().messages.at(-1)?.planApproval).toBe(true);
  });

  it("does not mark outside plan mode or a mid-tool commit", () => {
    const ordinary = createBridgeHarness();
    ordinary.orchestrator.emit({ type: "turn_started", orchestratorId: "main" });
    ordinary.orchestrator.emit({
      type: "turn_ended",
      orchestratorId: "main",
      content: "Done.",
      toolCalls: []
    });
    expect(ordinary.store.getState().messages.at(-1)?.planApproval).toBeUndefined();

    const midTool = createBridgeHarness();
    midTool.store.setState((prev) => ({ ...prev, approvalMode: "plan" }));
    midTool.orchestrator.emit({ type: "turn_started", orchestratorId: "main" });
    midTool.orchestrator.emit({
      type: "turn_ended",
      orchestratorId: "main",
      content: "Checking the file.",
      toolCalls: [
        {
          id: "call-read",
          type: "function",
          function: { name: "workspace_read", arguments: '{"path":"src/app.ts"}' }
        }
      ]
    });
    expect(midTool.store.getState().messages.some((message) => message.planApproval)).toBe(false);
  });

  it("does not mark a harness stop in plan mode, and retires the older plan's mark", () => {
    const { store, orchestrator } = createBridgeHarness();
    store.setState((prev) => ({ ...prev, approvalMode: "plan" }));
    const endTurn = (content: string, stopCode?: "guard_rejections") => {
      orchestrator.emit({ type: "turn_started", orchestratorId: "main" });
      orchestrator.emit({
        type: "turn_ended",
        orchestratorId: "main",
        content,
        toolCalls: [],
        ...(stopCode ? { stopCode } : {})
      });
    };
    endTurn("Plan A.");
    endTurn("Plan B.");
    const marked = () =>
      store
        .getState()
        .messages.filter((message) => message.planApproval)
        .map((message) => message.text);
    expect(marked()).toEqual(["Plan B."]);
    endTurn("Stopped: too many rejected calls.", "guard_rejections");
    expect(marked()).toEqual(["Plan B."]);
  });

  it("puts the harness blocks of the answer on the committed final message", () => {
    const { store, orchestrator } = createBridgeHarness();
    orchestrator.emit({ type: "turn_started", orchestratorId: "main" });
    orchestrator.emit({
      type: "turn_ended",
      orchestratorId: "main",
      content: "Maximum turn limit reached (40).",
      toolCalls: [],
      stopCode: "max_turns",
      harnessBlocks: [{ kind: "stop", code: "max_turns", args: { maxTurns: 40 } }]
    });
    const finalMessage = store
      .getState()
      .messages.filter((message) => message.role === "assistant")
      .at(-1);
    expect(finalMessage?.harnessBlocks).toEqual([
      { kind: "stop", code: "max_turns", args: { maxTurns: 40 } }
    ]);
  });

  it("does not treat bracketed harness errors as sub-agent stream content", () => {
    const { store, orchestrator } = createBridgeHarness();

    orchestrator.emit({ type: "turn_started", orchestratorId: "main" });
    orchestrator.emit({
      type: "content",
      orchestratorId: "main",
      content:
        "[ERROR]: You have already re-read `src/app/api/admin/settings/[id]/route.ts` after modifying it."
    });

    expect(store.getState().streamingText).toContain("already re-read");
    expect(store.getState().messages.filter((message) => message.role === "system")).toHaveLength(
      0
    );
  });

  it("keeps bracketed content as streamed text — sub-agent progress is structured", () => {
    const { store, orchestrator } = createBridgeHarness();

    orchestrator.emit({
      type: "child_added",
      orchestratorId: "main",
      childId: "planner-1",
      childName: "planner-1"
    });
    orchestrator.emit({ type: "turn_started", orchestratorId: "main" });
    orchestrator.emit({
      type: "content",
      orchestratorId: "main",
      content: "[planner-1] Investigating the failing route."
    });

    expect(store.getState().streamingText).toContain("Investigating the failing route.");
    expect(store.getState().activeSubAgents[0]?.currentAction).toBeUndefined();
    // Only the start notice — no progress row is minted from text.
    expect(store.getState().messages.filter((message) => message.role === "system")).toHaveLength(
      1
    );
  });

  it("links a spawn and a later subagent_task step to their run, live and on the stored row", () => {
    const { store, orchestrator } = createBridgeHarness();
    const spawn = {
      id: "call-spawn",
      type: "function" as const,
      function: {
        name: "spawn_subagent",
        arguments: '{"prompt":"Map the module","description":"Map"}'
      }
    };
    orchestrator.emit({ type: "turn_started", orchestratorId: "main" });
    orchestrator.emit({ type: "content", orchestratorId: "main", toolCalls: [spawn] });
    orchestrator.emit({
      type: "tool_call",
      orchestratorId: "main",
      toolName: "spawn_subagent",
      toolCallId: "call-spawn",
      arguments: spawn.function.arguments
    });
    orchestrator.emit({
      type: "child_added",
      orchestratorId: "main",
      childId: "agent-7",
      childName: "Cortado_2",
      goal: "Map",
      spawnToolCallId: "call-spawn"
    });
    const run = store.getState().messages.find((m) => m.subAgentRun)?.subAgentRun;
    expect(run).toMatchObject({ icon: "cortado", spawnToolCallId: "call-spawn" });
    expect(store.getState().activeSubAgents[0]?.icon).toBe("cortado");
    const liveStep = () =>
      store.getState().liveTurnPresentation?.steps.find((s) => s.toolCallId === "call-spawn");
    expect(liveStep()?.subAgentId).toBe("agent-7");
    expect(
      store.getState().messages.find((m) => m.toolCallId === "call-spawn")?.presentation?.subAgentId
    ).toBe("agent-7");

    orchestrator.emit({
      type: "tool_result",
      orchestratorId: "main",
      toolName: "spawn_subagent",
      toolCallId: "call-spawn",
      output: "report"
    });
    expect(liveStep()?.subAgentId).toBe("agent-7");
    expect(
      store.getState().messages.find((m) => m.toolCallId === "call-spawn")?.presentation?.subAgentId
    ).toBe("agent-7");

    const collect = { action: "wait", agent_id: "cortado_2" };
    orchestrator.emit({
      type: "tool_call",
      orchestratorId: "main",
      toolName: "subagent_task",
      toolCallId: "call-wait",
      arguments: JSON.stringify(collect)
    });
    orchestrator.emit({
      type: "tool_result",
      orchestratorId: "main",
      toolName: "subagent_task",
      toolCallId: "call-wait",
      output: "report"
    });
    expect(
      store.getState().liveTurnPresentation?.steps.find((s) => s.toolCallId === "call-wait")
        ?.subAgentId
    ).toBe("agent-7");
    expect(
      store.getState().messages.find((m) => m.toolCallId === "call-wait")?.presentation?.subAgentId
    ).toBe("agent-7");
  });

  it("records sub-agent tool progress on the run's start notice, in place", () => {
    const { store, orchestrator } = createBridgeHarness();

    orchestrator.emit({
      type: "child_added",
      orchestratorId: "main",
      childId: "Glyph",
      childName: "Glyph",
      agentType: "explore",
      goal: "Map the architecture",
      brief: "Map the architecture of the battle module and report the main loop."
    });
    const progress = (p: object) =>
      orchestrator.emit({
        type: "child_progress",
        orchestratorId: "main",
        childId: "Glyph",
        childName: "Glyph",
        progress: p as never
      });
    progress({
      kind: "tool_started",
      toolCallId: "c1",
      toolName: "workspace_read",
      argumentsJson: '{"path":"battle/game.py"}'
    });
    const live = store.getState().messages.find((m) => m.subAgentRun)?.subAgentRun;
    expect(live?.status).toBe("running");
    expect(live?.brief).toContain("report the main loop");
    expect(live?.steps).toHaveLength(1);
    expect(live?.steps[0]).toMatchObject({ toolName: "workspace_read", phase: "running" });
    expect(live?.activity).toBe(live?.steps[0]?.title);
    expect(store.getState().activeSubAgents[0]?.currentAction).toBe(live?.steps[0]?.title);

    progress({
      kind: "tool_finished",
      toolCallId: "c1",
      toolName: "workspace_read",
      argumentsJson: '{"path":"battle/game.py"}',
      failed: false
    });
    progress({
      kind: "turn",
      turn: 1,
      toolCalls: [],
      content: "",
      reasoning: "",
      usage: { promptTokens: 900, completionTokens: 40 }
    });
    orchestrator.emit({
      type: "child_finished",
      orchestratorId: "main",
      childId: "Glyph",
      childName: "Glyph",
      outcome: "completed"
    });

    const systemRows = store.getState().messages.filter((m) => m.role === "system");
    // Only the start notice, which carries the record — no end line, no per-step rows.
    expect(systemRows).toHaveLength(1);
    const run = systemRows[0]?.subAgentRun;
    expect(run?.status).toBe("completed");
    expect(run?.activity).toBeUndefined();
    expect(run?.steps[0]?.phase).toBe("completed");
    expect(run?.turns).toBe(1);
    expect(run?.usage).toEqual({ promptTokens: 900, completionTokens: 40 });
    expect(store.getState().activeSubAgents[0]?.currentAction).toBeUndefined();
  });

  it("folds the open turn stub on stop instead of committing a duplicate", () => {
    const { store, orchestrator, bridge } = createBridgeHarness();

    orchestrator.emit({ type: "turn_started", orchestratorId: "main" });
    orchestrator.emit({
      type: "content",
      orchestratorId: "main",
      content: "Working on it.",
      reasoningContent: "Need the file contents.",
      toolCalls: [
        {
          id: "call-read",
          type: "function",
          function: { name: "workspace_read", arguments: '{"path":"src/app.ts"}' }
        }
      ]
    });
    bridge.settleStoppedTurn();

    const assistants = store.getState().messages.filter((message) => message.role === "assistant");
    expect(assistants).toHaveLength(1);
    expect(assistants[0]?.text).toBe("Working on it.");
    expect(assistants[0]?.reasoning).toBe("Need the file contents.");
    expect(store.getState().streamingText).toBeNull();
    expect(store.getState().streamingReasoning).toBeNull();
  });

  it("does not duplicate the placeholder when the execution start event follows", () => {
    const { store, orchestrator } = createBridgeHarness();

    orchestrator.emit({ type: "turn_started", orchestratorId: "main" });
    orchestrator.emit({
      type: "content",
      orchestratorId: "main",
      toolCalls: [
        {
          id: "call-create",
          type: "function",
          function: {
            name: "workspace_create",
            arguments: '{"path":"artifacts/deck.pptx"'
          }
        }
      ]
    });
    orchestrator.emit({
      type: "tool_call",
      orchestratorId: "main",
      toolName: "workspace_create",
      toolCallId: "call-create",
      arguments: '{"path":"artifacts/deck.pptx","content":"..."}'
    });

    const toolMessages = store.getState().messages.filter((message) => message.role === "tool");
    expect(toolMessages).toHaveLength(1);
    expect(toolMessages[0]?.toolCallId).toBe("call-create");
  });

  it("puts live tool progress on the running rail step and drops it at the result", () => {
    const { store, orchestrator } = createBridgeHarness();

    orchestrator.emit({ type: "turn_started", orchestratorId: "main" });
    orchestrator.emit({
      type: "tool_call",
      orchestratorId: "main",
      toolName: "deep_research",
      toolCallId: "call-research",
      arguments: '{"topic":"toucans"}'
    });
    orchestrator.emit({
      type: "tool_progress",
      orchestratorId: "main",
      toolName: "deep_research",
      toolCallId: "call-research",
      progress: {
        activity: "Round 1 · searching “toucans”",
        pages: [{ title: "Toucan facts", url: "https://a.test/toucans" }]
      }
    });

    const running = store
      .getState()
      .liveTurnPresentation?.steps.find((step) => step.toolCallId === "call-research");
    expect(running?.activity).toBe("Round 1 · searching “toucans”");
    expect(running?.detail?.list?.records).toEqual([
      { title: "Toucan facts", url: "https://a.test/toucans", site: "a.test" }
    ]);
    // Presentation only: the transcript tool message carries no progress.
    const toolMessage = store
      .getState()
      .messages.find((message) => message.toolCallId === "call-research");
    expect(toolMessage?.text ?? "").not.toContain("Round 1");

    orchestrator.emit({
      type: "tool_result",
      orchestratorId: "main",
      toolName: "deep_research",
      toolCallId: "call-research",
      arguments: '{"topic":"toucans"}',
      output: "Deep research complete: 1 round(s), 1 sources read."
    });
    const done = store
      .getState()
      .liveTurnPresentation?.steps.find((step) => step.toolCallId === "call-research");
    expect(done?.phase).toBe("completed");
    expect(done?.activity).toBeUndefined();
  });

  it("streams only the running thought's own text once an earlier thought finished", async () => {
    const { store, orchestrator, bridge } = createBridgeHarness();
    const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 80));

    orchestrator.emit({ type: "turn_started", orchestratorId: "main" });
    orchestrator.emit({
      type: "content",
      orchestratorId: "main",
      reasoningContent: "Sketch the layout first."
    });
    await settle();
    expect(store.getState().streamingReasoning).toBe("Sketch the layout first.");

    // Answer text ends the first thought; the call's stream then resumes with a second one.
    orchestrator.emit({ type: "content", orchestratorId: "main", content: "Here is a start." });
    await settle();
    orchestrator.emit({
      type: "content",
      orchestratorId: "main",
      reasoningContent: "Sketch the layout first. Then pick the colours."
    });
    await settle();

    expect(store.getState().streamingReasoning).toBe("Then pick the colours.");
    const thoughts = bridge.liveTurnTracker
      .getPresentation()!
      .steps.filter((step) => step.kind === "thinking");
    expect(thoughts.map((step) => step.phase)).toEqual(["completed", "running"]);
    expect(thoughts[0]!.reasoning).toBe("Sketch the layout first.");
    expect(thoughts[1]!.reasoning).toBe("Then pick the colours.");
  });

  describe("two thoughts in one call", () => {
    const first = "Sketch the layout first.";
    const second = "Then pick the colours.";
    const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 80));

    async function twoThoughts(): Promise<ReturnType<typeof createBridgeHarness>> {
      const harness = createBridgeHarness();
      const { orchestrator } = harness;
      orchestrator.emit({ type: "turn_started", orchestratorId: "main" });
      orchestrator.emit({ type: "content", orchestratorId: "main", reasoningContent: first });
      await settle();
      orchestrator.emit({ type: "content", orchestratorId: "main", content: "Here is a start." });
      await settle();
      orchestrator.emit({
        type: "content",
        orchestratorId: "main",
        reasoningContent: `${first} ${second}`
      });
      await settle();
      return harness;
    }

    // The call ends with its answer: the live rail is handed to the final message.
    const endCall = (orchestrator: FakeOrchestrator, reasoningContent: string | undefined): void =>
      orchestrator.emit({
        type: "turn_ended",
        orchestratorId: "main",
        content: "Here is a start.",
        ...(reasoningContent ? { reasoningContent } : {}),
        toolCalls: []
      });

    // Adjacent thoughts of the finished turn fold into one step that keeps both texts, once each.
    const finishedThoughts = (store: AgentStore): (string | undefined)[] =>
      store
        .getState()
        .messages.filter((message) => message.role === "assistant")
        .flatMap((message) => message.turnPresentation?.steps ?? [])
        .filter((step) => step.kind === "thinking")
        .map((step) => step.reasoning);

    it("gives each finished step its own text when the call ends with the cumulative reasoning", async () => {
      const { store, orchestrator } = await twoThoughts();
      endCall(orchestrator, `${first} ${second}`);
      expect(finishedThoughts(store)).toEqual([`${first}\n\n${second}`]);
    });

    it("gives the last step its own text when the call ends without reasoning", async () => {
      const { store, orchestrator } = await twoThoughts();
      endCall(orchestrator, undefined);
      console.log(
        JSON.stringify(
          store
            .getState()
            .messages.map((m) => [
              m.role,
              m.reasoning,
              m.turnPresentation?.steps.map((x) => [x.kind, x.phase, x.reasoning])
            ])
        )
      );
      expect(finishedThoughts(store)).toEqual([`${first}\n\n${second}`]);
    });

    it("keeps both thoughts on a discarded turn's preserved message", async () => {
      const { store, orchestrator } = await twoThoughts();
      orchestrator.emit({ type: "turn_started", orchestratorId: "main" });
      const kept = store.getState().messages.filter((message) => message.role === "assistant");
      expect(kept.at(-1)?.reasoning).toBe(`${first} ${second}`);
    });
  });

  it("commits visible streaming content before starting the next turn", () => {
    const { store, orchestrator } = createBridgeHarness();

    orchestrator.emit({ type: "turn_started", orchestratorId: "main" });
    orchestrator.emit({
      type: "content",
      orchestratorId: "main",
      content: "Gute Frage, ich schaue kurz nach."
    });
    orchestrator.emit({
      type: "content",
      orchestratorId: "main",
      reasoningContent: "I should search the web for the missing connection."
    });
    orchestrator.emit({ type: "turn_started", orchestratorId: "main" });

    const assistantMessages = store
      .getState()
      .messages.filter((message) => message.role === "assistant");
    expect(assistantMessages).toHaveLength(1);
    expect(assistantMessages[0]?.text).toBe("Gute Frage, ich schaue kurz nach.");
    expect(assistantMessages[0]?.reasoning).toBe(
      "I should search the web for the missing connection."
    );
    expect(store.getState().streamingText).toBe("");
    expect(store.getState().streamingReasoning).toBe("");
  });

  it("commits visible streaming content when the user stops generation", () => {
    const { store, orchestrator, bridge } = createBridgeHarness();

    orchestrator.emit({ type: "turn_started", orchestratorId: "main" });
    orchestrator.emit({
      type: "content",
      orchestratorId: "main",
      content: "Ich fasse das gerade zusammen."
    });
    orchestrator.emit({
      type: "content",
      orchestratorId: "main",
      reasoningContent: "The user stopped while this reasoning was visible."
    });
    bridge.settleStoppedTurn();

    const assistantMessages = store
      .getState()
      .messages.filter((message) => message.role === "assistant");
    expect(assistantMessages).toHaveLength(1);
    expect(assistantMessages[0]?.text).toBe("Ich fasse das gerade zusammen.");
    expect(assistantMessages[0]?.reasoning).toBe(
      "The user stopped while this reasoning was visible."
    );
    expect(store.getState().streamingText).toBeNull();
    expect(store.getState().streamingReasoning).toBeNull();

    // What the run still reports lands in the same row.
    orchestrator.emit({
      type: "turn_ended",
      orchestratorId: "main",
      content: "Ich fasse das gerade zusammen.\n\nRun cancelled."
    });
    expect(
      store
        .getState()
        .messages.filter((message) => message.role === "assistant")
        .map((message) => message.text)
    ).toEqual(["Ich fasse das gerade zusammen.\n\nRun cancelled."]);
  });

  it("retracts a just-ended assistant turn when the orchestrator discards it", () => {
    const { store, orchestrator } = createBridgeHarness();

    orchestrator.emit({
      type: "turn_ended",
      orchestratorId: "main",
      content: "This looked like a final answer, but the loop decided to retry."
    });
    orchestrator.emit({ type: "turn_discarded", orchestratorId: "main" });

    const assistantMessages = store
      .getState()
      .messages.filter((message) => message.role === "assistant");
    expect(assistantMessages).toHaveLength(0);
    expect(store.getState().streamingText).toBeNull();
    expect(store.getState().streamingReasoning).toBeNull();
  });

  it("preserves visible streaming text when a retry discard happens mid-stream", () => {
    const { store, orchestrator } = createBridgeHarness();

    orchestrator.emit({
      type: "turn_ended",
      orchestratorId: "main",
      content: "Previous valid answer."
    });
    orchestrator.emit({ type: "turn_started", orchestratorId: "main" });
    orchestrator.emit({
      type: "content",
      orchestratorId: "main",
      content: "Retry candidate that the user has already seen."
    });
    orchestrator.emit({ type: "turn_discarded", orchestratorId: "main" });

    const assistantMessages = store
      .getState()
      .messages.filter((message) => message.role === "assistant");
    expect(assistantMessages).toHaveLength(2);
    expect(assistantMessages[0]?.text).toBe("Previous valid answer.");
    expect(assistantMessages[1]?.text).toBe("Retry candidate that the user has already seen.");
    expect(store.getState().streamingText).toBeNull();
    expect(store.getState().streamingReasoning).toBeNull();
  });

  it("gives a tool row failed by a discard its phrase, with or without a call-site reason", () => {
    for (const [event, key] of [
      [{}, "discard.stopped_mid_stream"],
      [
        {
          reason: "Mokun stopped a repetitive response and is retrying this turn.",
          copy: { key: "discard.repetition_retry" }
        },
        "discard.repetition_retry"
      ]
    ] as const) {
      const { store, orchestrator } = createBridgeHarness();
      orchestrator.emit({ type: "turn_started", orchestratorId: "main" });
      orchestrator.emit({
        type: "content",
        orchestratorId: "main",
        content: "Now let me write.",
        toolCalls: [
          {
            id: "call-w",
            type: "function",
            function: { name: "workspace_create", arguments: '{"path":"a.txt","content":"x' }
          }
        ]
      });
      orchestrator.emit({ type: "turn_discarded", orchestratorId: "main", ...event });
      const failed = store
        .getState()
        .liveTurnPresentation?.steps.find((step) => step.toolCallId === "call-w");
      expect(failed?.phrases?.summary).toEqual({ key });
      expect(renderStepPhrase("de", failed?.phrases?.summary)).not.toBe(failed?.summary);
    }
  });

  it("puts the phrase of a visible discard on its notice", () => {
    const { store, orchestrator } = createBridgeHarness();
    orchestrator.emit({ type: "turn_ended", orchestratorId: "main", content: "A final answer." });
    orchestrator.emit({
      type: "turn_discarded",
      orchestratorId: "main",
      reason: "The model returned an empty response. Mokun is retrying.",
      copy: { key: "discard.empty_response" },
      audit: { code: "empty_response" }
    });
    const notice = store.getState().messages.find((message) => message.role === "system");
    expect(notice?.text).toBe("The model returned an empty response. Mokun is retrying.");
    expect(JSON.stringify(notice)).toContain("discard.empty_response");
  });

  it("keeps failed tool rows on the live rail when a mid-stream recovery discards", () => {
    const { store, orchestrator } = createBridgeHarness();
    const abortReason = "Mokun stopped a forbidden write path mid-stream and is redirecting.";

    orchestrator.emit({ type: "turn_started", orchestratorId: "main" });
    orchestrator.emit({
      type: "content",
      orchestratorId: "main",
      content: "Now let me write the deck.",
      toolCalls: [
        {
          id: "call-write",
          type: "function",
          function: {
            name: "workspace_create",
            arguments: '{"path":"skill_output/_src_deck.html","content":"<!DOCTYPE'
          }
        }
      ]
    });

    expect(store.getState().liveTurnPresentation?.steps.some((step) => step.kind === "tool")).toBe(
      true
    );

    orchestrator.emit({
      type: "turn_discarded",
      orchestratorId: "main",
      reason: abortReason
    });

    const live = store.getState().liveTurnPresentation;
    expect(live).not.toBeNull();
    const failedTool = live?.steps.find((step) => step.toolCallId === "call-write");
    expect(failedTool?.phase).toBe("failed");
    expect(failedTool?.summary).toContain("forbidden write path");
    expect(failedTool?.title).toBe("Couldn’t create");
    // Cursor-like: rail carries the failure — no faint system banner duplicate.
    expect(store.getState().messages.filter((message) => message.role === "system")).toHaveLength(
      0
    );
    const toolMessage = store
      .getState()
      .messages.find((message) => message.toolCallId === "call-write");
    expect(toolMessage?.presentation?.phase).toBe("failed");
    expect(toolMessage?.isError).toBe(true);
    expect(toolMessage?.text).toContain("forbidden write path");
    expect(toolMessage?.text).not.toMatch(/^creating/i);

    // Retry appends below the failed row instead of wiping the timeline.
    orchestrator.emit({ type: "turn_started", orchestratorId: "main" });
    orchestrator.emit({
      type: "content",
      orchestratorId: "main",
      toolCalls: [
        {
          id: "call-write-2",
          type: "function",
          function: {
            name: "workspace_create",
            arguments: '{"path":"skill_output/_src_deck.html","content":"<!DOCTYPE html>'
          }
        }
      ]
    });

    const steps = store.getState().liveTurnPresentation?.steps ?? [];
    expect(steps.find((step) => step.toolCallId === "call-write")?.phase).toBe("failed");
    expect(steps.find((step) => step.toolCallId === "call-write-2")?.phase).toBe("running");
  });

  it("fails in-flight tools with the provider disconnect reason on status error", () => {
    const { store, orchestrator } = createBridgeHarness();

    orchestrator.emit({ type: "turn_started", orchestratorId: "main" });
    orchestrator.emit({
      type: "content",
      orchestratorId: "main",
      content: "Writing the file.",
      toolCalls: [
        {
          id: "call-create",
          type: "function",
          function: {
            name: "workspace_create",
            arguments: '{"path":"index.html","content":"<!DOCTYPE'
          }
        }
      ]
    });

    orchestrator.emit({
      type: "status",
      orchestratorId: "main",
      status: "error",
      error: new ProviderNetworkError(
        "Stream connection lost — the provider may have crashed or become unreachable (TypeError: terminated)",
        undefined,
        undefined,
        "connection_lost"
      )
    });

    const toolMessage = store
      .getState()
      .messages.find((message) => message.toolCallId === "call-create");
    expect(toolMessage?.presentation?.phase).toBe("failed");
    expect(toolMessage?.presentation?.summary).toBe("The model stopped unexpectedly");
    expect(toolMessage?.presentation?.summary).not.toContain("Stopped mid-stream");
    // The row reads in the connection's language: its catalog phrases ride with it.
    expect(toolMessage?.presentation?.phrases).toMatchObject({
      summary: { key: "error.title.provider_crashed" },
      subtitle: { key: "error.title.provider_crashed" },
      body: { key: "error.title.provider_crashed" }
    });
    const [german] = localizeWireMessages(toolMessage ? [toolMessage] : [], "de") as Array<{
      text: string;
      presentation?: { summary: string };
    }>;
    expect(german?.presentation?.summary).toBe("Das Modell wurde unerwartet beendet");
    expect(german?.text).toBe("Das Modell wurde unerwartet beendet");
  });

  it("maps compaction_activity to generationPhase compacting without clearing streaming chrome", () => {
    const { store, orchestrator } = createBridgeHarness();

    orchestrator.emit({ type: "turn_started", orchestratorId: "main" });
    store.setState((prev) => ({
      ...prev,
      generating: true,
      generationPhase: "working",
      streamingText: "partial"
    }));

    orchestrator.emit({
      type: "compaction_activity",
      orchestratorId: "main",
      active: true
    });
    expect(store.getState().generationPhase).toBe("compacting");
    expect(store.getState().generating).toBe(true);
    expect(store.getState().streamingText).toBe("partial");

    orchestrator.emit({
      type: "compaction_activity",
      orchestratorId: "main",
      active: false
    });
    expect(store.getState().generationPhase).toBe("working");
    expect(store.getState().streamingText).toBe("partial");
  });

  it("drops a silently discarded buffered draft without a trace, then shows the regenerated answer", () => {
    const { store, orchestrator } = createBridgeHarness();

    // Chat-quality mode buffers the answer text: only reasoning streams live
    // (no `content`), so the rejected draft never became visible answer text.
    orchestrator.emit({ type: "turn_started", orchestratorId: "main" });
    orchestrator.emit({
      type: "content",
      orchestratorId: "main",
      reasoningContent: "Drafting a first answer that the critic will reject."
    });
    orchestrator.emit({ type: "turn_discarded", orchestratorId: "main", silent: true });

    // No assistant message, no lingering reasoning, and no system message.
    expect(
      store.getState().messages.filter((message) => message.role === "assistant")
    ).toHaveLength(0);
    expect(store.getState().messages.filter((message) => message.role === "system")).toHaveLength(
      0
    );
    expect(store.getState().streamingText).toBeNull();
    expect(store.getState().streamingReasoning).toBeNull();

    // The regenerated answer arrives via turn_ended and is the only thing shown.
    orchestrator.emit({ type: "turn_started", orchestratorId: "main" });
    orchestrator.emit({
      type: "turn_ended",
      orchestratorId: "main",
      content: "The sharpened final answer."
    });

    const assistantMessages = store
      .getState()
      .messages.filter((message) => message.role === "assistant");
    expect(assistantMessages).toHaveLength(1);
    expect(assistantMessages[0]?.text).toBe("The sharpened final answer.");
  });

  it("puts an MCP App binding on the step and its preserved result on the tool message only", () => {
    const { store, orchestrator } = createBridgeHarness();
    orchestrator.emit({ type: "turn_started", orchestratorId: "main" });
    orchestrator.emit({
      type: "tool_call",
      orchestratorId: "main",
      toolName: "mcp_weather_show",
      toolCallId: "call-app",
      arguments: '{"city":"Bern"}'
    });
    const binding = { serverId: "weather", toolName: "show", resourceUri: "ui://weather/view" };
    const result = {
      content: [{ type: "text", text: "Sunny" }],
      structuredContent: { sky: "sunny" }
    };
    orchestrator.emit({
      type: "tool_result",
      orchestratorId: "main",
      toolName: "mcp_weather_show",
      toolCallId: "call-app",
      arguments: '{"city":"Bern"}',
      output: "Sunny",
      mcpApp: { ...binding, result }
    });
    const step = store
      .getState()
      .liveTurnPresentation?.steps.find((entry) => entry.toolCallId === "call-app");
    expect(step?.mcpApp).toEqual(binding);
    const toolMessage = store
      .getState()
      .messages.find((message) => message.role === "tool" && message.toolCallId === "call-app");
    expect(toolMessage?.presentation?.mcpApp).toEqual({ ...binding, result });
    expect(toolMessage?.text).toBe("Sunny");
  });

  it("persists the live rail onto the final assistant in the same commit that ends generating", () => {
    const { store, orchestrator } = createBridgeHarness();

    orchestrator.emit({ type: "turn_started", orchestratorId: "main" });
    orchestrator.emit({
      type: "content",
      orchestratorId: "main",
      reasoningContent: "I should read the file first.",
      toolCalls: [
        {
          id: "call-read",
          type: "function",
          function: {
            name: "workspace_read",
            arguments: '{"path":"src/a.ts"}'
          }
        }
      ]
    });
    expect(store.getState().liveTurnPresentation?.steps.some((step) => step.kind === "tool")).toBe(
      true
    );

    orchestrator.emit({
      type: "tool_result",
      orchestratorId: "main",
      toolName: "workspace_read",
      toolCallId: "call-read",
      output: "export const a = 1;"
    });

    orchestrator.emit({ type: "turn_started", orchestratorId: "main" });
    orchestrator.emit({
      type: "content",
      orchestratorId: "main",
      content: "Here is the answer after the tool."
    });
    orchestrator.emit({
      type: "turn_ended",
      orchestratorId: "main",
      content: "Here is the answer after the tool."
    });

    const state = store.getState();
    expect(state.generating).toBe(false);
    expect(state.liveTurnPresentation).toBeNull();
    const assistant = [...state.messages].reverse().find((message) => message.role === "assistant");
    expect(assistant?.text).toBe("Here is the answer after the tool.");
    expect(assistant?.turnPresentation?.steps.some((step) => step.toolCallId === "call-read")).toBe(
      true
    );
    expect(state.streamingText).toBeNull();
  });
});

describe("AgentEventBridge todo updates", () => {
  it("does not clear existing todos when update_todo_list returns no todo payload", () => {
    const store = new AgentStore({
      messages: [],
      todos: [{ id: "todo-1", content: "Build game.html", status: "in_progress" }]
    });
    const orchestrator = new FakeOrchestrator();
    const bridge = new AgentEventBridge(orchestrator as never, store, 0);
    bridge.attach();

    orchestrator.emit({
      type: "tool_result",
      orchestratorId: "main",
      toolName: "update_todo_list",
      toolCallId: "call-1",
      output: JSON.stringify({ success: true })
    });

    expect(store.getState().todos).toEqual([
      { id: "todo-1", content: "Build game.html", status: "in_progress" }
    ]);
    expect(store.getState().messages.at(-1)?.text).toBe(
      "Ignored the empty todo update and kept the existing list."
    );
  });

  it("does not clear existing todos when update_todo_list returns an empty todo payload", () => {
    const store = new AgentStore({
      messages: [],
      todos: [{ id: "todo-1", content: "Build game.html", status: "in_progress" }]
    });
    const orchestrator = new FakeOrchestrator();
    const bridge = new AgentEventBridge(orchestrator as never, store, 0);
    bridge.attach();

    orchestrator.emit({
      type: "tool_result",
      orchestratorId: "main",
      toolName: "update_todo_list",
      toolCallId: "call-1",
      output: JSON.stringify({ success: true, todos: "" })
    });

    expect(store.getState().todos).toEqual([
      { id: "todo-1", content: "Build game.html", status: "in_progress" }
    ]);
    expect(store.getState().messages.at(-1)?.text).toBe(
      "Ignored the empty todo update and kept the existing list."
    );
  });

  it("applies structured todos array without markdown reparse", () => {
    const store = new AgentStore({
      messages: [],
      todos: [{ id: "todo-1", content: "Build game.html", status: "in_progress" }]
    });
    const orchestrator = new FakeOrchestrator();
    const bridge = new AgentEventBridge(orchestrator as never, store, 0);
    bridge.attach();

    orchestrator.emit({
      type: "tool_result",
      orchestratorId: "main",
      toolName: "update_todo_list",
      toolCallId: "call-2",
      output: JSON.stringify({
        success: true,
        todos: [
          {
            id: "todo-deadbeef-0",
            content: "Build game.html",
            status: "completed",
            kind: "work"
          },
          { content: "Polish UI", status: "in_progress", kind: "work" }
        ]
      })
    });

    const todos = store.getState().todos;
    expect(todos).toHaveLength(2);
    expect(todos[0]).toMatchObject({
      id: "todo-1",
      content: "Build game.html",
      status: "completed",
      kind: "work"
    });
    expect(todos[1]).toMatchObject({
      content: "Polish UI",
      status: "in_progress",
      kind: "work"
    });
    expect(store.getState().messages.at(-1)?.text).toContain("Updated todo list");
  });

  it("applies a verify-todo completion as sent — no evidence gate on todo updates", () => {
    class GatedOrchestrator extends FakeOrchestrator {
      override getQaGateState(): Record<string, unknown> {
        return {};
      }

      getEvidenceLedger() {
        return undefined;
      }

      getFilesModifiedThisSession() {
        return ["amazed.py"];
      }

      registry = {
        all: () => [{ name: "workspace_verify_project" }]
      };
    }

    const store = new AgentStore({
      messages: [],
      todos: [
        {
          id: "verify",
          content: "Syntax prüfen",
          status: "in_progress",
          kind: "verify_project"
        }
      ]
    });
    const orchestrator = new GatedOrchestrator();
    const bridge = new AgentEventBridge(orchestrator as never, store, 0);
    bridge.attach();

    orchestrator.emit({
      type: "tool_result",
      orchestratorId: "main",
      toolName: "update_todo_list",
      toolCallId: "call-todo-gate",
      output: JSON.stringify({
        success: true,
        todos: [
          {
            id: "verify",
            content: "Syntax prüfen",
            status: "completed",
            kind: "verify_project"
          }
        ]
      })
    });

    const toolMessage = store
      .getState()
      .messages.find(
        (message) => message.role === "tool" && message.toolCallId === "call-todo-gate"
      );
    const systemMessage = store.getState().messages.find((message) => message.role === "system");

    // A registered verifier, written files and no verify evidence used to
    // refuse this update (TODO GATE). The model's list is now applied as sent.
    expect(toolMessage?.text).toContain("Updated todo list");
    expect(toolMessage?.isError).toBeFalsy();
    expect(toolMessage?.presentation?.phase).not.toBe("failed");
    expect(systemMessage).toBeUndefined();
    expect(store.getState().todos[0]?.status).toBe("completed");
  });

  it("merges a status patch without dropping the rest of the list", () => {
    const store = new AgentStore({
      messages: [],
      todos: [
        { id: "todo-1", content: "CSS-Duplikat entfernen", status: "in_progress" },
        { id: "todo-2", content: "Inline-Styles ersetzen", status: "pending" },
        { id: "todo-3", content: "Tippfehler korrigieren", status: "pending" }
      ]
    });
    const orchestrator = new FakeOrchestrator();
    const bridge = new AgentEventBridge(orchestrator as never, store, 0);
    bridge.attach();

    orchestrator.emit({
      type: "tool_result",
      orchestratorId: "main",
      toolName: "update_todo_list",
      toolCallId: "call-merge",
      output: JSON.stringify({
        success: true,
        merge: true,
        todos: [{ id: "todo-1", status: "completed" }]
      })
    });

    expect(store.getState().todos.map((t) => `${t.id}:${t.status}`)).toEqual([
      "todo-1:completed",
      "todo-2:pending",
      "todo-3:pending"
    ]);
    expect(store.getState().todos[0]?.content).toBe("CSS-Duplikat entfernen");
  });
});

describe("AgentEventBridge result body phrases", () => {
  const sessions = JSON.stringify({
    success: true,
    sessions: [{ title: "Garden plan", status: "idle", live: true }]
  });

  it("stores the body next to the phrase behind it, and keeps the live step free of it", () => {
    const { store, orchestrator } = createBridgeHarness();
    orchestrator.emit({ type: "turn_started", orchestratorId: "main" });
    orchestrator.emit({
      type: "tool_result",
      orchestratorId: "main",
      toolName: "list_sessions",
      toolCallId: "call-sessions",
      output: sessions
    });
    const message = store.getState().messages.find((m) => m.toolCallId === "call-sessions");
    expect(message?.text).toBe("1 session\n- Garden plan · idle");
    expect(message?.presentation?.phrases?.body).toMatchObject({ key: "ask.layout.lines" });
    const step = store
      .getState()
      .liveTurnPresentation?.steps.find((s) => s.toolCallId === "call-sessions");
    expect(step?.phrases?.body).toBeUndefined();
  });

  it("takes the phrase a handler attached with its summary, and stores no phrase for data", () => {
    const { store, orchestrator } = createBridgeHarness();
    orchestrator.emit({
      type: "tool_result",
      orchestratorId: "main",
      toolName: "workspace_search",
      toolCallId: "call-search",
      output: "a.ts:1: tomato",
      displaySummary: '**Search** 1 hit for "tomato"',
      displayPhrase: {
        key: "result.search.summary",
        args: { hint: { key: "result.search.hits", args: { count: 1 } }, query: "tomato" }
      }
    });
    orchestrator.emit({
      type: "tool_result",
      orchestratorId: "main",
      toolName: "garden_lookup",
      toolCallId: "call-data",
      output: "Compost is ready."
    });
    const byCall = (id: string) => store.getState().messages.find((m) => m.toolCallId === id);
    expect(byCall("call-search")?.presentation?.phrases?.body).toMatchObject({
      key: "result.search.summary"
    });
    expect(byCall("call-data")?.text).toBe("Compost is ready.");
    expect(byCall("call-data")?.presentation?.phrases?.body).toBeUndefined();
  });

  it("seeds a resumed rail from the step's phrases, not from the message body", () => {
    const { store, orchestrator } = createBridgeHarness();
    store.applyUserMessage("Which sessions run?");
    orchestrator.emit({
      type: "tool_result",
      orchestratorId: "main",
      toolName: "list_sessions",
      toolCallId: "call-sessions",
      output: sessions
    });
    const seed = openTurnTranscriptSeed(store);
    expect(seed).toHaveLength(1);
    const entry = seed[0] as { presentation?: { phrases?: Record<string, unknown> } };
    expect(entry.presentation?.phrases).toHaveProperty("title");
    expect(entry.presentation?.phrases).not.toHaveProperty("body");
  });

  it("phrases the todo update summary", () => {
    const { store, orchestrator } = createBridgeHarness();
    orchestrator.emit({
      type: "tool_result",
      orchestratorId: "main",
      toolName: "update_todo_list",
      toolCallId: "call-todos",
      output: JSON.stringify({
        success: true,
        todos: [{ id: "t1", content: "Water the beds", status: "completed", kind: "work" }]
      })
    });
    const message = store.getState().messages.find((m) => m.toolCallId === "call-todos");
    expect(message?.text).toBe("Updated todo list (1/1 done)");
    expect(message?.presentation?.phrases?.body).toEqual({
      key: "result.todos_updated",
      args: { done: 1, total: 1 }
    });
  });
});

describe("AgentEventBridge context breakdown", () => {
  it("keeps the last turn's compaction point for a breakdown read outside a turn", () => {
    const { store, orchestrator } = createBridgeHarness();
    const part = {
      kind: "conversation" as const,
      tokens: 900,
      items: [{ key: "user" as const, tokens: 900 }]
    };
    orchestrator.emit({
      type: "stream_telemetry",
      orchestratorId: "main",
      promptTokens: 900,
      contextBreakdown: { totalTokens: 900, compactAtTokens: 50_000, parts: [part] }
    });
    orchestrator.emit({
      type: "stream_telemetry",
      orchestratorId: "main",
      promptTokens: 300,
      contextBreakdown: {
        totalTokens: 300,
        compactAtTokens: 0,
        parts: [{ ...part, tokens: 300, items: [{ key: "user", tokens: 300 }] }]
      }
    });
    expect(store.getState().contextBreakdown).toMatchObject({
      totalTokens: 300,
      compactAtTokens: 50_000
    });
    expect(store.getState().contextTokens).toBe(300);
  });
});

describe("AgentEventBridge usage ledger", () => {
  it("records host usage without inventing USD", () => {
    const { store, orchestrator } = createBridgeHarness();
    store.setState((prev) => ({ ...prev, sessionId: "" }));

    orchestrator.emit({
      type: "stream_telemetry",
      orchestratorId: "main",
      usageTurn: {
        submitId: "sub-1",
        promptTokens: 10,
        completionTokens: 4
      }
    });

    const withoutCost = store.getState().usageLedger;
    expect(withoutCost?.thisSubmit.costUsd).toBeUndefined();
    expect(withoutCost?.session.costUsd).toBeUndefined();
    expect(withoutCost?.session.promptTokens).toBe(10);
    expect(withoutCost?.session.incomplete).toBe(false);

    orchestrator.emit({
      type: "stream_telemetry",
      orchestratorId: "main",
      usageTurn: {
        submitId: "sub-1"
      }
    });

    const mixed = store.getState().usageLedger;
    expect(mixed?.session.incomplete).toBe(true);
    expect(mixed?.session.costUsd).toBeUndefined();
    expect(mixed?.session.promptTokens).toBeUndefined();
    expect(mixed?.session.incompleteReason).toContain("Incomplete");
  });

  it("shows a finite host cost when every turn in the submit reported one", () => {
    const { store, orchestrator } = createBridgeHarness();
    store.setState((prev) => ({ ...prev, sessionId: "" }));

    orchestrator.emit({
      type: "stream_telemetry",
      orchestratorId: "main",
      usageTurn: {
        submitId: "sub-cost",
        promptTokens: 8,
        completionTokens: 2,
        costUsd: 0.012
      }
    });

    const view = store.getState().usageLedger;
    expect(view?.thisSubmit.costUsd).toBe(0.012);
    expect(view?.session.costUsd).toBe(0.012);
    expect(view?.session.incomplete).toBe(false);
  });
});

describe("AgentEventBridge attachment citations", () => {
  it("turns [A1 p. n] markers into numbered sources on the committed answer", () => {
    const { store, orchestrator, bridge } = createBridgeHarness();
    bridge.setAttachmentCitationSources([
      {
        label: "A1",
        filename: "plan.pdf",
        path: "/ws/uploads/chat/plan.pdf",
        units: [{ index: 2, text: "Budget is capped at 40k." }]
      }
    ]);

    orchestrator.emit({
      type: "turn_ended",
      orchestratorId: "main",
      content: "The budget is capped at 40k [A1 p. 2]."
    });

    const answer = store.getState().messages.find((message) => message.role === "assistant");
    expect(answer?.text).toBe(
      "The budget is capped at 40k [1](<file:///ws/uploads/chat/plan.pdf#page=2>)."
    );
    expect(answer?.modelText).toBe("The budget is capped at 40k [1].");
    expect(answer?.citations).toEqual([
      {
        url: "file:///ws/uploads/chat/plan.pdf#page=2",
        title: "plan.pdf · 2",
        snippet: "Budget is capped at 40k."
      }
    ]);
  });
  it("carries every turn source on the answer, numbered as its markers", () => {
    const { store, orchestrator } = createBridgeHarness();
    store.applyUserMessage("Research it");
    orchestrator.emit({
      type: "tool_result",
      orchestratorId: "main",
      toolName: "deep_research",
      toolCallId: "call-dr",
      output: [
        "Deep research complete: 1 round(s), 2 sources read.",
        "",
        "Sources:",
        "[S1] First report — https://one.example/a",
        "[S2] Second report — https://two.example/b"
      ].join("\n")
    });

    orchestrator.emit({
      type: "turn_ended",
      orchestratorId: "main",
      content: "Costs fell [2], demand rose [S1]."
    });

    const answer = store.getState().messages.find((message) => message.role === "assistant");
    expect(answer?.text).toBe(
      "Costs fell [2](<https://two.example/b>), demand rose [1](<https://one.example/a>)."
    );
    expect(answer?.citations?.map((citation) => citation.url)).toEqual([
      "https://one.example/a",
      "https://two.example/b"
    ]);
  });

  it("resolves a follow-up note's labels through the research above the answer", () => {
    const { store, orchestrator } = createBridgeHarness();
    store.applyUserMessage("Research it");
    orchestrator.emit({
      type: "tool_result",
      orchestratorId: "main",
      toolName: "deep_research",
      toolCallId: "call-dr",
      output: [
        "Deep research complete: 1 round(s), 2 sources read.",
        "",
        "Sources:",
        "[S1] First report — https://one.example/a",
        "[S2] Second report — https://two.example/b"
      ].join("\n")
    });
    orchestrator.emit({ type: "turn_ended", orchestratorId: "main", content: "Costs fell [S1]." });
    orchestrator.emit({
      type: "turn_ended",
      orchestratorId: "main",
      content: "Note: 1.170 € = 4.500 kWh × 0,26 € [S2]."
    });

    const answers = store
      .getState()
      .messages.filter((message) => message.role === "assistant" && message.text.trim());
    expect(answers.map((message) => message.text)).toEqual([
      "Costs fell [1](<https://one.example/a>).",
      "Note: 1.170 € = 4.500 kWh × 0,26 € [1](<https://two.example/b>)."
    ]);
    expect(answers[1]?.citations?.map((citation) => citation.url)).toEqual([
      "https://two.example/b"
    ]);
  });

  it("hands the sources past narration that carries more tool calls to the answer", () => {
    const { store, orchestrator } = createBridgeHarness();
    store.applyUserMessage("Research it");
    orchestrator.emit({
      type: "tool_result",
      orchestratorId: "main",
      toolName: "deep_research",
      toolCallId: "call-dr",
      output: [
        "Deep research complete: 1 round(s), 2 sources read.",
        "",
        "Sources:",
        "[S1] First report — https://one.example/a",
        "[S2] Second report — https://two.example/b"
      ].join("\n")
    });
    orchestrator.emit({
      type: "turn_ended",
      orchestratorId: "main",
      content: "Now I'll update the document.",
      toolCalls: [
        {
          id: "call-edit",
          type: "function",
          function: { name: "edit_document", arguments: '{"path":"a.docx"}' }
        }
      ]
    });
    orchestrator.emit({
      type: "tool_result",
      orchestratorId: "main",
      toolName: "edit_document",
      toolCallId: "call-edit",
      output: "success: true"
    });
    orchestrator.emit({
      type: "turn_ended",
      orchestratorId: "main",
      content: "Demand rose [S2]."
    });

    const assistants = store
      .getState()
      .messages.filter((message) => message.role === "assistant" && message.text.trim());
    expect(assistants.map((message) => message.text)).toEqual([
      "Now I'll update the document.",
      "Demand rose [2](<https://two.example/b>)."
    ]);
    expect(assistants[0]?.citations ?? []).toEqual([]);
    expect(assistants[1]?.citations?.map((citation) => citation.url)).toEqual([
      "https://one.example/a",
      "https://two.example/b"
    ]);
  });
});

describe("AgentEventBridge rail order", () => {
  const call = (id: string, name: string, args: string) => ({
    id,
    type: "function" as const,
    function: { name, arguments: args }
  });

  it("settles a todo-list step on the live rail like every other tool", () => {
    const { store, orchestrator } = createBridgeHarness();
    store.applyUserMessage("Build it");
    orchestrator.emit({ type: "turn_started", orchestratorId: "main" });
    const todo = call(
      "call-todo",
      "update_todo_list",
      '{"todos":[{"content":"Build","status":"in_progress"}]}'
    );
    orchestrator.emit({ type: "content", orchestratorId: "main", toolCalls: [todo] });
    orchestrator.emit({ type: "turn_ended", orchestratorId: "main", toolCalls: [todo] });
    orchestrator.emit({
      type: "tool_result",
      orchestratorId: "main",
      toolName: "update_todo_list",
      toolCallId: "call-todo",
      output: JSON.stringify({
        success: true,
        todos: [{ content: "Build", status: "in_progress" }]
      })
    });
    const step = store
      .getState()
      .liveTurnPresentation?.steps.find((s) => s.toolCallId === "call-todo");
    expect(step?.phase).toBe("completed");
    expect(store.getState().activeTool).toBeNull();
    expect(store.getState().todos).toHaveLength(1);
  });

  it("stamps a rail step with the plan item the store has in progress when it starts", () => {
    const { store, orchestrator } = createBridgeHarness();
    store.applyUserMessage("Build it");
    orchestrator.emit({ type: "turn_started", orchestratorId: "main" });
    const first = call("call-a", "workspace_read", '{"path":"a.ts"}');
    orchestrator.emit({ type: "content", orchestratorId: "main", toolCalls: [first] });
    store.applyTodoUpdate([
      { id: "todo-1", content: "Wire the form", status: "in_progress" },
      { id: "todo-2", content: "Polish", status: "pending" }
    ]);
    const second = call("call-b", "workspace_read", '{"path":"b.ts"}');
    orchestrator.emit({ type: "content", orchestratorId: "main", toolCalls: [first, second] });
    const steps = store.getState().liveTurnPresentation?.steps ?? [];
    expect(steps.find((s) => s.toolCallId === "call-a")?.todo).toBeUndefined();
    expect(steps.find((s) => s.toolCallId === "call-b")?.todo).toEqual({
      id: "todo-1",
      content: "Wire the form"
    });
  });

  it("keeps prose the run continued past above the tools that follow it", () => {
    const { store, orchestrator } = createBridgeHarness();
    store.applyUserMessage("Build the site");
    const read = call("call-read", "workspace_read", '{"path":"a.ts"}');
    orchestrator.emit({ type: "turn_started", orchestratorId: "main" });
    orchestrator.emit({ type: "content", orchestratorId: "main", toolCalls: [read] });
    orchestrator.emit({ type: "turn_ended", orchestratorId: "main", toolCalls: [read] });
    orchestrator.emit({
      type: "tool_result",
      orchestratorId: "main",
      toolName: "workspace_read",
      toolCallId: "call-read",
      output: "export const a = 1;"
    });
    // Prose without tool calls: the rail is handed off to this answer …
    orchestrator.emit({ type: "turn_started", orchestratorId: "main" });
    orchestrator.emit({
      type: "content",
      orchestratorId: "main",
      content: "I have everything. Building now."
    });
    orchestrator.emit({
      type: "turn_ended",
      orchestratorId: "main",
      content: "I have everything. Building now."
    });
    // … and the harness continues the run with more tools.
    const write = call(
      "call-write",
      "workspace_create",
      '{"path":"index.html","content":"<h1>x</h1>"}'
    );
    orchestrator.emit({ type: "turn_started", orchestratorId: "main" });
    orchestrator.emit({ type: "content", orchestratorId: "main", toolCalls: [write] });

    const steps = store.getState().liveTurnPresentation?.steps ?? [];
    expect(steps.map((step) => step.toolCallId ?? step.kind)).toEqual([
      "call-read",
      "answer",
      "call-write"
    ]);
    expect(steps[1]?.summary).toBe("I have everything. Building now.");
  });
});
