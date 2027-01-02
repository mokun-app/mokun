import { describe, expect, it } from "vitest";

import type { SubAgentProgress } from "../../contracts/sub-agent-progress.js";
import type { StoreMessage } from "../../contracts/store-message.js";
import { handleSessionAction } from "../../ipc/processors/session-processor.js";
import { projectMessagesForWire } from "../../ipc/turn-fidelity-plane.js";
import type { AgentEventHandler, AnyAgentEvent } from "../events.js";
import { allowUserStop } from "../sub-agent/sub-agent-user-stop.js";
import { AgentStore } from "../store/agent-store.js";
import { AgentEventBridge } from "./agent-event-bridge.js";

const AGENT = "agent-heron";
const LONG_THOUGHT = "The tide table is keyed by harbour. ".repeat(40);
const DIFF = "--- a/tide.py\n+++ b/tide.py\n@@ -1 +1 @@\n-low = 1\n+low = 2\n";

function world() {
  const store = new AgentStore({ sessionId: "s1", messages: [] });
  let handler: AgentEventHandler = () => {};
  const orchestrator = {
    on: (next: AgentEventHandler) => {
      handler = next;
      return { unsubscribe: () => {} };
    }
  };
  new AgentEventBridge(orchestrator as never, store, 0, {}, undefined, undefined, null).attach();
  store.applyUserMessage("Check the tide tables");
  const emit = (event: object) =>
    handler({
      orchestratorId: "main",
      childId: AGENT,
      childName: "Heron",
      ...event
    } as AnyAgentEvent);
  const progress = (event: SubAgentProgress) => emit({ type: "child_progress", progress: event });
  const fetch = async (method: string, params: object = {}, loadSession?: () => unknown) => {
    const deps = { store, ...(loadSession ? { loadSession } : {}) } as never;
    const answer = await handleSessionAction(
      { deps, broadcastSessionListUpdated: () => {} } as never,
      method,
      { id: "s1", agentId: AGENT, ...params }
    );
    return (answer as { result: any }).result;
  };
  return {
    store,
    progress,
    fetch,
    start: (brief: string, resumed = false) =>
      emit({ type: "child_added", goal: "Tides", brief, resumed }),
    end: (outcome = "completed") => emit({ type: "child_finished", outcome, report: "Done" })
  };
}

const call = (id: string, name: string, args: object) => ({
  id,
  type: "function" as const,
  function: { name, arguments: JSON.stringify(args) }
});

/** One model call that thinks, says something and edits a file. */
function edit(progress: (event: SubAgentProgress) => void, output = "Saved tide.py"): void {
  const made = call("c1", "workspace_replace", { path: "tide.py", old: "low = 1", new: "low = 2" });
  const running = {
    toolCallId: "c1",
    toolName: made.function.name,
    argumentsJson: made.function.arguments
  };
  progress({ kind: "turn_started" });
  progress({ kind: "text_streaming", reasoning: LONG_THOUGHT, content: "" });
  progress({
    kind: "turn",
    turn: 1,
    toolCalls: [made],
    reasoning: LONG_THOUGHT,
    content: "I correct the low tide."
  });
  progress({ kind: "tool_started", ...running });
  progress({
    kind: "tool_finished",
    ...running,
    failed: false,
    result: { output, uiDiff: DIFF }
  });
}

function answer(progress: (event: SubAgentProgress) => void, content: string): void {
  progress({ kind: "turn_started" });
  progress({ kind: "turn", turn: 2, toolCalls: [], reasoning: "", content });
}

const rowsOf = (messages: StoreMessage[], role: string) => messages.filter((m) => m.role === role);

describe("a sub-agent's own chat", () => {
  it("shows a running agent's brief, thought, text and step", async () => {
    const { start, progress, fetch } = world();
    start("Correct the low tide in tide.py");
    progress({ kind: "turn_started" });
    progress({ kind: "text_streaming", reasoning: "Which file holds it?", content: "" });
    const thinking = await fetch("fetchSubAgentChat");
    expect(thinking).toMatchObject({
      generating: true,
      streamingReasoning: "Which file holds it?"
    });
    expect(thinking.messages[0]).toMatchObject({
      role: "user",
      text: "Correct the low tide in tide.py"
    });

    edit(progress);
    const chat = await fetch("fetchSubAgentChat");
    const steps = chat.liveTurnPresentation.steps;
    expect(steps.map((step: { kind: string }) => step.kind)).toEqual(
      expect.arrayContaining(["thinking", "answer", "tool"])
    );
    expect(steps.at(-1)).toMatchObject({ toolCallId: "c1", phase: "completed", additions: 1 });
  });

  it("loads a step's diff and a thought's whole text only when asked", async () => {
    const { start, progress, fetch, end } = world();
    start("Correct the low tide");
    edit(progress);
    const live = await fetch("fetchSubAgentChat");
    expect(JSON.stringify(live)).not.toContain("+low = 2");
    const { turnId } = live.liveTurnPresentation;
    const whole = (await fetch("fetchTurnDetails", { turnId })).turn.turnPresentation.steps;
    const thought = whole.find((step: { kind: string }) => step.kind === "thinking");
    expect(thought.reasoning.trim()).toBe(LONG_THOUGHT.trim());

    answer(progress, "The low tide is right now.");
    end();
    const { messages, generating } = await fetch("fetchSubAgentChat");
    expect(generating).toBe(false);
    const [row] = rowsOf(messages, "tool");
    const details = await fetch("fetchMessageDetails", { messageId: row!.id });
    expect(details.message.diff).toContain("+low = 2");
  });

  it("keeps the finished chat beside the run, off the wire, and reads it from disk", async () => {
    const { store, start, progress, fetch, end } = world();
    start("Correct the low tide");
    edit(progress);
    answer(progress, "The low tide is right now.");
    end();
    const { messages } = store.getState();
    const kept = messages.find((message) => message.subAgentRun)!;
    expect(rowsOf(kept.subAgentTranscript!, "assistant").at(-1)).toMatchObject({
      text: "The low tide is right now."
    });
    for (const light of [true, false]) {
      expect(JSON.stringify(projectMessagesForWire(messages, light))).not.toContain(
        "subAgentTranscript"
      );
    }

    const stored = JSON.parse(JSON.stringify(messages));
    store.beginSession({ sessionId: "s2", modelPick: null });
    const read = await fetch("fetchSubAgentChat", {}, () => ({ id: "s1", messages: stored }));
    expect(read.messages.map((message: StoreMessage) => message.id)).toEqual(
      kept.subAgentTranscript!.map((message) => message.id)
    );
  });

  it("goes on below the earlier run when the agent is messaged again", async () => {
    const { start, progress, fetch, end } = world();
    start("Correct the low tide");
    answer(progress, "Corrected.");
    end();
    start("Now the high tide", true);
    progress({ kind: "turn_started" });
    progress({ kind: "parent_message", text: "Only for the north pier" });
    const { messages } = await fetch("fetchSubAgentChat");
    expect(rowsOf(messages, "user").map((message) => message.text)).toEqual([
      "Correct the low tide",
      "Now the high tide",
      "Only for the north pier"
    ]);
    const orders = messages.map((message: StoreMessage) => message.order);
    expect(orders).toEqual([...new Set(orders)].sort((a, b) => Number(a) - Number(b)));
  });

  it("shows the closing message without the capsule written for the main agent", async () => {
    const { store, start, progress, fetch, end } = world();
    start("Correct the low tide");
    const prose = "The low tide is right now.";
    const capsule =
      '```sub_agent_result\n{"status":"completed","risks":["No test covers it"]}\n```';
    progress({ kind: "turn_started" });
    const before = store.getState();
    const half = `${prose}\n\n${capsule.slice(0, 40)}`;
    progress({ kind: "text_streaming", reasoning: "", content: half });
    expect((await fetch("fetchSubAgentChat")).streamingText).toBe(prose);
    expect(store.getState()).toBe(before);
    const content = `${prose}\n\n${capsule}`;
    progress({ kind: "turn", turn: 1, toolCalls: [], reasoning: "", content });
    end();
    const { messages } = await fetch("fetchSubAgentChat");
    const text = rowsOf(messages, "assistant").at(-1)!.text;
    expect(text).toContain(prose);
    expect(text).toContain("No test covers it");
    expect(text).not.toContain("sub_agent_result");
  });

  it("leaves no step running when the agent was stopped mid-call", async () => {
    const { start, progress, fetch, end } = world();
    start("Correct the low tide");
    progress({ kind: "turn_started" });
    const args = '{"path":"tide.py"}';
    progress({
      kind: "tool_started",
      toolCallId: "c9",
      toolName: "workspace_read",
      argumentsJson: args
    });
    end("failed");
    const { messages, liveTurnPresentation } = await fetch("fetchSubAgentChat");
    expect(liveTurnPresentation).toBeNull();
    expect(JSON.stringify(messages)).not.toContain('"phase":"running"');
  });

  it("refuses an agent the chat does not know", async () => {
    const { fetch } = world();
    await expect(fetch("fetchSubAgentChat")).rejects.toThrow(`Sub-agent not found: ${AGENT}`);
  });

  it("is stopped only through the chat it works for", async () => {
    const { start, fetch } = world();
    const abort = new AbortController();
    const close = allowUserStop(AGENT, abort);
    expect(await fetch("stopSubAgent")).toEqual({ success: false });
    start("Check the tides");
    expect(await fetch("stopSubAgent", { id: "s2" })).toEqual({ success: false });
    expect(abort.signal.aborted).toBe(false);

    expect(await fetch("stopSubAgent")).toEqual({ success: true });

    expect(abort.signal.aborted).toBe(true);
    close();
  });
});
