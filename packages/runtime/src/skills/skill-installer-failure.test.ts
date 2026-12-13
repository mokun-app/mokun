import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";

const copy = vi.hoisted(() => ({ failAfterCopy: false }));

vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>();
  return {
    ...actual,
    cpSync: (...args: Parameters<typeof actual.cpSync>) => {
      actual.cpSync(...args);
      if (copy.failAfterCopy) throw new Error("disk full while copying");
    }
  };
});

import { installSkillPackage } from "./skill-installer.js";

function writeSkill(dir: string, description: string): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    path.join(dir, "SKILL.md"),
    ["---", "name: demo", `description: ${description}`, "---", "Do the thing."].join("\n")
  );
}

describe("installSkillPackage — a copy that fails", () => {
  it("keeps the installed skill and leaves no staging directory", async () => {
    const sourceRoot = makeTempDirSync("mokun-skill-src-");
    const targetRoot = makeTempDirSync("mokun-skill-dst-");
    const skillDir = path.join(sourceRoot, "demo");
    writeSkill(skillDir, "First version.");
    expect((await installSkillPackage({ sourcePath: skillDir, targetRoot })).success).toBe(true);

    writeSkill(skillDir, "Second version.");
    copy.failAfterCopy = true;
    try {
      const result = await installSkillPackage({ sourcePath: skillDir, targetRoot });
      expect(result.success).toBe(false);
      expect(result.error).toContain("disk full");
    } finally {
      copy.failAfterCopy = false;
    }

    expect(readFileSync(path.join(targetRoot, "demo", "SKILL.md"), "utf-8")).toContain(
      "First version."
    );
    expect(readdirSync(targetRoot)).toEqual(["demo"]);
  });
});
