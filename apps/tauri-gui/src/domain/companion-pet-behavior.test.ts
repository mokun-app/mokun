import { describe, expect, it } from "vitest";
import {
  COMPANION_CELEBRATION_MS,
  COMPANION_PAT_MS,
  COMPANION_SLEEP_AFTER_MS,
  initialCompanionBehavior,
  isCompanionPatting,
  nextCompanionChangeAt,
  observeCompanionMood,
  patCompanion,
  readCompanionMood,
  resolveCompanionPose
} from "./companion-pet-behavior.js";

const T0 = 1_000_000;

describe("companion pet behavior", () => {
  it("rests on unknown or missing wire moods", () => {
    expect(readCompanionMood(undefined)).toBe("idle");
    expect(readCompanionMood("dancing")).toBe("idle");
    expect(readCompanionMood("writing")).toBe("writing");
  });

  it("celebrates a busy run that settles, then rests", () => {
    let b = initialCompanionBehavior("idle", T0);
    b = observeCompanionMood(b, "working", T0);
    b = observeCompanionMood(b, "idle", T0 + 5_000);
    expect(resolveCompanionPose(b, T0 + 6_000)).toBe("celebrating");
    expect(nextCompanionChangeAt(b, T0 + 6_000)).toBe(T0 + 5_000 + COMPANION_CELEBRATION_MS);
    expect(resolveCompanionPose(b, T0 + 5_000 + COMPANION_CELEBRATION_MS)).toBe("idle");
  });

  it("never celebrates questions or failures, and new work cancels a celebration", () => {
    let b = initialCompanionBehavior("thinking", T0);
    b = observeCompanionMood(b, "waiting", T0);
    expect(resolveCompanionPose(b, T0 + 1)).toBe("waiting");
    b = observeCompanionMood(b, "failed", T0 + 10);
    b = observeCompanionMood(b, "idle", T0 + 20);
    expect(resolveCompanionPose(b, T0 + 21)).toBe("idle");

    let c = observeCompanionMood(initialCompanionBehavior("writing", T0), "idle", T0);
    c = observeCompanionMood(c, "thinking", T0 + 100);
    expect(resolveCompanionPose(c, T0 + 200)).toBe("thinking");
  });

  it("keeps the same object for an unchanged mood", () => {
    const b = initialCompanionBehavior("working", T0);
    expect(observeCompanionMood(b, "working", T0 + 1)).toBe(b);
  });

  it("dozes off when quiet and wakes when petted", () => {
    let b = initialCompanionBehavior("idle", T0);
    const later = T0 + COMPANION_SLEEP_AFTER_MS + 1;
    expect(resolveCompanionPose(b, later)).toBe("sleeping");
    b = patCompanion(b, later);
    expect(resolveCompanionPose(b, later + 1)).toBe("idle");
    expect(isCompanionPatting(b, later + 200)).toBe(true);
    expect(isCompanionPatting(b, later + COMPANION_PAT_MS)).toBe(false);
    expect(nextCompanionChangeAt(b, later + 1)).toBe(later + COMPANION_PAT_MS);
  });

  it("has no scheduled change while busy", () => {
    expect(nextCompanionChangeAt(initialCompanionBehavior("working", T0), T0 + 1)).toBeNull();
  });
});
