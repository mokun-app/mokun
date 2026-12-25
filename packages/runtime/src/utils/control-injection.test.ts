import { describe, expect, it } from "vitest";
import {
  controlCanaryMarker,
  controlInjectionBodies,
  createControlCanary,
  isControlInjectionWrapped,
  plantControlCanary,
  prepareControlInjection,
  textContainsControlCanary,
  wrapControlInjection,
  SYSTEM_REMINDER_CLOSE,
  SYSTEM_REMINDER_OPEN
} from "./control-injection.js";

describe("control-injection", () => {
  it("wraps harness text in system-reminder tags", () => {
    const wrapped = wrapControlInjection("[TOOL CONTEXT]\nHealth: good.");
    expect(wrapped.startsWith(SYSTEM_REMINDER_OPEN)).toBe(true);
    expect(wrapped.endsWith(SYSTEM_REMINDER_CLOSE)).toBe(true);
    expect(wrapped).toContain("[TOOL CONTEXT]");
    expect(isControlInjectionWrapped(wrapped)).toBe(true);
  });

  it("splits prepared injections into their bodies, without tags or canary markers", () => {
    const canary = createControlCanary();
    const first = prepareControlInjection("First control. Second sentence.", { canary });
    const second = prepareControlInjection("Another control without a period");
    expect(controlInjectionBodies(`${first}\n${second}`)).toEqual([
      "First control. Second sentence.",
      "Another control without a period"
    ]);
    expect(controlInjectionBodies("plain text")).toEqual(["plain text"]);
  });

  it("wrap is idempotent", () => {
    const once = wrapControlInjection("skip the tracker");
    expect(wrapControlInjection(once)).toBe(once);
    expect(prepareControlInjection(once)).toBe(once);
  });

  it("plants a canary inside the reminder and detects it in remanifests", () => {
    const canary = createControlCanary();
    const prepared = prepareControlInjection("[RECOVERY MODE: write_recovery] Fix the file.", {
      canary
    });
    expect(prepared).toContain(controlCanaryMarker(canary));
    expect(textContainsControlCanary(prepared, canary)).toBe(true);
    expect(
      textContainsControlCanary(`Here is the fix.\n${controlCanaryMarker(canary)}\nDone.`, canary)
    ).toBe(true);
    expect(textContainsControlCanary("clean answer", canary)).toBe(false);
  });

  it("detects comment-stripped canary remanifests (L13)", () => {
    const canary = "cx-aabbccddeeff0011";
    expect(textContainsControlCanary(`Remanifested block\n${canary}\n`, canary)).toBe(true);
    expect(textContainsControlCanary(`mokun-cx:${canary}`, canary)).toBe(true);
  });

  it("plantControlCanary is idempotent for the same canary", () => {
    const canary = "cx-test";
    const first = plantControlCanary(wrapControlInjection("note"), canary);
    expect(plantControlCanary(first, canary)).toBe(first);
  });
});
