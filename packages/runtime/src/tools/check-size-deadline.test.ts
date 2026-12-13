import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { makeTempDir } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";
import { sizedCheckBounds } from "./check-size-deadline.js";

async function projectWithFiles(count: number): Promise<string> {
  const root = await makeTempDir("mokun-sized-deadline-");
  for (let pkg = 0; pkg < 5; pkg++) {
    const dir = path.join(root, "packages", `unit-${pkg}`, "src");
    await mkdir(dir, { recursive: true });
    for (let i = 0; i < count / 5; i++) {
      await writeFile(path.join(dir, `file-${i}.ts`), "export {};\n", "utf8");
    }
  }
  await mkdir(path.join(root, "node_modules", "dep"), { recursive: true });
  await writeFile(path.join(root, "node_modules", "dep", "index.js"), "module.exports = 1;\n");
  return root;
}

describe("sizedCheckBounds", () => {
  it("keeps the call site's prior for a small project", async () => {
    const root = await projectWithFiles(10);
    const bounds = await sizedCheckBounds(root, undefined, 12_000, 120_000);
    expect(bounds).toEqual({ priorMs: 12_000, ceilingMs: 120_000, sizeClass: "files-4" });
  });

  it("keys small and large projects to different learned classes", async () => {
    const small = await sizedCheckBounds(await projectWithFiles(10), undefined, 12_000, 120_000);
    const large = await sizedCheckBounds(await projectWithFiles(1_500), undefined, 12_000, 120_000);
    expect(large.sizeClass).toBe("files-11");
    expect(large.sizeClass).not.toBe(small.sizeClass);
  });

  it("raises the prior and the ceiling with the number of source files (node_modules ignored)", async () => {
    const root = await projectWithFiles(1_500);
    const bounds = await sizedCheckBounds(root, undefined, 12_000, 120_000);
    expect(bounds.priorMs).toBe(150_000);
    expect(bounds.ceilingMs).toBe(150_000);
  });

  it("is capped however large the project is", async () => {
    const root = await projectWithFiles(3_500);
    const bounds = await sizedCheckBounds(root, ["."], 12_000, 120_000);
    expect(bounds.priorMs).toBe(300_000);
    expect(bounds.ceilingMs).toBe(300_000);
  });

  it("sizes an explicit file list by its length, not by the tree", async () => {
    const root = await projectWithFiles(1_500);
    const bounds = await sizedCheckBounds(root, ["src/a.ts", "src/b.ts"], 12_000, 120_000);
    expect(bounds.priorMs).toBe(12_000);
  });
});
