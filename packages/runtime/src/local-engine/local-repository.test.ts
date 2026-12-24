import { describe, expect, it } from "vitest";

import { readGgufRepository } from "./gguf-files.js";
import { measuredView, repositoryView, sampleOf } from "./local-repository.js";
import type { MemoryLine } from "./memory-plan.js";

const REPO = "acme/Finch-24B-GGUF";
const GIB = 1024 ** 3;
const LINE: MemoryLine = {
  shortTokens: 4_096,
  short: { modelMiB: 14_336, contextMiB: 100, computeMiB: 200 },
  longTokens: 131_072,
  long: { modelMiB: 14_336, contextMiB: 3_200, computeMiB: 200 },
  tableMiB: 0,
  readMiB: 14_336
};

function versionsAt(memorySpeed: number | undefined) {
  const files = [{ path: "Finch-24B-Q4_K_M.gguf", size: 14 * GIB, sha256: "ab".repeat(32) }];
  const packed = readGgufRepository(REPO, files);
  const view = repositoryView({
    repository: { repo: REPO, commit: "c0ffee", gated: false, files },
    packed,
    installed: new Set()
  });
  return measuredView(view, packed, {
    sample: sampleOf(packed.versions)!,
    measured: { line: LINE, header: { contextTokens: 131_072 } } as never,
    machine: { budgetMiB: 24_000, memorySpeed }
  }).versions;
}

describe("measuredView", () => {
  it("says of a version that fits when it writes too slowly here", () => {
    expect(versionsAt(40 * GIB)).toMatchObject([{ fit: "fits", slow: true }]);
  });

  it("says nothing where it is quick or nobody could measure", () => {
    for (const speed of [400 * GIB, undefined]) {
      expect(versionsAt(speed)[0]).not.toHaveProperty("slow");
    }
  });
});
