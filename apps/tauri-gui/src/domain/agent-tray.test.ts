import { describe, expect, it } from "vitest";
import { EMPTY_AGENTS_STATUS, readAgentsStatus } from "./agents.js";
import { mergeAgentTrays } from "./agent-tray.js";

describe("the status' tray", () => {
  it("reads the runtime's tray tolerantly and is empty without one", () => {
    expect(readAgentsStatus({ keepAlive: true }).tray).toEqual({
      waiting: [],
      agents: [],
      pausedAll: false
    });
    expect(
      readAgentsStatus({
        tray: {
          waiting: [{ sessionId: "s1", projectId: "p", title: "T", label: "L" }, { title: "x" }],
          agents: [
            { name: "a", title: "A", projectId: "p", paused: true, nextRunText: "Tomorrow" },
            { name: "b" },
            { title: "no name" }
          ],
          pausedAll: true
        }
      }).tray
    ).toEqual({
      waiting: [{ sessionId: "s1", projectId: "p", title: "T", label: "L" }],
      agents: [
        { name: "a", title: "A", projectId: "p", paused: true, nextRunText: "Tomorrow" },
        { name: "b", title: "b", projectId: "", paused: false }
      ],
      pausedAll: true
    });
  });

  it("merges two trays without duplicating a run or an agent", () => {
    const first = {
      waiting: [{ sessionId: "s1", projectId: "", title: "A", label: "" }],
      agents: [{ name: "a", title: "A", projectId: "", paused: false }],
      pausedAll: true
    };
    const second = {
      waiting: [
        { sessionId: "s1", projectId: "", title: "A", label: "" },
        { sessionId: "s2", projectId: "", title: "B", label: "" }
      ],
      agents: [
        { name: "a", title: "A", projectId: "", paused: false },
        { name: "b", title: "B", projectId: "", paused: false }
      ],
      pausedAll: false
    };
    const merged = mergeAgentTrays(first, second);
    expect(merged.waiting.map((entry) => entry.sessionId)).toEqual(["s1", "s2"]);
    expect(merged.agents.map((entry) => entry.name)).toEqual(["a", "b"]);
    expect(merged.pausedAll).toBe(false);
    expect(mergeAgentTrays(first, EMPTY_AGENTS_STATUS.tray).pausedAll).toBe(true);
  });

  it("marks the second runtime's rows and judges the pause across both", () => {
    const front = { waiting: [], agents: [], pausedAll: false };
    const back = {
      waiting: [{ sessionId: "s2", projectId: "", title: "B", label: "" }],
      agents: [{ name: "b", title: "B", projectId: "", paused: true }],
      pausedAll: true
    };
    const merged = mergeAgentTrays(front, back);
    expect(merged.agents[0]?.background).toBe(true);
    expect(merged.waiting[0]?.background).toBe(true);
    expect(merged.backgroundAgents).toBe(true);
    // An empty runtime in front does not hide that every agent behind it is paused.
    expect(merged.pausedAll).toBe(true);
    const livePaused = {
      ...front,
      agents: [{ name: "a", title: "A", projectId: "", paused: false }]
    };
    expect(mergeAgentTrays(livePaused, back).pausedAll).toBe(false);
    expect(mergeAgentTrays(front, EMPTY_AGENTS_STATUS.tray).backgroundAgents).toBeUndefined();
  });

  it("reads needsTrust on a tray agent", () => {
    const tray = readAgentsStatus({
      tray: {
        agents: [
          { name: "a", needsTrust: true },
          { name: "b", needsTrust: "yes" }
        ]
      }
    }).tray;
    expect(tray.agents.map((agent) => agent.needsTrust)).toEqual([true, undefined]);
  });
});
