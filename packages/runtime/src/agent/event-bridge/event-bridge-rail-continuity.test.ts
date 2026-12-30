/** The live rail covers every tool row of the running turn: calls nobody announced, and discards. */
import { describe, expect, it } from "vitest";

import { AgentEventBridge } from "./agent-event-bridge.js";
import { AgentStore } from "../store/agent-store.js";
import type { AgentEventHandler, AnyAgentEvent, EventSubscription } from "../events.js";

class FakeOrchestrator {
  private handler: AgentEventHandler | null = null;

  on(handler: AgentEventHandler): EventSubscription {
    this.handler = handler;
    return { unsubscribe: () => (this.handler = null) };
  }

  emit(event: AnyAgentEvent): void {
    this.handler?.(event);
  }

  getQaGateState(): undefined {
    return undefined;
  }

  getEvidenceLedger(): undefined {
    return undefined;
  }

  getSlicePlanActive(): boolean {
    return false;
  }
}

function harness(): { store: AgentStore; orchestrator: FakeOrchestrator } {
  const store = new AgentStore({ messages: [] });
  store.applyUserMessage("Where are the notes?");
  const orchestrator = new FakeOrchestrator();
  new AgentEventBridge(orchestrator as never, store, 0, {}, undefined, undefined, null).attach();
  orchestrator.emit({ type: "turn_started", orchestratorId: "main" });
  return { store, orchestrator };
}

function toolSteps(store: AgentStore) {
  return (store.getState().liveTurnPresentation?.steps ?? []).filter(
    (step) => step.kind === "tool"
  );
}

describe("live rail continuity", () => {
  it("opens the step of a result whose call was never announced", () => {
    const { store, orchestrator } = harness();
    orchestrator.emit({
      type: "tool_result",
      orchestratorId: "main",
      toolName: "workspace_glob",
      toolCallId: "call-unrun",
      output: "Error: not run"
    });
    const steps = toolSteps(store);
    expect(steps).toHaveLength(1);
    expect(steps[0]).toMatchObject({ toolCallId: "call-unrun", phase: "failed" });
    expect(steps[0]?.title).toBeTruthy();
    expect(steps[0]?.icon).toBeTruthy();
  });

  it("runs a reply's first call as it streams, up to the files its arguments name", () => {
    const { store, orchestrator } = harness();
    const paths = ["notes/garden.md", "notes/tides.md"];
    const call = {
      orchestratorId: "main",
      toolName: "workspace_read",
      toolCallId: "call-first",
      arguments: JSON.stringify({ paths })
    };
    orchestrator.emit({
      type: "content",
      orchestratorId: "main",
      content: "",
      toolCalls: [
        { id: "call-first", type: "function", function: { name: "workspace_read", arguments: "" } }
      ]
    } as never);
    expect(toolSteps(store)).toMatchObject([{ phase: "running" }]);
    orchestrator.emit({ type: "tool_call", ...call });
    expect(toolSteps(store)).toMatchObject([{ phase: "running", targetPaths: paths }]);
    orchestrator.emit({ type: "tool_result", ...call, output: "=== notes/garden.md ===" });
    expect(toolSteps(store)).toMatchObject([{ phase: "completed", targetPaths: paths }]);
    const groups = store.getState().liveTurnPresentation?.groups;
    expect(groups?.[0]?.chips.map((chip) => chip.text)).toEqual(["Explored 2 files"]);
  });

  it("completes that step when the unannounced call succeeded", () => {
    const { store, orchestrator } = harness();
    orchestrator.emit({
      type: "tool_result",
      orchestratorId: "main",
      toolName: "workspace_glob",
      toolCallId: "call-quiet",
      output: "notes/garden.md"
    });
    expect(toolSteps(store)).toEqual([
      expect.objectContaining({ toolCallId: "call-quiet", phase: "completed" })
    ]);
  });

  it("keeps the earlier tools on the rail through a silent discard", () => {
    const { store, orchestrator } = harness();
    orchestrator.emit({
      type: "tool_call",
      orchestratorId: "main",
      toolName: "workspace_glob",
      toolCallId: "call-1",
      arguments: JSON.stringify({ pattern: "notes/*.md" })
    });
    orchestrator.emit({
      type: "tool_result",
      orchestratorId: "main",
      toolName: "workspace_glob",
      toolCallId: "call-1",
      output: "notes/garden.md"
    });
    orchestrator.emit({ type: "turn_discarded", orchestratorId: "main", silent: true });
    expect(toolSteps(store).map((step) => step.toolCallId)).toEqual(["call-1"]);
  });

  it("leaves no rail when a silently discarded turn had nothing on it", () => {
    const { store, orchestrator } = harness();
    orchestrator.emit({ type: "content", orchestratorId: "main", reasoningContent: "Draft." });
    orchestrator.emit({ type: "turn_discarded", orchestratorId: "main", silent: true });
    expect(store.getState().liveTurnPresentation).toBeNull();
  });
});
