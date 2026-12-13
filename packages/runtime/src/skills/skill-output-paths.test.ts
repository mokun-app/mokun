import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  ensureSkillOutputDirs,
  isPathUnderSkillPackage,
  isSkillIntermediateFile,
  isSkillOutputPath,
  listSkillOutputFiles,
  skillOutputHasFiles,
  skillOutputRelPath
} from "./skill-output-paths.js";
import { makeTempDirSync } from "@mokun/core/test-support";

describe("skill-output-paths", () => {
  const roots: string[] = [];

  afterEach(() => {
    for (const root of roots.splice(0)) {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  function tempWorkspace(): string {
    const dir = makeTempDirSync("mokun-skill-out-");
    roots.push(dir);
    return dir;
  }

  it("detects skill_output paths", () => {
    expect(isSkillOutputPath("skill_output/deck.html")).toBe(true);
    expect(isSkillOutputPath("skill_output/tmp/starter.html")).toBe(true);
    expect(isSkillOutputPath("artifacts/foo.html")).toBe(false);
  });

  it("creates skill_output and tmp", () => {
    const ws = tempWorkspace();
    const { root, tmp } = ensureSkillOutputDirs(ws);
    expect(fs.existsSync(root)).toBe(true);
    expect(fs.existsSync(tmp)).toBe(true);
    expect(skillOutputRelPath("_src_deck.html")).toBe("skill_output/_src_deck.html");
  });

  it("lists files under skill_output", () => {
    const ws = tempWorkspace();
    ensureSkillOutputDirs(ws);
    fs.writeFileSync(path.join(ws, "skill_output", "_src_deck.html"), "<html></html>");
    expect(skillOutputHasFiles(ws)).toBe(true);
    expect(listSkillOutputFiles(ws)).toHaveLength(1);
  });

  it("creates skill_output under the given root — a chat session root holds its own", () => {
    const ws = tempWorkspace();
    const sessionRoot = path.join(ws, "chats", "chat-abc");
    const { root, tmp } = ensureSkillOutputDirs(sessionRoot);
    expect(root).toBe(path.join(sessionRoot, "skill_output"));
    expect(fs.existsSync(tmp)).toBe(true);
    fs.writeFileSync(path.join(root, "_src_deck.html"), "<html></html>");
    expect(skillOutputHasFiles(sessionRoot)).toBe(true);
    expect(skillOutputHasFiles(ws)).toBe(false);
  });

  it("detects writes targeting the skill package", () => {
    const ws = tempWorkspace();
    const skillRoot = "/home/user/.config/mokun/skills/deck";
    expect(isPathUnderSkillPackage(`${skillRoot}/_src_x.html`, [skillRoot], ws)).toBe(true);
    expect(isPathUnderSkillPackage("skill_output/_src_x.html", [skillRoot], ws)).toBe(false);
  });

  it("hides only what the skill declared, plus tmp and dot files", () => {
    const globs = ["build-*", "**/*.preview-*", "drafts/**"];
    expect(isSkillIntermediateFile("skill_output/build-deck.html", globs)).toBe(true);
    expect(isSkillIntermediateFile("skill_output/deck.preview-1.png", globs)).toBe(true);
    expect(isSkillIntermediateFile("drafts/a/b.html", globs)).toBe(true);
    expect(isSkillIntermediateFile("skill_output/deck.html", globs)).toBe(false);
    expect(isSkillIntermediateFile("skill_output/tmp/x.pdf")).toBe(true);
    expect(isSkillIntermediateFile("skill_output/.cache.png")).toBe(true);
  });

  it("treats a skill without a declaration neutrally", () => {
    expect(isSkillIntermediateFile("skill_output/_src_deck.html")).toBe(false);
    expect(isSkillIntermediateFile("skill_output/deck.qa-1.png")).toBe(false);
  });
});
