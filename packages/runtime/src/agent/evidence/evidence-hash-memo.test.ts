import { createHash } from "node:crypto";
import { utimes, writeFile } from "node:fs/promises";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";

const reads = vi.hoisted(() => ({ count: 0 }));

vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return {
    ...actual,
    readFile: ((...args: Parameters<typeof actual.readFile>) => {
      reads.count += 1;
      return actual.readFile(...args);
    }) as typeof actual.readFile
  };
});

const { hashEvidenceSubjects } = await import("./evidence-ledger.js");

const sha = (text: string) => createHash("sha256").update(text).digest("hex");

describe("hashEvidenceSubjects memo", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    reads.count = 0;
  });

  it("reads a long-settled file once and rehashes it after any write", async () => {
    const root = await makeTempDir("mokun-hash-memo-");
    const file = path.join(root, "settled.ts");
    await writeFile(file, "const a = 1;\n");
    const settled = new Date(Date.now() - 60_000);
    await utimes(file, settled, settled);
    // Move the clock past the stability window so the write above counts as settled.
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 60_000);

    const first = await hashEvidenceSubjects(root, ["settled.ts"]);
    const second = await hashEvidenceSubjects(root, ["settled.ts"]);
    expect(first).toEqual({ "settled.ts": sha("const a = 1;\n") });
    expect(second).toEqual(first);
    expect(reads.count).toBe(1);

    // Same size, mtime restored: ctime still moves, so the memo must not hold.
    await writeFile(file, "const a = 2;\n");
    await utimes(file, settled, settled);
    expect(await hashEvidenceSubjects(root, ["settled.ts"])).toEqual({
      "settled.ts": sha("const a = 2;\n")
    });
    expect(reads.count).toBe(2);
  });

  it("never remembers a file written inside the stability window", async () => {
    const root = await makeTempDir("mokun-hash-memo-");
    const file = path.join(root, "fresh.ts");
    await writeFile(file, "x1");
    await hashEvidenceSubjects(root, ["fresh.ts"]);
    await writeFile(file, "x2");
    expect(await hashEvidenceSubjects(root, ["fresh.ts"])).toEqual({ "fresh.ts": sha("x2") });
    expect(reads.count).toBe(2);
  });

  it("shares one read between concurrent callers and marks missing / outside paths", async () => {
    const root = await makeTempDir("mokun-hash-memo-");
    await writeFile(path.join(root, "a.ts"), "a");
    const [one, two] = await Promise.all([
      hashEvidenceSubjects(root, ["a.ts", "gone.ts", "../escape.ts"]),
      hashEvidenceSubjects(root, ["a.ts"])
    ]);
    expect(one).toEqual({
      "../escape.ts": "outside-workspace",
      "a.ts": sha("a"),
      "gone.ts": "missing"
    });
    expect(two).toEqual({ "a.ts": sha("a") });
    expect(reads.count).toBe(1);
  });

  it("hashes more subjects than one concurrency batch, in sorted key order", async () => {
    const root = await makeTempDir("mokun-hash-memo-");
    const names = Array.from({ length: 21 }, (_, i) => `f${String(i).padStart(2, "0")}.ts`);
    await Promise.all(names.map((name) => writeFile(path.join(root, name), name)));
    const hashes = await hashEvidenceSubjects(root, [...names].reverse());
    expect(Object.keys(hashes)).toEqual(names);
    expect(hashes["f13.ts"]).toBe(sha("f13.ts"));
  });
});
