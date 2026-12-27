import { describe, expect, it } from "vitest";

import { DISPLAY_LOCALES } from "../../utils/display-locale.js";
import { agentRowStatus, type AgentRowFacts } from "./agent-row-status.js";
import { statusLabel } from "./diagnostic-text.js";

const facts = (over: Partial<AgentRowFacts> = {}): AgentRowFacts => ({
  waiting: false,
  trust: undefined,
  paused: false,
  problemCount: 0,
  lastRunStatus: undefined,
  ...over
});

describe("agentRowStatus", () => {
  it("ranks a waiting run above everything", () => {
    expect(
      agentRowStatus(facts({ waiting: true, trust: "changed", paused: true, problemCount: 1 }))
    ).toBe("waiting");
    expect(agentRowStatus(facts({ lastRunStatus: "waiting" }))).toBe("waiting");
  });

  it("asks for consent before pause and configuration", () => {
    for (const trust of ["untrusted", "changed"] as const) {
      expect(agentRowStatus(facts({ trust, paused: true, problemCount: 1 }))).toBe("needs_trust");
    }
    expect(agentRowStatus(facts({ trust: "trusted" }))).toBe("idle");
  });

  it("shows a pause unless the last run failed", () => {
    expect(agentRowStatus(facts({ paused: true, problemCount: 2 }))).toBe("paused");
    expect(agentRowStatus(facts({ paused: true, lastRunStatus: "running" }))).toBe("paused");
    expect(agentRowStatus(facts({ paused: true, lastRunStatus: "failed" }))).toBe("failed");
  });

  it("shows a broken configuration above the last run", () => {
    for (const lastRunStatus of ["running", "completed", "failed"] as const) {
      expect(agentRowStatus(facts({ problemCount: 1, lastRunStatus }))).toBe("needs_fix");
    }
  });

  it("otherwise shows the last run", () => {
    for (const lastRunStatus of ["running", "completed", "failed", "cancelled"] as const) {
      expect(agentRowStatus(facts({ lastRunStatus }))).toBe(lastRunStatus);
    }
    expect(agentRowStatus(facts())).toBe("idle");
    for (const locale of DISPLAY_LOCALES) expect(statusLabel("needs_fix", locale)).toBeTruthy();
  });
});
