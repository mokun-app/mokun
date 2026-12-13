import { describe, expect, it } from "vitest";
import {
  ASSUMED_CONTEXT_WINDOW_NOTE,
  contextMeterInput,
  contextMeterLabel,
  contextMeterRatio,
  isContextWindowAssumed,
  readContextUsageLevel
} from "./ContextMeter.js";

describe("ContextMeter", () => {
  it("computes occupancy ratio and clamps", () => {
    expect(contextMeterRatio(0, 65_536)).toBe(0);
    expect(contextMeterRatio(32_768, 65_536)).toBe(0.5);
    expect(contextMeterRatio(100_000, 65_536)).toBe(1);
    expect(contextMeterRatio(10, 0)).toBe(0);
  });

  it("flags an assumed window in the meter label only when the runtime says so", () => {
    const meter = contextMeterInput({ contextTokens: 1_000, maxContextTokens: 65_536 });
    expect(contextMeterLabel(meter)).toBe("Context 1,000 / 65,536 tokens (2%)");
    expect(contextMeterLabel({ ...meter, assumed: true })).toBe(
      `Context 1,000 / 65,536 tokens (2%) — ${ASSUMED_CONTEXT_WINDOW_NOTE}`
    );
    expect(isContextWindowAssumed("assumed")).toBe(true);
    expect(isContextWindowAssumed("discovered")).toBe(false);
    expect(isContextWindowAssumed(undefined)).toBe(false);
  });

  it("reads the runtime usage level and treats anything else as normal", () => {
    expect(readContextUsageLevel("critical")).toBe("critical");
    expect(readContextUsageLevel("elevated")).toBe("elevated");
    expect(readContextUsageLevel("normal")).toBe("normal");
    expect(readContextUsageLevel(undefined)).toBe("normal");
    expect(readContextUsageLevel("bogus")).toBe("normal");
  });
});
