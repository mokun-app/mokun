import { describe, expect, it } from "vitest";
import {
  INITIAL_SUB_AGENT_CUPS,
  nextSubAgentCupChangeAt,
  observeSubAgentCups,
  SUB_AGENT_CUP_BADGE_MS,
  SUB_AGENT_CUP_FADE_MS,
  subAgentCupsView,
  type SubAgentCupSource
} from "./sub-agent-cups.js";

const run = (id: string, startedAt: number, status: SubAgentCupSource["status"] = "running") => ({
  agentId: id,
  name: id.toUpperCase(),
  icon: undefined,
  status,
  activity: status === "running" ? "Reading" : null,
  steps: 2,
  startedAt
});

describe("sub-agent cups", () => {
  it("shows running agents oldest to newest, the newest nearest the pet", () => {
    const state = observeSubAgentCups(INITIAL_SUB_AGENT_CUPS, [run("a", 1), run("b", 2)], 10);
    expect(subAgentCupsView(state, 10).visible.map((cup) => cup.agentId)).toEqual(["a", "b"]);
  });

  it("keeps three cups and counts the rest, dropping the oldest first", () => {
    const runs = ["a", "b", "c", "d", "e"].map((id, index) => run(id, index));
    const view = subAgentCupsView(observeSubAgentCups(INITIAL_SUB_AGENT_CUPS, runs, 0), 0);
    expect(view.visible.map((cup) => cup.agentId)).toEqual(["c", "d", "e"]);
    expect(view.overflow).toBe(2);
  });

  it("badges a cup that ends, then fades it, then drops it", () => {
    let state = observeSubAgentCups(INITIAL_SUB_AGENT_CUPS, [run("a", 1)], 0);
    state = observeSubAgentCups(state, [run("a", 1, "completed")], 100);
    const badge = subAgentCupsView(state, 100 + SUB_AGENT_CUP_BADGE_MS - 1).visible[0];
    expect(badge).toMatchObject({ phase: "badge", outcome: "completed", activity: null });
    const fading = subAgentCupsView(state, 100 + SUB_AGENT_CUP_BADGE_MS).visible[0];
    expect(fading?.phase).toBe("fading");
    const gone = 100 + SUB_AGENT_CUP_BADGE_MS + SUB_AGENT_CUP_FADE_MS;
    expect(subAgentCupsView(state, gone).visible).toEqual([]);
    expect(observeSubAgentCups(state, [run("a", 1, "completed")], gone).cups.size).toBe(0);
  });

  it("marks failed and stopped runs with the failure outcome", () => {
    for (const status of ["failed", "interrupted"] as const) {
      let state = observeSubAgentCups(INITIAL_SUB_AGENT_CUPS, [run("a", 1)], 0);
      state = observeSubAgentCups(state, [run("a", 1, status)], 5);
      expect(subAgentCupsView(state, 5).visible[0]?.outcome).toBe("failed");
    }
  });

  it("gives no cup to a run that was already finished when first seen", () => {
    const state = observeSubAgentCups(INITIAL_SUB_AGENT_CUPS, [run("a", 1, "completed")], 0);
    expect(subAgentCupsView(state, 0).visible).toEqual([]);
  });

  it("treats a run that vanished from the list as completed", () => {
    let state = observeSubAgentCups(INITIAL_SUB_AGENT_CUPS, [run("a", 1)], 0);
    state = observeSubAgentCups(state, [], 50);
    expect(subAgentCupsView(state, 50).visible[0]).toMatchObject({
      phase: "badge",
      outcome: "completed"
    });
  });

  it("brings a resumed agent's cup back to running", () => {
    let state = observeSubAgentCups(INITIAL_SUB_AGENT_CUPS, [run("a", 1)], 0);
    state = observeSubAgentCups(state, [run("a", 1, "completed")], 10);
    state = observeSubAgentCups(state, [run("a", 1)], 20);
    expect(subAgentCupsView(state, 20).visible[0]?.phase).toBe("running");
  });

  it("reports the next moment its view changes by itself", () => {
    expect(nextSubAgentCupChangeAt(INITIAL_SUB_AGENT_CUPS, 0)).toBeNull();
    let state = observeSubAgentCups(INITIAL_SUB_AGENT_CUPS, [run("a", 1)], 0);
    expect(nextSubAgentCupChangeAt(state, 0)).toBeNull();
    state = observeSubAgentCups(state, [run("a", 1, "completed")], 100);
    expect(nextSubAgentCupChangeAt(state, 100)).toBe(100 + SUB_AGENT_CUP_BADGE_MS);
    expect(nextSubAgentCupChangeAt(state, 100 + SUB_AGENT_CUP_BADGE_MS)).toBe(
      100 + SUB_AGENT_CUP_BADGE_MS + SUB_AGENT_CUP_FADE_MS
    );
  });

  it("keeps the same state while nothing changed", () => {
    const state = observeSubAgentCups(INITIAL_SUB_AGENT_CUPS, [run("a", 1)], 0);
    expect(observeSubAgentCups(state, [run("a", 1)], 5)).toBe(state);
  });
});
