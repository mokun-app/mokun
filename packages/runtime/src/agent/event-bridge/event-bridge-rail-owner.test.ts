/** A finished turn has its rail on one assistant row, however often the run answered. */
import { describe, expect, it } from "vitest";

import { AgentEventBridge } from "./agent-event-bridge.js";
import { AgentStore } from "../store/agent-store.js";
import type { AgentEventHandler, AnyAgentEvent, EventSubscription } from "../events.js";
import { migrateTurnPresentations } from "../presentation/turn-presentation-migrate.js";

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
  store.applyUserMessage("Where are the tide notes?");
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
  const emit = (event: Record<string, unknown>) =>
    orchestrator.emit({ orchestratorId: "main", ...event } as AnyAgentEvent);
  const look = (id: string) => {
    const call = { name: "workspace_glob", arguments: JSON.stringify({ pattern: `${id}/*.md` }) };
    emit({ type: "turn_started" });
    emit({
      type: "turn_ended",
      content: "",
      toolCalls: [{ id, type: "function", function: call }]
    });
    emit({ type: "tool_call", toolName: call.name, toolCallId: id, arguments: call.arguments });
    emit({ type: "tool_result", toolName: call.name, toolCallId: id, output: "notes.md" });
  };
  const say = (content: string) => {
    emit({ type: "turn_started" });
    emit({ type: "turn_ended", content });
  };
  return { store, bridge, look, say };
}

const rails = (store: AgentStore) =>
  store.getState().messages.filter((message) => message.turnPresentation);
const calls = (store: AgentStore) =>
  rails(store).flatMap((message) =>
    message.turnPresentation!.steps.flatMap((step) => step.toolCallId ?? [])
  );

describe("rail ownership of a live turn", () => {
  it("leaves one cumulative rail on the last answer once the run ends", () => {
    const { store, bridge, look, say } = harness();
    look("harbour");
    say("They are in the harbour folder.");
    look("pier");
    say("The pier folder has them too.");
    bridge.finalizeUserTurnPresentation();
    expect(rails(store).map((message) => message.text)).toEqual(["The pier folder has them too."]);
    expect(calls(store)).toEqual(["harbour", "pier"]);
    expect(migrateTurnPresentations(store.getState().messages).changed).toBe(false);
  });

  it("folds the turn above a steered message onto one row", () => {
    const { store, bridge, look, say } = harness();
    look("harbour");
    say("They are in the harbour folder.");
    look("pier");
    say("The pier folder has them too.");
    store.applySteeredUserMessage("and the lighthouse?", bridge.splitLiveTurnBeforeSteer());
    expect(rails(store)).toHaveLength(1);
    expect(calls(store)).toEqual(["harbour", "pier"]);
  });
});
