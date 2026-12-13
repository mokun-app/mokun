import { describe, expect, it } from "vitest";

import type { AgentsStatusWire } from "../../ipc/protocol/agents.js";
import { localizeStateSnapshot } from "../../ipc/localized-state.js";
import { agentsTray, nextRunText, withAgentsTray } from "./tray-summary.js";

const status: AgentsStatusWire = {
  waiting: [
    { sessionId: "s1", agent: "a", title: "Morning", projectId: "p", toolName: "shell_exec" }
  ],
  unreadCount: 0,
  paused: true,
  nextRuns: [],
  agents: [
    {
      name: "a",
      title: "Morning",
      projectId: "p",
      paused: false,
      nextRunAt: "2026-11-08T08:00:00.000Z"
    },
    { name: "b", title: "Idle", projectId: "p", paused: true }
  ],
  keepAlive: true,
  tray: { waiting: [], agents: [], pausedAll: false }
};

describe("agents tray", () => {
  it("summarises waiting runs and agents in the caller's language", () => {
    const now = new Date("2026-11-07T10:00:00.000Z");
    const en = agentsTray(status, "en", now);
    expect(en.waiting).toEqual([
      { sessionId: "s1", projectId: "p", title: "Morning", label: "Run a command" }
    ]);
    expect(en.pausedAll).toBe(true);
    expect(en.agents[0]!.nextRunText).toMatch(/\d/);
    expect(en.agents[1]).toEqual({
      name: "b",
      title: "Idle",
      projectId: "p",
      paused: true,
      needsTrust: false
    });
    const untrusted = agentsTray(
      { ...status, agents: [{ ...status.agents[1]!, trust: "untrusted" }] },
      "en",
      now
    );
    expect(untrusted.agents[0]!.needsTrust).toBe(true);
    expect(agentsTray(status, "de", now).waiting[0]!.label).not.toBe("Run a command");
  });

  it("writes a far run with a date and keeps the answer stable per status and language", () => {
    const now = new Date("2026-11-07T10:00:00.000Z");
    expect(nextRunText("2026-12-24T08:00:00.000Z", "en", now)).toMatch(/12\/24\/26|24/);
    expect(withAgentsTray(status, "de")).toBe(withAgentsTray(status, "de"));
  });

  it("rides the localized snapshot", () => {
    const snapshot = { agentsStatus: status, messages: [] } as never;
    const out = localizeStateSnapshot(snapshot, "de") as { agentsStatus: AgentsStatusWire };
    expect(out.agentsStatus.tray.waiting[0]!.label).toBe(
      agentsTray(status, "de").waiting[0]!.label
    );
  });
});

describe("nextRunText in the host's zone", () => {
  it("reads the hour and the day boundary in the zone given, not the process's", () => {
    // 23:30 UTC on Nov 11 is 08:30 on Nov 12 in Tokyo.
    const now = new Date("2026-11-11T10:00:00.000Z");
    const iso = "2026-11-11T23:30:00.000Z";
    expect(nextRunText(iso, "en", now, "UTC")).toBe("11:30 PM");
    expect(nextRunText(iso, "en", now, "Asia/Tokyo")).toMatch(/^Thu,? 8:30 AM$/);
  });
});
