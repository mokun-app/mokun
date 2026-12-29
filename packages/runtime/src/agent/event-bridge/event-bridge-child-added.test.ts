import { describe, expect, it } from "vitest";

import { AgentStore } from "../store/agent-store.js";
import { AgentEventBridge } from "./agent-event-bridge.js";
import { handleChildAddedEvent, handleChildFinishedEvent } from "./event-bridge-child-added.js";

function bridgeFor(store: AgentStore) {
  return new AgentEventBridge({} as never, store, 0, {}, undefined, undefined, null);
}

const notices = (store: AgentStore): string[] =>
  store
    .getState()
    .messages.filter((m) => m.role === "system")
    .map((m) => m.text);

describe("sub-agent lifecycle events", () => {
  it("keeps a finished agent on the roster and opens a new block when it resumes", () => {
    const store = new AgentStore();
    const bridge = bridgeFor(store);
    const base = { orchestratorId: "p", childId: "subagent-1", childName: "Kern" };

    handleChildAddedEvent(bridge, {
      ...base,
      type: "child_added",
      agentType: "explore",
      goal: "Trace the refresh"
    });
    handleChildFinishedEvent(bridge, { ...base, type: "child_finished", outcome: "completed" });
    expect(store.getState().activeSubAgents).toEqual([
      expect.objectContaining({ id: "subagent-1", type: "explore", status: "completed" })
    ]);

    handleChildAddedEvent(bridge, {
      ...base,
      type: "child_added",
      agentType: "explore",
      goal: "Also check the tests",
      resumed: true
    });
    expect(store.getState().activeSubAgents).toEqual([
      expect.objectContaining({ id: "subagent-1", status: "running", goal: "Also check the tests" })
    ]);
    // The run record carries the outcome; there is no completion line.
    expect(notices(store)).toEqual([
      "▶ Sub-agent started: Kern — Trace the refresh",
      "▶ Sub-agent started: Kern — Also check the tests"
    ]);
  });

  it("marks a failed run as error", () => {
    const store = new AgentStore();
    const bridge = bridgeFor(store);
    const base = { orchestratorId: "p", childId: "subagent-2", childName: "Rivet" };
    handleChildAddedEvent(bridge, { ...base, type: "child_added", goal: "g" });
    handleChildFinishedEvent(bridge, { ...base, type: "child_finished", outcome: "failed" });
    expect(store.getState().activeSubAgents[0]).toMatchObject({ type: "general", status: "error" });
    const run = store.getState().messages.find((m) => m.subAgentRun)?.subAgentRun;
    expect(run?.status).toBe("failed");
    expect(notices(store)).toHaveLength(1);
  });
});
