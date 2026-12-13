import { mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildSkillFileTree, readSkillFileContent } from "./skill-files.js";
import { scanSkillPackageSymlinks } from "./skill-package-links.js";
import { makeTempDirSync } from "@mokun/core/test-support";

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** outer/secret.env + outer/skill/{SKILL.md, references/…} with symlinks. */
function makePackage(): { outer: string; skill: string } {
  const outer = makeTempDirSync("mokun-skill-links-");
  tempDirs.push(outer);
  const skill = path.join(outer, "skill");
  mkdirSync(path.join(skill, "references"), { recursive: true });
  writeFileSync(path.join(outer, "secret.env"), "API_KEY=do-not-leak");
  mkdirSync(path.join(outer, "private"));
  writeFileSync(path.join(outer, "private", "id_rsa"), "PRIVATE KEY");
  writeFileSync(path.join(skill, "SKILL.md"), "---\nname: s\ndescription: d\n---\nBody");
  writeFileSync(path.join(skill, "references", "real.md"), "# Real");
  symlinkSync("../../secret.env", path.join(skill, "references", "notes.md"));
  symlinkSync(path.join(outer, "secret.env"), path.join(skill, "abs-link.md"));
  symlinkSync("../private", path.join(skill, "private-dir"));
  symlinkSync("real.md", path.join(skill, "references", "alias.md"));
  symlinkSync("missing.md", path.join(skill, "references", "dangling.md"));
  return { outer, skill };
}

describe("readSkillFileContent symlink containment", () => {
  it("refuses a relative symlink that escapes the package", () => {
    const { skill } = makePackage();
    expect(() => readSkillFileContent(skill, "references/notes.md")).toThrow(/escapes/);
  });

  it("refuses an absolute symlink and a file under an escaping directory link", () => {
    const { skill } = makePackage();
    expect(() => readSkillFileContent(skill, "abs-link.md")).toThrow(/escapes/);
    expect(() => readSkillFileContent(skill, "private-dir/id_rsa")).toThrow(/escapes/);
  });

  it("still refuses lexical traversal", () => {
    const { skill } = makePackage();
    expect(() => readSkillFileContent(skill, "../secret.env")).toThrow(/escapes/);
  });

  it("follows a symlink that stays inside the package", () => {
    const { skill } = makePackage();
    expect(readSkillFileContent(skill, "references/alias.md").content).toBe("# Real");
  });

  it("works when the package root itself is a symlink (dotfiles install)", () => {
    const { outer, skill } = makePackage();
    const linkedRoot = path.join(outer, "linked-skill");
    symlinkSync(skill, linkedRoot);
    expect(readSkillFileContent(linkedRoot, "references/real.md").content).toBe("# Real");
    expect(() => readSkillFileContent(linkedRoot, "references/notes.md")).toThrow(/escapes/);
  });
});

describe("buildSkillFileTree symlink containment", () => {
  it("lists in-package links and hides escaping or dangling ones", () => {
    const { skill } = makePackage();
    const tree = buildSkillFileTree(skill);
    const paths: string[] = [];
    const walk = (nodes: typeof tree): void => {
      for (const node of nodes) {
        paths.push(node.relativePath);
        if (node.children) walk(node.children);
      }
    };
    walk(tree);
    expect(paths).toContain("references/alias.md");
    expect(paths).toContain("references/real.md");
    expect(paths).not.toContain("references/notes.md");
    expect(paths).not.toContain("abs-link.md");
    expect(paths).not.toContain("private-dir");
    expect(paths).not.toContain("references/dangling.md");
  });

  it("returns an empty tree for a missing package", () => {
    expect(
      buildSkillFileTree(path.join(makeTempDirSync("mokun-skill-missing-"), "no-such-skill"))
    ).toEqual([]);
  });
});

describe("scanSkillPackageSymlinks", () => {
  it("classifies every link without following it", () => {
    const { skill } = makePackage();
    const byPath = Object.fromEntries(
      scanSkillPackageSymlinks(skill).map((link) => [link.relativePath, link.escapes])
    );
    expect(byPath).toEqual({
      "references/notes.md": true,
      "abs-link.md": true,
      "private-dir": true,
      "references/alias.md": false,
      "references/dangling.md": false
    });
  });
});

describe("readSkillFileContent paging", () => {
  it("cuts pages on character boundaries, so a paged read reassembles the text", () => {
    const { skill } = makePackage();
    const text = "Größe €".repeat(1_500);
    writeFileSync(path.join(skill, "references", "wide.md"), text);

    let offset = 0;
    let assembled = "";
    for (let page = 0; page < 20; page += 1) {
      const read = readSkillFileContent(skill, "references/wide.md", {
        offsetBytes: offset,
        maxBytes: 4_097
      });
      expect(read.content).not.toContain("\uFFFD");
      assembled += read.content;
      offset += Buffer.byteLength(read.content ?? "", "utf8");
      if (!read.truncated) break;
    }
    expect(assembled).toBe(text);
  });

  it("skips the tail of a character an offset lands inside", () => {
    const { skill } = makePackage();
    writeFileSync(path.join(skill, "references", "euro.md"), "€".repeat(2_000));
    const read = readSkillFileContent(skill, "references/euro.md", { offsetBytes: 1 });
    expect(read.content?.startsWith("€")).toBe(true);
    expect(read.content).not.toContain("\uFFFD");
  });
});
