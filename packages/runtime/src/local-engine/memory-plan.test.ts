import { describe, expect, it } from "vitest";

import {
  allMemoryMiB,
  cacheRoomMiB,
  isSharedMemoryDevice,
  machineMemoryOf,
  plainNeedMiB
} from "./memory-measure.js";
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

describe("plainNeedMiB", () => {
  it("treats integrated Vulkan GPUs as shared memory instead of double-counting RAM", () => {
    const gib = 1024 ** 3;
    const igpu = {
      id: "Vulkan0",
      name: "AMD Radeon(TM) Graphics (UMA)",
      totalMiB: 16_000,
      freeMiB: 15_000
    };
    const discrete = {
      id: "Vulkan0",
      name: "AMD Radeon RX 7800 XT (RADV NAVI32)",
      totalMiB: 16_368,
      freeMiB: 15_900
    };
    expect(isSharedMemoryDevice(igpu)).toBe(true);
    expect(isSharedMemoryDevice(discrete)).toBe(false);
    const sharedMem = machineMemoryOf([igpu], 32 * gib);
    expect(sharedMem.expertRoomMiB).toBeUndefined();
    expect(allMemoryMiB(sharedMem)).toBe(32 * 1024);
    expect(plainNeedMiB(sharedMem, 12_000)).toBe(12_000);
  });

  it("counts all of a model on shared memory, else what the card cannot take", () => {
    const gib = 1024 ** 3;
    const card = { name: "Card", totalMiB: 16_000, freeMiB: 16_000 };
    const shared = machineMemoryOf([{ ...card, id: "MTL0" }], 24 * gib);
    const own = machineMemoryOf([{ ...card, id: "Vulkan0" }], 24 * gib);
    expect(plainNeedMiB(shared, 12_000)).toBe(12_000);
    expect(plainNeedMiB(own, 12_000)).toBe(0);
    expect(plainNeedMiB(own, 20_000)).toBe(4_000);
  });
});

describe("cacheRoomMiB", () => {
  const GIB = 1024 ** 3;
  const device = (id: string, totalMiB: number) => ({
    id,
    name: "Example GPU",
    totalMiB,
    freeMiB: totalMiB
  });

  it("gives other chats what the model leaves, up to the engine's own limit", () => {
    const shared = machineMemoryOf([device("MTL0", 48_000)], 64 * GIB);
    expect(cacheRoomMiB(shared, 20_000)).toBe(8_192);
    expect(cacheRoomMiB(shared, 45_000)).toBe(3_000);
    expect(cacheRoomMiB(shared, 50_000)).toBe(0);
  });

  it("looks at the plain memory beside a graphics card", () => {
    const card = machineMemoryOf([device("Vulkan0", 16_000)], 16 * GIB);
    expect(cacheRoomMiB(card, 16_000)).toBe(8_192);
    expect(cacheRoomMiB(card, 26_000)).toBe(16_384 * 0.75 - 10_000);
  });
});
