import { describe, expect, it } from "vitest";

import { mainVersions } from "./choose-version.js";
import type { GgufVersion } from "./gguf-files.js";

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
