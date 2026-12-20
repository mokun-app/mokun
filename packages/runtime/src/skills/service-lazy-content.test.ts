import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";

const reads = vi.hoisted(() => [] as string[]);
vi.mock("node:fs", async (importOriginal) => {
  const fs = await importOriginal<typeof import("node:fs")>();
  const readFileSync = ((file: Parameters<typeof fs.readFileSync>[0], ...rest: unknown[]) => {
    reads.push(String(file));
    return (fs.readFileSync as (...args: unknown[]) => unknown)(file, ...rest);
  }) as typeof fs.readFileSync;
  return { ...fs, default: { ...fs, readFileSync }, readFileSync };
});

const { clearSkillCache } = await import("./lazy-loader.js");
const { SkillService } = await import("./service.js");

function skillWithAsset(root: string, id: string): string {
  const dir = path.join(root, ".mokun", "skills", id);
  mkdirSync(path.join(dir, "reference"), { recursive: true });
  writeFileSync(
    path.join(dir, "SKILL.md"),
    `---\nname: ${id}\ndescription: d\n---\nbody of ${id}\n`
  );
  const asset = path.join(dir, "reference", "guide.md");
  writeFileSync(asset, `# guide of ${id}\n`);
  return asset;
}

describe("skill content loads per skill, not per listing", () => {
  let project: string;
  let alphaAsset: string;
  let betaAsset: string;

  beforeEach(() => {
    project = makeTempDirSync("mokun-skill-lazy-");
    alphaAsset = skillWithAsset(project, "alpha");
    betaAsset = skillWithAsset(project, "beta");
    clearSkillCache();
    reads.length = 0;
  });

  afterEach(() => clearSkillCache());

  function service() {
    return new SkillService(
      {
        enabled: true,
        tokenBudget: 10_000,
        maxSkillsPerTurn: 5,
        discoveryDirs: [".mokun/skills"]
      },
      project
    ).discover();
  }

  it("listing the catalog reads no asset", () => {
    const ids = service()
      .listMeta()
      .filter((m) => m.source !== "builtin")
      .map((m) => m.id)
      .sort();
    expect(ids).toEqual(["alpha", "beta"]);
    expect(reads).not.toContain(alphaAsset);
    expect(reads).not.toContain(betaAsset);
  });

  it("a slash command loads only the skill it names", () => {
    const result = service().resolveSlash("/alpha do it");
    expect(result.matched).toBe(true);
    expect(result.skill?.content).toContain("body of alpha");
    expect(result.skill?.assetFiles.map((a) => a.relativePath)).toContain(
      path.join("reference", "guide.md")
    );
    expect(reads).toContain(alphaAsset);
    expect(reads).not.toContain(betaAsset);
  });

  it("an unknown slash command still lists every visible skill", () => {
    const result = service().resolveSlash("/gamma");
    expect(result.matched).toBe(false);
    expect(result.message).toContain("/alpha");
    expect(result.message).toContain("/beta");
    expect(reads).not.toContain(betaAsset);
  });
});
