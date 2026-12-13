import { mkdirSync, symlinkSync, utimesSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import {
  DEFAULT_SCIP_INDEX_TIMEOUT_MS,
  buildScipIndex,
  removeStaleIndexTemps,
  resolveScipIndexerEntry,
  staleIndexTempAgeMs
} from "./scip-indexer.js";

describe("buildScipIndex", () => {
  it.skipIf(!resolveScipIndexerEntry())(
    "returns a failure result when .mokun is a link, instead of throwing",
    async () => {
      const root = makeTempDirSync("mokun-scip-link-");
      const elsewhere = makeTempDirSync("mokun-scip-elsewhere-");
      symlinkSync(elsewhere, path.join(root, ".mokun"));

      const result = await buildScipIndex({ workspaceRoot: root });

      expect(result.success).toBe(false);
      expect(result.error).toContain("Cannot write the SCIP index");
      expect(existsSync(path.join(elsewhere, "index.scip"))).toBe(false);
    }
  );
});

describe("buildScipIndex stop reason", () => {
  it.skipIf(!resolveScipIndexerEntry())("says cancelled when the caller aborted", async () => {
    const root = makeTempDirSync("mokun-scip-abort-");
    writeFileSync(path.join(root, "a.ts"), "export const a = 1;\n");

    const result = await buildScipIndex({ workspaceRoot: root, signal: AbortSignal.abort() });

    expect(result.success).toBe(false);
    expect(result.error).toBe("SCIP indexing was cancelled.");
  });

  it.skipIf(!resolveScipIndexerEntry())("names the timeout when the deadline cut it", async () => {
    const root = makeTempDirSync("mokun-scip-timeout-");
    writeFileSync(path.join(root, "a.ts"), "export const a = 1;\n");

    const result = await buildScipIndex({ workspaceRoot: root, timeoutMs: 1 });

    expect(result.success).toBe(false);
    expect(result.error).toContain("timeout");
  });
});

describe("removeStaleIndexTemps", () => {
  it("removes only old index temp siblings", async () => {
    const dir = makeTempDirSync("mokun-scip-temps-");
    const old = new Date(Date.now() - 3_600_000);
    const stale = path.join(dir, "index.abc123.scip.tmp");
    const fresh = path.join(dir, "index.def456.scip.tmp");
    const other = path.join(dir, "notes.scip.tmp");
    for (const file of [stale, fresh, other]) writeFileSync(file, "x");
    utimesSync(stale, old, old);
    utimesSync(other, old, old);
    mkdirSync(path.join(dir, "sub"));

    await removeStaleIndexTemps(dir, 60_000);

    expect(existsSync(stale)).toBe(false);
    expect(existsSync(fresh)).toBe(true);
    expect(existsSync(other)).toBe(true);
  });
});

describe("staleIndexTempAgeMs", () => {
  it("never sweeps a sibling younger than the default build timeout", () => {
    expect(staleIndexTempAgeMs(1_000)).toBe(DEFAULT_SCIP_INDEX_TIMEOUT_MS);
    expect(staleIndexTempAgeMs(undefined)).toBe(DEFAULT_SCIP_INDEX_TIMEOUT_MS);
    expect(staleIndexTempAgeMs(DEFAULT_SCIP_INDEX_TIMEOUT_MS * 2)).toBe(
      DEFAULT_SCIP_INDEX_TIMEOUT_MS * 2
    );
  });
});
