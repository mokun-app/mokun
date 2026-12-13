import { execFileSync } from "node:child_process";
import path from "node:path";

import { describe, expect, it, vi } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";

const writes = vi.hoisted(() => [] as Array<{ file: string; durable: boolean | undefined }>);

vi.mock("../utils/atomic-write.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../utils/atomic-write.js")>();
  return {
    ...actual,
    writeFileAtomic: (
      file: string,
      content: string | Uint8Array,
      options: { durable?: boolean } = {}
    ) => {
      writes.push({ file, durable: options.durable });
      actual.writeFileAtomic(file, content, options);
    }
  };
});

import { addHashedBytes, ensureGhostRepo } from "./shell-ghost-repo.js";

describe("ghost repo plumbing writes", () => {
  it("skips the fsync for the layout counter and the rebuildable plumbing files", async () => {
    const root = makeTempDirSync("mokun-ghost-durable-");
    execFileSync("git", ["init", "-q"], { cwd: root });
    const repo = await ensureGhostRepo(root);
    addHashedBytes(repo, 10);

    const names = writes.map((write) => path.basename(write.file));
    expect(names).toEqual(
      expect.arrayContaining(["exclude", "attributes", "alternates", "layout.json"])
    );
    expect(writes.every((write) => write.durable === false)).toBe(true);
  });
});
