import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";
import { pruneDistTests } from "./prune-dist-tests.mjs";

function touch(root, rel) {
  const abs = path.join(root, rel);
  mkdirSync(path.dirname(abs), { recursive: true });
  writeFileSync(abs, "x");
}

describe("pruneDistTests", () => {
  it("drops test outputs and snapshots, keeps modules, maps, fixtures and workers", () => {
    const root = makeTempDirSync("prune-dist-");
    const files = [
      "agent/loop.test.js",
      "agent/loop.test.js.map",
      "agent/loop.test.d.ts",
      "agent/loop.test.d.ts.map",
      ".tsbuildinfo"
    ];
    const kept = [
      "agent/loop.js",
      "agent/loop.js.map",
      "agent/loop.d.ts",
      "agent/fixtures/helper.js",
      "workers/embed-worker.js"
    ];
    const snapshot = "agent/__snapshots__/loop.snap";
    for (const rel of [...files, ...kept, snapshot]) touch(root, rel);

    expect(pruneDistTests(root)).toBe(files.length);
    for (const rel of [...files, snapshot]) expect(existsSync(path.join(root, rel))).toBe(false);
    for (const rel of kept) expect(existsSync(path.join(root, rel))).toBe(true);
  });

  it("ignores a missing directory", () => {
    expect(pruneDistTests(path.join(makeTempDirSync("prune-dist-"), "absent"))).toBe(0);
  });
});
