import { describe, expect, it } from "vitest";
import { readTurnPresentation } from "./presentation-turn.js";

function wireTurn(): Record<string, unknown> {
  return {
    turnId: "turn-1",
    startedAt: 5,
    steps: [
      { id: "a", kind: "tool", phase: "completed", title: "Read", summary: "Read", icon: "read" },
      { id: "b", kind: "tool", phase: "running", title: "Edit", summary: "Edit", icon: "write" }
    ]
  };
}

describe("readTurnPresentation", () => {
  it("returns the identical view for the same wire object", () => {
    const wire = wireTurn();
    const first = readTurnPresentation(wire);
    expect(first?.steps).toHaveLength(2);
    expect(readTurnPresentation(wire)).toBe(first);
  });

  it("returns a new view for a changed wire object", () => {
    const wire = wireTurn();
    const first = readTurnPresentation(wire);
    const next = readTurnPresentation({ ...wire, startedAt: 6 });
    expect(next).not.toBe(first);
    expect(next?.startedAt).toBe(6);
  });

  it("keeps the parsed identity of unchanged steps when the rail changes", () => {
    const wire = wireTurn();
    const steps = wire.steps as Record<string, unknown>[];
    const first = readTurnPresentation(wire)!;
    const grown = readTurnPresentation({
      ...wire,
      steps: [
        steps[0],
        { ...steps[1], phase: "completed" },
        { id: "c", kind: "thinking", phase: "running", title: "T", summary: "…", icon: "memory" }
      ]
    })!;
    expect(grown.steps[0]).toBe(first.steps[0]);
    expect(grown.steps[1]).not.toBe(first.steps[1]);
    expect(grown.steps).toHaveLength(3);
  });

  it("caches a malformed rail as null and never throws on non-objects", () => {
    const bad = { turnId: "t", steps: [{ id: "x" }] };
    expect(readTurnPresentation(bad)).toBeNull();
    expect(readTurnPresentation(bad)).toBeNull();
    expect(readTurnPresentation(null)).toBeNull();
    expect(readTurnPresentation("text")).toBeNull();
  });
});
