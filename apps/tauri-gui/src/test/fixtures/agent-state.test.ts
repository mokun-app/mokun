import { describe, expect, it } from "vitest";
import { readChatMessage, readTurnPresentation } from "../../domain/presentation.js";
import { emptySessionSnapshot, liveTurnSnapshot, populatedSessionSnapshot } from "./agent-state.js";

describe("agent-state fixtures", () => {
  it("empty session carries no rows", () => {
    const snapshot = emptySessionSnapshot();
    expect(snapshot.messages).toEqual([]);
    expect(snapshot.generating).toBe(false);
  });

  it("every populated row passes the timeline readers", () => {
    const snapshot = populatedSessionSnapshot();
    expect(snapshot.messages.length).toBeGreaterThan(0);
    for (const row of snapshot.messages) {
      expect(readChatMessage(row)).not.toBeNull();
    }
    const assistant = snapshot.messages.find(
      (row) => (row as { role?: string }).role === "assistant"
    ) as Record<string, unknown>;
    const turn = readTurnPresentation(assistant.turnPresentation);
    expect(turn?.collapseSummary).toBe("Read 1 file");
    expect(turn?.steps).toHaveLength(1);
  });

  it("live turn fixture carries runnable steps", () => {
    const turn = readTurnPresentation(liveTurnSnapshot());
    expect(turn?.steps.map((step) => step.phase)).toEqual(["completed", "running"]);
  });
});
