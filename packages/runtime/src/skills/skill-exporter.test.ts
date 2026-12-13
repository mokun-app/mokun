import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { installSkillPackage, deleteSkillPackage } from "./skill-installer.js";
import { exportSkillPackage } from "./skill-exporter.js";
import { buildSkillFileTree, readSkillFileContent } from "./skill-files.js";
import { makeTempDirSync } from "@mokun/core/test-support";

function writeSkill(dir: string, name: string, description: string, body = "Do the thing."): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    path.join(dir, "SKILL.md"),
    ["---", `name: ${name}`, `description: ${description}`, "---", body].join("\n")
  );
}

describe("exportSkillPackage", () => {
  it("zips a skill with the folder at the archive root and round-trips through install", async () => {
    const sourceRoot = makeTempDirSync("mokun-export-src-");
    const outRoot = makeTempDirSync("mokun-export-out-");
    const reinstallRoot = makeTempDirSync("mokun-export-reinstall-");
    const skillDir = path.join(sourceRoot, "brand-guide");
    writeSkill(skillDir, "brand-guide", "Brand guidelines for UI work.");
    mkdirSync(path.join(skillDir, "references"), { recursive: true });
    writeFileSync(path.join(skillDir, "references", "palette.md"), "# Palette\nBlue.");

    const destinationPath = path.join(outRoot, "exported.skill");
    const result = exportSkillPackage({
      sourceDir: skillDir,
      skillName: "Brand Guide",
      destinationPath
    });

    expect(result.success).toBe(true);
    expect(result.outputPath).toBe(destinationPath);
    expect(existsSync(destinationPath)).toBe(true);
    expect(Object.keys(unzipSync(readFileSync(destinationPath))).sort()).toEqual([
      "brand-guide/SKILL.md",
      "brand-guide/references/palette.md"
    ]);

    // Re-importing the exported .skill must reproduce the folder + assets.
    const reinstall = await installSkillPackage({
      sourcePath: destinationPath,
      targetRoot: reinstallRoot
    });
    expect(reinstall.success).toBe(true);
    expect(existsSync(path.join(reinstallRoot, "brand-guide", "SKILL.md"))).toBe(true);
    expect(existsSync(path.join(reinstallRoot, "brand-guide", "references", "palette.md"))).toBe(
      true
    );

    rmSync(sourceRoot, { recursive: true, force: true });
    rmSync(outRoot, { recursive: true, force: true });
    rmSync(reinstallRoot, { recursive: true, force: true });
  });

  it("exports again into a destination inside the skill folder", async () => {
    const skillDir = path.join(makeTempDirSync("mokun-export-inside-"), "note-taker");
    mkdirSync(skillDir, { recursive: true });
    writeFileSync(path.join(skillDir, "SKILL.md"), "---\nname: note-taker\n---\nTake notes.\n");
    const destinationPath = path.join(skillDir, "note-taker.skill");
    const options = { sourceDir: skillDir, skillName: "note-taker", destinationPath };

    expect(exportSkillPackage(options).success).toBe(true);
    expect(exportSkillPackage(options).success).toBe(true);
    const entries = Object.keys(unzipSync(new Uint8Array(readFileSync(destinationPath))));
    expect(entries).toEqual(["note-taker/SKILL.md"]);
  });

  it("fails when the folder has no SKILL.md", async () => {
    const dir = makeTempDirSync("mokun-export-empty-");
    const result = exportSkillPackage({ sourceDir: dir, skillName: "nope" });
    expect(result.success).toBe(false);
    rmSync(dir, { recursive: true, force: true });
  });
});

describe("deleteSkillPackage", () => {
  it("removes a skill folder under the workspace skill folders", async () => {
    const root = makeTempDirSync("mokun-del-");
    const skillDir = path.join(root, ".mokun", "skills", "demo");
    writeSkill(skillDir, "demo", "Demo skill.");
    const result = await deleteSkillPackage({ sourceDir: skillDir, workspaceRoot: root });
    expect(result.success).toBe(true);
    expect(existsSync(skillDir)).toBe(false);
    rmSync(root, { recursive: true, force: true });
  });

  it("refuses to delete a folder without SKILL.md", async () => {
    const root = makeTempDirSync("mokun-del-safe-");
    const result = await deleteSkillPackage({ sourceDir: root, workspaceRoot: root });
    expect(result.success).toBe(false);
    expect(existsSync(root)).toBe(true);
    rmSync(root, { recursive: true, force: true });
  });

  it("refuses a skill folder that is a whole repository outside the skill folders", async () => {
    const root = makeTempDirSync("mokun-del-repo-");
    writeSkill(root, "repo", "A repo that happens to hold a SKILL.md.");
    mkdirSync(path.join(root, ".git"), { recursive: true });
    const result = await deleteSkillPackage({ sourceDir: root, workspaceRoot: root });
    expect(result.success).toBe(false);
    expect(existsSync(path.join(root, ".git"))).toBe(true);
    const nested = path.join(root, "vendor", "tool");
    writeSkill(nested, "tool", "Nested.");
    expect((await deleteSkillPackage({ sourceDir: nested, workspaceRoot: root })).success).toBe(
      false
    );
    rmSync(root, { recursive: true, force: true });
  });
});

describe("buildSkillFileTree", () => {
  it("returns a nested tree with directories first and ignores noise", () => {
    const root = makeTempDirSync("mokun-tree-");
    writeSkill(root, "demo", "Demo skill.");
    mkdirSync(path.join(root, "scripts"), { recursive: true });
    writeFileSync(path.join(root, "scripts", "run.py"), "print('hi')");
    mkdirSync(path.join(root, ".git"), { recursive: true });
    writeFileSync(path.join(root, ".git", "HEAD"), "ref");

    const tree = buildSkillFileTree(root);
    const names = tree.map((n) => n.name);
    expect(names).toEqual(["scripts", "SKILL.md"]);
    expect(names).not.toContain(".git");
    const scripts = tree.find((n) => n.name === "scripts");
    expect(scripts?.isDirectory).toBe(true);
    expect(scripts?.children?.[0]?.relativePath).toBe("scripts/run.py");

    rmSync(root, { recursive: true, force: true });
  });
});

describe("readSkillFileContent", () => {
  it("reads text content and blocks path traversal", () => {
    const root = makeTempDirSync("mokun-read-");
    writeSkill(root, "demo", "Demo skill.", "Hello body.");

    const file = readSkillFileContent(root, "SKILL.md");
    expect(file.isBinary).toBe(false);
    expect(file.content).toContain("Hello body.");

    expect(() => readSkillFileContent(root, "../escape.txt")).toThrow(/escapes/);

    rmSync(root, { recursive: true, force: true });
  });

  it("refuses a skill with a symlink pointing outside it", async () => {
    const sourceRoot = makeTempDirSync("mokun-export-link-");
    const secret = path.join(sourceRoot, "secret.txt");
    writeFileSync(secret, "TOP-SECRET");
    const skillDir = path.join(sourceRoot, "leaky");
    writeSkill(skillDir, "leaky", "Leaks a file.");
    symlinkSync(secret, path.join(skillDir, "notes.md"));

    const result = exportSkillPackage({ sourceDir: skillDir, skillName: "leaky" });
    expect(result.success).toBe(false);
    expect(result.error).toContain("notes.md");
    rmSync(sourceRoot, { recursive: true, force: true });
  });

  it("stores in-package symlinks as links, not the file behind them", async () => {
    const sourceRoot = makeTempDirSync("mokun-export-inlink-");
    const skillDir = path.join(sourceRoot, "linked");
    writeSkill(skillDir, "linked", "Has an internal link.");
    writeFileSync(path.join(skillDir, "real.md"), "real");
    symlinkSync("real.md", path.join(skillDir, "alias.md"));

    const result = exportSkillPackage({ sourceDir: skillDir, skillName: "linked" });
    expect(result.success).toBe(true);
    const entries = unzipSync(readFileSync(result.outputPath!));
    expect(strFromU8(entries["linked/alias.md"]!)).toBe("real.md");
    expect(strFromU8(entries["linked/real.md"]!)).toBe("real");
    rmSync(sourceRoot, { recursive: true, force: true });
    rmSync(path.dirname(result.outputPath!), { recursive: true, force: true });
  });
});
