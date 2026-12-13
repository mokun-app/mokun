import { describe, expect, it } from "vitest";
import { resolveCompanionMood, type CompanionMoodInput } from "./companion-mood.js";

function input(overrides: Partial<CompanionMoodInput>): CompanionMoodInput {
  return {
    generating: false,
    generationPhase: "idle",
    activeTool: null,
    streamingText: null,
    activeSubAgents: [],
    ...overrides
  };
}

describe("resolveCompanionMood", () => {
  it("rests when nothing is generating", () => {
    expect(resolveCompanionMood(input({}))).toBe("idle");
    expect(resolveCompanionMood(input({ generationPhase: "stopped" }))).toBe("idle");
  });

  it("waits whenever the run is parked on the user", () => {
    for (const phase of ["awaiting_permission", "awaiting_input"] as const) {
      expect(
        resolveCompanionMood(
          input({ generating: true, generationPhase: phase, activeTool: "shell" })
        )
      ).toBe("waiting");
    }
  });

  it("reports a failed run", () => {
    expect(resolveCompanionMood(input({ generationPhase: "failed" }))).toBe("failed");
  });

  it("thinks before any tool or answer text shows up", () => {
    expect(resolveCompanionMood(input({ generating: true, generationPhase: "working" }))).toBe(
      "thinking"
    );
    expect(
      resolveCompanionMood(input({ generating: true, generationPhase: "waiting_provider" }))
    ).toBe("thinking");
    // A submit that has not flipped the phase yet is still work in flight.
    expect(resolveCompanionMood(input({ generating: true }))).toBe("thinking");
  });

  it("works while a tool, a running sub-agent, or compaction is active", () => {
    const base = { generating: true, generationPhase: "working" as const };
    expect(resolveCompanionMood(input({ ...base, activeTool: "read_file" }))).toBe("working");
    expect(
      resolveCompanionMood(
        input({
          ...base,
          activeSubAgents: [{ id: "a", name: "a", type: "general", status: "running", goal: "g" }]
        })
      )
    ).toBe("working");
    expect(resolveCompanionMood(input({ generating: true, generationPhase: "compacting" }))).toBe(
      "working"
    );
  });

  it("writes while answer text streams and no tool runs", () => {
    const base = { generating: true, generationPhase: "working" as const, streamingText: "Hi" };
    expect(resolveCompanionMood(input(base))).toBe("writing");
    expect(resolveCompanionMood(input({ ...base, activeTool: "web_search" }))).toBe("working");
  });
});
