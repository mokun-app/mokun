import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parseSource, stringLiterals } from "../../../../scripts/release/source-ast.mjs";
import {
  PROMPT_FAMILY_MARKERS,
  promptFamilySqlCase,
  summarizeLateWindowReuse
} from "./kv-cache-truth.js";
import type { KvCacheRequestTruth } from "./kv-cache-truth.js";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");

describe("prompt family markers", () => {
  // Rewording a utility prompt folds its family into `main`, so the finding
  // disappears from the report instead of turning red; this is the guard.
  // The marker must sit in a string literal of the prompt's module (a comment
  // naming it does not count).
  it.each(PROMPT_FAMILY_MARKERS)(
    "$family is still identifiable by its live prompt text",
    ({ marker, sourceFile }) => {
      const file = path.join(REPO_ROOT, sourceFile);
      const literals = stringLiterals(parseSource(readFileSync(file, "utf8"), file));
      expect(literals.some(({ text }) => text.includes(marker))).toBe(true);
    }
  );

  it("classifies every declared family in the SQL case", () => {
    const sql = promptFamilySqlCase();
    for (const { family, marker } of PROMPT_FAMILY_MARKERS) {
      expect(sql).toContain(marker);
      expect(sql).toContain(`then '${family}'`);
    }
    expect(sql).toContain("else 'main' end");
  });

  it("covers every utility family the warm-side-call gate asserts on", () => {
    const classified = new Set(PROMPT_FAMILY_MARKERS.map((row) => row.family));
    // `no_cold_utility` / `--forbid-cold-utility` can only fail for families the
    // classifier can actually name.
    for (const family of ["web-digest", "research-planner", "bridge-append", "loop-recovery"]) {
      expect(classified).toContain(family);
    }
  });
});

function request(
  overrides: Partial<KvCacheRequestTruth> & { cacheN: number; promptN: number }
): KvCacheRequestTruth {
  return {
    ts: 1,
    status: 200,
    durationMs: 1,
    bodyLen: 1,
    toolChoice: "-",
    nTools: 0,
    kwargs: "{}",
    toolBlockHash: "abc",
    family: "main",
    reusePercent: (100 * overrides.cacheN) / (overrides.cacheN + overrides.promptN),
    ...overrides
  };
}

describe("summarizeLateWindowReuse", () => {
  it("weights the last successful requests and ignores failures", () => {
    const requests = [
      request({ cacheN: 0, promptN: 10_000 }),
      request({ status: 400, cacheN: 0, promptN: 80_000, reusePercent: null }),
      request({ cacheN: 90_000, promptN: 1_000 }),
      request({ cacheN: 91_000, promptN: 500 })
    ];
    const late = summarizeLateWindowReuse(requests, 2);
    expect(late.requestCount).toBe(2);
    expect(late.reusePercent).toBeCloseTo(
      (100 * (90_000 + 91_000)) / (90_000 + 1_000 + 91_000 + 500),
      5
    );
  });

  it("stays low when cache_n is stuck at the system/tool prefix", () => {
    const requests = Array.from({ length: 10 }, () => request({ cacheN: 13_660, promptN: 40_000 }));
    expect(summarizeLateWindowReuse(requests).reusePercent).toBeCloseTo(
      (100 * 13_660) / (13_660 + 40_000),
      5
    );
  });
});
