import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { handleSkillLoaderTool } from "../tools/definitions/handlers/skill-loader-tool-handlers.js";
import { readActiveSkillFile, resolveActiveSkillForPath } from "./skill-path-resolve.js";
import { skillPathFailureMessage } from "./skill-path-suggest.js";

function packageWith(files: string[]): { id: string; sourceDir: string } {
  const sourceDir = makeTempDirSync("mokun-skill-suggest-");
  for (const file of files) {
    const abs = path.join(sourceDir, file);
    mkdirSync(path.dirname(abs), { recursive: true });
    writeFileSync(abs, `# ${file}`);
  }
  return { id: "demo-clips", sourceDir };
}

const FILES = [
  "SKILL.md",
  "templates/aurora-title/GUIDE.md",
  "templates/aurora-title/example.html",
  "templates/ledger-chart/GUIDE.md",
  "library/languages/hand-drawn.md",
  "library/languages/kinetic-type.md",
  "library/techniques.md"
];

async function read(
  skill: { id: string; sourceDir: string },
  args: Record<string, unknown>
): Promise<{ success?: boolean; error?: string }> {
  const raw = await handleSkillLoaderTool(
    "read_skill_file",
    args,
    { getActiveSkillPaths: () => [skill] },
    undefined
  );
  try {
    return JSON.parse(raw ?? "{}") as { success?: boolean; error?: string };
  } catch {
    return { success: true };
  }
}

describe("read_skill_file misses", () => {
  const skill = packageWith(FILES);

  it.each([{}, { skill_id: "demo-clips" }])(
    "offers templates/<asked> for a bare template id (%o)",
    async (extra) => {
      const result = await read(skill, { path: "aurora-title/GUIDE.md", ...extra });
      expect(result.success).toBe(false);
      expect(result.error).toContain("aurora-title/GUIDE.md");
      expect(result.error).toContain("Did you mean: templates/aurora-title/GUIDE.md");
      expect(result.error).not.toContain(skill.sourceDir);
    }
  );

  it("lists the entries of the deepest existing directory", async () => {
    const result = await read(skill, { path: "library/languages/whiteboard.md" });
    expect(result.error).toContain("library/languages/whiteboard.md");
    expect(result.error).toContain("library/languages/hand-drawn.md");
    expect(result.error).toContain("library/languages/kinetic-type.md");
    expect(result.error).not.toContain("templates/");
  });

  it("offers the same file name elsewhere in the package", async () => {
    const result = await read(skill, { path: "library/GUIDE.md" });
    expect(result.error).toContain("templates/aurora-title/GUIDE.md");
    expect(result.error).toContain("templates/ledger-chart/GUIDE.md");
  });

  it("never reads a different file than the one asked", async () => {
    const result = await read(skill, { path: "aurora-title/GUIDE.md" });
    expect(result.success).toBe(false);
    expect(result.error).not.toContain("# templates");
  });

  it("names a folder's entries instead of the host error", async () => {
    const result = await read(skill, { skill_id: "demo-clips", path: "templates/aurora-title" });
    expect(result.error).toContain("is a folder");
    expect(result.error).toContain("templates/aurora-title/example.html");
    expect(result.error).not.toContain(skill.sourceDir);
  });

  it("shows no host path for a missing path whose parent is a file", async () => {
    const result = await read(skill, { skill_id: "demo-clips", path: "SKILL.md/x.md" });
    expect(result.success).toBe(false);
    expect(result.error).not.toContain(skill.sourceDir);
  });

  it("caps the suggestions and says how many more a big folder holds", async () => {
    const big = packageWith(
      Array.from(
        { length: 40 },
        (_, i) => `library/languages/lang-${String(i).padStart(2, "0")}.md`
      )
    );
    const result = await read(big, { path: "library/languages/none.md" });
    expect(result.error).toContain("lang-00.md");
    expect(result.error).not.toContain("lang-39.md");
    expect(result.error).toContain("more");
  });

  it("labels the owning skill when several active skills could hold the path", () => {
    const other = packageWith(["templates/aurora-title/GUIDE.md"]);
    const second = { ...other, id: "second-skill" };
    expect(() => resolveActiveSkillForPath("aurora-title/GUIDE.md", [skill, second])).toThrow(
      /skill_id demo-clips|skill_id second-skill/
    );
  });
});

describe("skillPathFailureMessage", () => {
  const skill = packageWith(FILES);

  it("maps ENOENT from a real read to a miss with suggestions", () => {
    let caught: unknown;
    try {
      readActiveSkillFile("demo-clips", "aurora-title/GUIDE.md", [skill]);
    } catch (error) {
      caught = error;
    }
    const text = skillPathFailureMessage(caught, "aurora-title/GUIDE.md", [skill]);
    expect(text).toContain("Skill demo-clips has no file aurora-title/GUIDE.md");
    expect(text).toContain("templates/aurora-title/GUIDE.md");
    expect(text).not.toContain(skill.sourceDir);
  });

  it("points a path outside the package at workspace_read", async () => {
    const rel = "../../Library/Projects/demo/design-system/components.json";
    const result = await read(skill, { skill_id: "demo-clips", path: rel });
    expect(result.error).toContain("workspace_read");
    expect(result.error).toContain(rel);
    expect(result.error).not.toContain(skill.sourceDir);
  });

  it("strips the package directory from any other failure", () => {
    const text = skillPathFailureMessage(
      new Error(`EACCES: permission denied, open '${skill.sourceDir}/library/x.md'`),
      "library/x.md",
      [skill]
    );
    expect(text).not.toContain(skill.sourceDir);
    expect(text).toContain("library/x.md");
  });

  it("keeps a symlink escape refusal free of host paths", async () => {
    const outside = makeTempDirSync("mokun-skill-suggest-out-");
    writeFileSync(path.join(outside, "secret.txt"), "x");
    symlinkSync(outside, path.join(skill.sourceDir, "linked"));
    const result = await read(skill, { skill_id: "demo-clips", path: "linked/secret.txt" });
    expect(result.error).toContain("escapes");
    expect(result.error).not.toContain(outside);
  });
});
