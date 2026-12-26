import { afterEach, describe, expect, it, vi } from "vitest";
import { BroadcastFallbackPlane, broadcastFallbackPlane } from "./broadcast-fallback-plane.js";
import { diagnoseFullStateFallback, lightweightPatch } from "./state-broadcaster.js";
import type { StateSnapshot } from "./state-snapshot-types.js";

function baseSnapshot(overrides: Partial<StateSnapshot> = {}): StateSnapshot {
  return {
    runtimeInstanceId: "test-runtime",
    sessionId: "s1",
    messages: [],
    generating: false,
    streamingText: null,
    liveTurnPresentation: null,
    ...overrides
  } as StateSnapshot;
}

describe("BroadcastFallbackPlane", () => {
  afterEach(() => {
    broadcastFallbackPlane.reset();
    vi.restoreAllMocks();
  });

  it("rate-limits warn logs while counting every fallback", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const plane = new BroadcastFallbackPlane();

    plane.note({ reason: "unpatchable_field", field: "sessionId" });
    plane.note({ reason: "unpatchable_field", field: "sessionId" });
    plane.note({ reason: "messages_delta_unsafe" });

    expect(plane.snapshot().fullStateBroadcasts).toBe(3);
    expect(plane.snapshot().byReason["unpatchable_field:sessionId"]).toBe(2);
    expect(plane.snapshot().byReason.messages_delta_unsafe).toBe(1);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toContain("full state fallback");
  });

  it("diagnose mirrors lightweightPatch gates", () => {
    expect(diagnoseFullStateFallback(null, baseSnapshot())).toEqual({
      reason: "no_previous"
    });

    const previous = baseSnapshot({ sessionId: "old" });
    const next = baseSnapshot({ sessionId: "new" });
    expect(lightweightPatch(previous, next)).toBeNull();
    expect(diagnoseFullStateFallback(previous, next)).toMatchObject({
      reason: "unpatchable_field",
      field: "sessionId"
    });
  });

  it("names every changed non-live field, not only the first", () => {
    const previous = baseSnapshot({ sessionId: "old" });
    const next = baseSnapshot({ sessionId: "new" });
    (previous as unknown as Record<string, unknown>).approvalMode = "ask";
    (next as unknown as Record<string, unknown>).approvalMode = "plan";
    (previous as unknown as Record<string, unknown>).modelChoices = [];
    (next as unknown as Record<string, unknown>).modelChoices = [];

    expect(diagnoseFullStateFallback(previous, next)).toEqual({
      reason: "unpatchable_field",
      field: "sessionId",
      fields: ["sessionId", "approvalMode", "modelChoices"],
      detail: 'snapshot field "sessionId" changed'
    });
  });

  it("counts and logs each field of a multi-field fallback", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const plane = new BroadcastFallbackPlane();

    plane.note({
      reason: "unpatchable_field",
      field: "approvalMode",
      fields: ["approvalMode", "modelChoices"]
    });

    expect(plane.snapshot().fullStateBroadcasts).toBe(1);
    expect(plane.snapshot().byReason).toEqual({
      "unpatchable_field:approvalMode": 1,
      "unpatchable_field:modelChoices": 1
    });
    expect(plane.snapshot().lastField).toBe("approvalMode");
    expect(String(warn.mock.calls[0]?.[0])).toContain(
      "field=approvalMode fields=approvalMode,modelChoices"
    );
  });

  it("classifies unsafe messagesDelta as messages_delta_unsafe", () => {
    const previous = baseSnapshot({
      messages: [
        { id: "a", order: 1 },
        { id: "b", order: 2 }
      ]
    });
    // Reorder — id-stable upsert path refuses.
    const next = baseSnapshot({
      messages: [
        { id: "b", order: 2 },
        { id: "a", order: 1 }
      ]
    });
    expect(lightweightPatch(previous, next)).toBeNull();
    expect(diagnoseFullStateFallback(previous, next)).toMatchObject({
      reason: "messages_delta_unsafe",
      detail: "messagesDelta refused (reorder)"
    });
  });
});
