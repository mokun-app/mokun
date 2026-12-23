import { describe, expect, it } from "vitest";

import {
  AUTOMATIC_CONTEXT_TOKENS,
  MIN_CONTEXT_TOKENS,
  needAt,
  parseDevices,
  parseMemoryNeed,
  planMemory,
  totalOf,
  type MemoryLine
} from "./memory-plan.js";

const LINE: MemoryLine = {
  shortTokens: 16_384,
  short: { modelMiB: 4_000, contextMiB: 700, computeMiB: 300 },
  longTokens: 131_072,
  long: { modelMiB: 4_000, contextMiB: 5_600, computeMiB: 400 },
  tableMiB: 0,
  readMiB: 4_000
};

describe("what the engine's programs print", () => {
  it("reads devices with memory of their own", () => {
    const output = [
      "Available devices:",
      "  Vulkan0: AMD Radeon RX 7800 XT (RADV NAVI32) (16368 MiB, 15900 MiB free)",
      "  BLAS: Accelerate (0 MiB, 0 MiB free)"
    ].join("\n");
    expect(parseDevices(output)).toEqual([
      {
        id: "Vulkan0",
        name: "AMD Radeon RX 7800 XT (RADV NAVI32)",
        totalMiB: 16_368,
        freeMiB: 15_900
      }
    ]);
  });

  it("adds up what a model needs on every device", () => {
    expect(parseMemoryNeed("CUDA0 1296 1560 261\nHost 340 3156 428\n")).toEqual({
      modelMiB: 1_636,
      contextMiB: 4_716,
      computeMiB: 689
    });
    expect(parseMemoryNeed("failed to load\n")).toBeNull();
  });
});

describe("planMemory", () => {
  const trainedTokens = 262_144;

  it("opens the automatic length where it fits", () => {
    const plan = planMemory(LINE, { budgetMiB: 20_000, trainedTokens });
    expect(plan).toMatchObject({ contextTokens: AUTOMATIC_CONTEXT_TOKENS, fits: true });
  });

  it("shortens the conversation until it fits, and no further", () => {
    const plan = planMemory(LINE, { budgetMiB: 7_000, trainedTokens });
    expect(plan.fits).toBe(true);
    expect(plan.contextTokens).toBeLessThan(AUTOMATIC_CONTEXT_TOKENS);
    expect(totalOf(needAt(LINE, plan.contextTokens + 4_096))).toBeGreaterThan(7_000);
  });

  it("says so when not even a short conversation fits", () => {
    const plan = planMemory(LINE, { budgetMiB: 3_000, trainedTokens });
    expect(plan).toMatchObject({ contextTokens: MIN_CONTEXT_TOKENS, fits: false });
  });

  it("tells the longest conversation that fits, whatever was chosen", () => {
    const plan = planMemory(LINE, { budgetMiB: 20_000, trainedTokens, chosenTokens: 16_384 });
    expect(plan.contextTokens).toBe(16_384);
    expect(totalOf(needAt(LINE, plan.longestTokens))).toBeLessThanOrEqual(20_000);
    expect(plan.longestTokens).toBeGreaterThan(AUTOMATIC_CONTEXT_TOKENS);
  });

  it("follows the user past the budget, not past what the model was trained for", () => {
    const options = { budgetMiB: 7_000, trainedTokens, chosenTokens: 400_000 };
    expect(planMemory(LINE, options)).toMatchObject({ contextTokens: 262_144, fits: false });
  });

  it("never opens more than a small model was trained for", () => {
    const plan = planMemory(LINE, { budgetMiB: 20_000, trainedTokens: 8_192 });
    expect(plan.contextTokens).toBe(8_192);
  });
});
