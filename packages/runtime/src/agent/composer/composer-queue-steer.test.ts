import { describe, expect, it } from "vitest";

import { AgentEventBridge } from "../event-bridge/agent-event-bridge.js";
import { AgentStore } from "../store/agent-store.js";
import type { AgentEventHandler, AnyAgentEvent, EventSubscription } from "../events.js";
import { normalizeComposerQueueItem } from "./composer-queue.js";
import { takeSteeredComposerInputs, type SteerHandOffHost } from "./composer-queue-steer.js";
import type { HookRunResult } from "../../hooks/project-hooks.js";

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

function harness() {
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

function toolTurn(orchestrator: FakeOrchestrator, id: string, path: string): void {
  orchestrator.emit({ type: "turn_started", orchestratorId: "main" });
  orchestrator.emit({
    type: "content",
    orchestratorId: "main",
    toolCalls: [
      {
        id,
        type: "function",
        function: { name: "workspace_read", arguments: JSON.stringify({ path }) }
      }
    ]
  });
  orchestrator.emit({
    type: "tool_result",
    orchestratorId: "main",
    toolName: "workspace_read",
    toolCallId: id,
    output: "export const a = 1;"
  });
}

function queueSteered(store: AgentStore, text: string) {
  const item = normalizeComposerQueueItem({ text, steer: true })!;
  store.setState((prev) => ({ ...prev, composerQueue: [item] }));
  return item;
}

function steerHost(store: AgentStore, overrides: Partial<SteerHandOffHost> = {}): SteerHandOffHost {
  return {
    store,
    workspaceRoot: "/tmp/ws",
    getEpoch: () => 0,
    splitLiveTurn: () => undefined,
    ...overrides
  };
}

const hookRunner = (result: HookRunResult) => ({
  prompts: [] as string[],
  async run(_event: "UserPromptSubmit", input: Record<string, unknown>) {
    this.prompts.push(String(input.prompt));
    return result;
  }
});

describe("steered queue item hand-off", () => {
  it("inserts the steered bubble mid-run without resetting the run; earlier steps stay above it", async () => {
    const { store, orchestrator, bridge } = harness();
    store.applyUserMessage("Start the dev server");
    toolTurn(orchestrator, "call-1", "src/a.ts");
    queueSteered(store, "use port 4000");

    const joined = await takeSteeredComposerInputs(
      steerHost(store, { splitLiveTurn: () => bridge.splitLiveTurnBeforeSteer() })
    );
    expect(joined).toEqual([{ text: "use port 4000" }]);

    let state = store.getState();
    expect(state.generating).toBe(true);
    expect(state.composerQueue).toEqual([]);
    expect(state.liveTurnPresentation).toBeNull();
    const steerIndex = state.messages.findIndex(
      (m) => m.role === "user" && m.text === "use port 4000"
    );
    const preSteerAssistant = state.messages
      .slice(0, steerIndex)
      .reverse()
      .find((m) => m.role === "assistant");
    expect(preSteerAssistant?.turnPresentation?.steps.map((s) => s.toolCallId)).toContain("call-1");

    toolTurn(orchestrator, "call-2", "src/b.ts");
    orchestrator.emit({ type: "turn_started", orchestratorId: "main" });
    orchestrator.emit({ type: "content", orchestratorId: "main", content: "Using port 4000." });
    orchestrator.emit({ type: "turn_ended", orchestratorId: "main", content: "Using port 4000." });

    state = store.getState();
    const finalAssistant = [...state.messages].reverse().find((m) => m.role === "assistant");
    const finalIds = finalAssistant?.turnPresentation?.steps.map((s) => s.toolCallId) ?? [];
    expect(finalIds).toContain("call-2");
    expect(finalIds).not.toContain("call-1");
    expect(state.messages.indexOf(finalAssistant!)).toBeGreaterThan(steerIndex);
  });

  it("runs the UserPromptSubmit hook; a block returns the item to the queue with the reason", async () => {
    const store = new AgentStore({ messages: [] });
    store.applyUserMessage("Start the dev server");
    const item = queueSteered(store, "rm -rf the build dir");
    const runner = hookRunner({ blocked: true, reason: "no destructive asks" });

    const joined = await takeSteeredComposerInputs(steerHost(store, { hookRunner: runner }));

    expect(runner.prompts).toEqual(["rm -rf the build dir"]);
    expect(joined).toEqual([]);
    const queue = store.getState().composerQueue ?? [];
    expect(queue).toHaveLength(1);
    expect(queue[0]).toMatchObject({ id: item.id, steerBlockedReason: "no destructive asks" });
    expect(queue[0]!.steer).toBeUndefined();
    expect(store.getState().messages.some((m) => m.text === "rm -rf the build dir")).toBe(false);
  });

  it("passes hook additionalContext along with the steered message", async () => {
    const store = new AgentStore({ messages: [] });
    store.applyUserMessage("Start the dev server");
    queueSteered(store, "use port 4000");
    const joined = await takeSteeredComposerInputs(
      steerHost(store, {
        hookRunner: hookRunner({ blocked: false, additionalContext: "ports 4000-4100 are free" })
      })
    );
    expect(joined).toEqual([{ text: "use port 4000", hookContext: "ports 4000-4100 are free" }]);
  });

  it("an item whose run was stopped while its hook ran goes back to the queue", async () => {
    const store = new AgentStore({ messages: [] });
    store.applyUserMessage("Start the dev server");
    queueSteered(store, "use port 4000");
    let epoch = 0;
    const joined = await takeSteeredComposerInputs(
      steerHost(store, {
        getEpoch: () => epoch,
        hookRunner: {
          async run() {
            epoch += 1; // the user pressed Stop meanwhile
            return { blocked: false };
          }
        }
      })
    );
    expect(joined).toEqual([]);
    expect(store.getState().composerQueue?.map((i) => i.text)).toEqual(["use port 4000"]);
    expect(store.getState().composerQueue?.[0]?.steer).toBeUndefined();
  });
});
