import path from "node:path";

import { describe, expect, it } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";

import { CheckpointPathSpace } from "./checkpoint-paths.js";
import { resolveRevertSubjects } from "./checkpoint-model-revert.js";

const FILES = [
  { relPath: "src/a.ts", existed: true },
  { relPath: "src/b.ts", existed: false }
];

async function resolve(request: { paths?: string[]; lastTransaction?: boolean }, last: string[]) {
  const root = await makeTempDir("mokun-revert-subjects-");
  return resolveRevertSubjects({
    files: FILES,
    roots: [],
    request,
    lastTransactionPaths: last,
    lastWriteRelPath: last[0],
    paths: new CheckpointPathSpace(root)
  });
}

describe("resolveRevertSubjects", () => {
  it("names every file of the run when the request is empty", async () => {
    const resolved = await resolve({}, []);
    expect(resolved).toEqual({
      subjects: ["src/a.ts", "src/b.ts"].map((p) => p.split("/").join(path.sep)),
      preConflicts: []
    });
  });

  it("uses the last write transaction when asked", async () => {
    const resolved = await resolve({ lastTransaction: true }, ["src/b.ts"]);
    expect(resolved).toMatchObject({ subjects: [expect.stringContaining("b.ts")] });
  });

  it("reports a path outside the workspace as a pre-conflict", async () => {
    const resolved = await resolve({ paths: ["../outside.ts"] }, []);
    expect(resolved).toMatchObject({
      subjects: [],
      preConflicts: [expect.stringContaining("outside")]
    });
  });

  it("fails when nothing is left to revert", async () => {
    const resolved = await resolve({ lastTransaction: true }, []);
    expect(resolved).toEqual({ error: "No agent-owned paths are available to revert." });
  });
});
