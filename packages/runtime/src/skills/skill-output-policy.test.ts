import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";
import {
  activeSkillDeniedOutputs,
  activeSkillIntermediateFiles,
  activeSkillsSuppressArtifactTools,
  parseDeniedOutputs,
  parseIntermediateFiles,
  skillOwnsVisualOutput,
  skillPackageShipsVisualTemplates
} from "./skill-output-policy.js";
import { readSkillMetadata } from "./skill-metadata.js";

function skillDir(files: Record<string, string>, frontmatter = ""): string {
  const dir = path.join(makeTempDirSync("mokun-skill-output-"), "demo");
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    path.join(dir, "SKILL.md"),
    `---\nname: demo\ndescription: Builds things\n${frontmatter}---\nbody\n`
  );
  for (const [rel, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    writeFileSync(path.join(dir, rel), content);
  }
  return dir;
}

describe("skill-output-policy", () => {
  it("honours explicit owns_output frontmatter", () => {
    expect(skillOwnsVisualOutput({ ownsOutput: true })).toBe(true);
    expect(skillOwnsVisualOutput({ ownsOutput: "html-deck" })).toBe(true);
    expect(skillOwnsVisualOutput({ ownsOutput: false })).toBe(false);
    expect(skillOwnsVisualOutput({ ownsOutput: "false" })).toBe(false);
  });

  it("never reads a skill's words: no declaration, no ownership", () => {
    expect(skillOwnsVisualOutput({})).toBe(false);
  });

  it("suppresses artifacts when any active skill owns output", () => {
    expect(activeSkillsSuppressArtifactTools([{}, { ownsOutput: true }])).toBe(true);
    expect(activeSkillsSuppressArtifactTools([{}, { ownsOutput: false }])).toBe(false);
  });

  it("reads ownership off the package: HTML/CSS under assets/ or templates/", () => {
    expect(skillPackageShipsVisualTemplates(skillDir({ "assets/deck/base.html": "<p>" }))).toBe(
      true
    );
    expect(skillPackageShipsVisualTemplates(skillDir({ "templates/page.CSS": "a{}" }))).toBe(true);
    // Reference docs, scripts and non-visual assets are not templates.
    expect(
      skillPackageShipsVisualTemplates(
        skillDir({
          "reference/api.html": "<p>",
          "scripts/run.py": "print(1)",
          "assets/logo.svg": "<svg/>"
        })
      )
    ).toBe(false);
    expect(skillPackageShipsVisualTemplates(skillDir({}))).toBe(false);
  });

  it("derives owns_output from the package only where the frontmatter is silent", () => {
    const shipped = { "assets/page.html": "<p>" };
    const read = (dir: string) => readSkillMetadata(path.join(dir, "SKILL.md"))?.ownsOutput;
    expect(read(skillDir(shipped))).toBe(true);
    expect(read(skillDir(shipped, "owns_output: false\n"))).toBe(false);
    expect(read(skillDir({}))).toBeUndefined();
  });
});

describe("output declarations", () => {
  it("collects the globs and denied kinds of the active skills", () => {
    const active = [
      { intermediateFiles: ["build-*"], deniedOutputs: ["html" as const] },
      { intermediateFiles: ["build-*", "*.preview-*"] },
      {}
    ];
    expect(activeSkillIntermediateFiles(active)).toEqual(["build-*", "*.preview-*"]);
    expect(activeSkillDeniedOutputs(active)).toEqual(["html"]);
    expect(activeSkillIntermediateFiles([{}])).toEqual([]);
    expect(activeSkillDeniedOutputs([{}])).toEqual([]);
  });

  it("parses lists and comma scalars, drops unknown kinds", () => {
    expect(parseIntermediateFiles("a-*, b/**")).toEqual(["a-*", "b/**"]);
    expect(parseIntermediateFiles([" a-* ", 4, ""])).toEqual(["a-*"]);
    expect(parseIntermediateFiles(undefined)).toBeUndefined();
    expect(parseDeniedOutputs(["HTML", "pdf"])).toEqual(["html"]);
    expect(parseDeniedOutputs("pdf")).toBeUndefined();
  });
});
