import { describe, expect, it } from "vitest";

import { judge, lineOfSibling, mainVersions } from "./choose-version.js";
import type { GgufVersion } from "./gguf-files.js";
import type { MemoryLine } from "./memory-plan.js";

const version = (label: string, size: number, bits?: number): GgufVersion => ({
  label,
  size,
  files: [],
  ...(bits ? { bits } : {})
});

describe("mainVersions", () => {
  const small = version("Q4_K_S", 30, 4);
  const medium = version("Q4_K_M", 32, 4);
  const six = version("Q6_K", 45, 6);
  const three = version("Q3_K_M", 25, 3);
  const all = [three, small, medium, six];

  it("keeps the largest of each step, or the one Mokun would take", () => {
    expect([...mainVersions(all)]).toEqual([medium, six]);
    expect([...mainVersions(all, small)]).toEqual([small, six]);
    expect([...mainVersions([medium, small], medium)]).toEqual([medium]);
  });

  it("keeps all when none is on a step", () => {
    const odd = [three, version("BF16", 90, 16)];
    expect([...mainVersions(odd)]).toEqual(odd);
  });
});

describe("judge beside a graphics card", () => {
  const need = { modelMiB: 20_000, contextMiB: 1_000, computeMiB: 1_000 };
  const mixture: MemoryLine = {
    shortTokens: 16_384,
    short: need,
    longTokens: 131_072,
    long: need,
    tableMiB: 0,
    readMiB: 4_000,
    experts: { allMiB: 18_000, readMiB: 2_000 }
  };
  const { experts: _experts, ...dense } = mixture;
  const card = { budgetMiB: 13_000, expertRoomMiB: 40_000 };
  const speed = (gibibytes: number) => ({ ...card, memorySpeed: gibibytes * 1024 ** 3 });
  const options = { trainedTokens: 131_072 };

  it("lets only a mixture take plain memory", () => {
    expect(judge(mixture, card, options).plan).toMatchObject({ fits: true, budgetMiB: 31_000 });
    expect(judge(dense, card, options).plan).toMatchObject({ fits: false, budgetMiB: 13_000 });
  });

  it("asks for no more plain memory than there is", () => {
    const small = { budgetMiB: 13_000, expertRoomMiB: 5_000 };
    expect(judge(mixture, small, options).plan.fits).toBe(false);
  });

  it("reckons its speed from the experts the card has no room for", () => {
    // 9,000 of 18,000 MiB lie outside, so a token reads 1,000 MiB there.
    expect(judge(mixture, speed(21), options).quick).toBe(true);
    expect(judge(mixture, speed(18), options).quick).toBe(false);
    expect(judge(mixture, { ...speed(1), budgetMiB: 24_000 }, options).quick).toBe(true);
  });

  it("scales the experts with the version", () => {
    expect(lineOfSibling(mixture, 10, 15).experts).toEqual({ allMiB: 27_000, readMiB: 3_000 });
  });
});
