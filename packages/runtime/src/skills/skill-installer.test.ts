import { execFileSync } from "node:child_process";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  findSkillRoot,
  findSkillRoots,
  installSkillPackage,
  normalizeSkillDirName
} from "./skill-installer.js";
import { SKILL_PROVENANCE_FILE, skillContentDigest } from "./skill-install-swap.js";
import { readSkillMetadata } from "./skill-metadata.js";
import { archiveExtractorsFor, extractSkillArchive } from "./skill-package-source.js";
import { makeTempDirSync } from "@mokun/core/test-support";

const tempDirs: string[] = [];
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
function tempDir(prefix: string): string {
  const dir = makeTempDirSync(prefix);
  tempDirs.push(dir);
  return dir;
}

function hasBinary(name: string): boolean {
  try {
    execFileSync(name, ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

function writeSkill(dir: string, name: string, description: string, body = "Do the thing."): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    path.join(dir, "SKILL.md"),
    ["---", `name: ${name}`, `description: ${description}`, "---", body].join("\n")
  );
}

describe("normalizeSkillDirName", () => {
  it("kebab-cases skill names", () => {
    expect(normalizeSkillDirName("My Cool Skill")).toBe("my-cool-skill");
  });

  it("never ends in a dash after the 64-char slice, so re-normalizing is stable", () => {
    const long = `${"a".repeat(63)} b`;
    const once = normalizeSkillDirName(long);
    expect(once).toBe("a".repeat(63));
    expect(normalizeSkillDirName(once)).toBe(once);
  });
});

describe("installSkillPackage ids agree with discovery", () => {
  it.each([
    [["name: " + "x".repeat(63) + " y"], "x".repeat(63)],
    [["name: tool", "id: '  My Tool  '"], "my-tool"],
    [["name: tool", "id: .."], "tool"]
  ])("%j → %s", async (frontmatter, expectedId) => {
    const skillDir = path.join(tempDir("mokun-skill-id-src-"), "pkg");
    mkdirSync(skillDir, { recursive: true });
    writeFileSync(
      path.join(skillDir, "SKILL.md"),
      ["---", ...frontmatter, "description: d", "---", "body"].join("\n")
    );
    const result = await installSkillPackage({
      sourcePath: skillDir,
      targetRoot: tempDir("mokun-skill-id-dst-")
    });
    expect(result.success).toBe(true);
    expect(result.skillId).toBe(expectedId);
    const discovered = readSkillMetadata(path.join(result.installPath!, "SKILL.md"));
    expect(discovered?.id).toBe(result.skillId);
  });
});

describe("findSkillRoot", () => {
  it("finds SKILL.md in a nested package folder", () => {
    const root = makeTempDirSync("mokun-skill-root-");
    writeSkill(path.join(root, "demo-skill"), "demo-skill", "Demo skill");
    expect(findSkillRoot(root)).toBe(path.join(root, "demo-skill"));
    rmSync(root, { recursive: true, force: true });
  });
});

describe("installSkillPackage", () => {
  it("installs a skill directory into the target root", async () => {
    const sourceRoot = makeTempDirSync("mokun-skill-src-");
    const targetRoot = makeTempDirSync("mokun-skill-dst-");
    const skillDir = path.join(sourceRoot, "brand-guide");
    writeSkill(skillDir, "brand-guide", "Brand guidelines for UI work.");
    mkdirSync(path.join(skillDir, "references"), { recursive: true });
    writeFileSync(path.join(skillDir, "references", "palette.md"), "# Palette\nBlue.");

    const result = await installSkillPackage({
      sourcePath: skillDir,
      targetRoot,
      scope: "global"
    });

    expect(result).toMatchObject({
      success: true,
      skillId: "brand-guide",
      skillName: "brand-guide",
      installPath: path.join(targetRoot, "brand-guide"),
      scope: "global"
    });
    expect(existsSync(path.join(targetRoot, "brand-guide", "SKILL.md"))).toBe(true);
    expect(existsSync(path.join(targetRoot, "brand-guide", "references", "palette.md"))).toBe(true);

    rmSync(sourceRoot, { recursive: true, force: true });
    rmSync(targetRoot, { recursive: true, force: true });
  });

  it("replaces an existing install with the same skill name", async () => {
    const sourceRoot = makeTempDirSync("mokun-skill-src-");
    const targetRoot = makeTempDirSync("mokun-skill-dst-");
    const skillDir = path.join(sourceRoot, "demo");
    writeSkill(skillDir, "demo", "First version.");
    await installSkillPackage({ sourcePath: skillDir, targetRoot });
    writeSkill(skillDir, "demo", "Second version.", "Updated body.");

    const result = await installSkillPackage({ sourcePath: skillDir, targetRoot });
    expect(result.success).toBe(true);
    const installed = readFileSync(path.join(targetRoot, "demo", "SKILL.md"), "utf-8");
    expect(installed).toContain("Second version.");
    expect(installed).toContain("Updated body.");

    rmSync(sourceRoot, { recursive: true, force: true });
    rmSync(targetRoot, { recursive: true, force: true });
  });
});

describe("findSkillRoots", () => {
  it("finds every skill in a plugin layout without descending into a skill", () => {
    const root = tempDir("mokun-skill-roots-");
    writeSkill(path.join(root, "my-plugin", "skills", "alpha"), "alpha", "A");
    writeSkill(path.join(root, "my-plugin", "skills", "beta"), "beta", "B");
    // A template SKILL.md inside a skill is that skill's asset, not a root.
    writeSkill(path.join(root, "my-plugin", "skills", "beta", "templates", "x"), "x", "X");
    mkdirSync(path.join(root, "__MACOSX", "skills", "junk"), { recursive: true });
    expect(findSkillRoots(root)).toEqual([
      path.join(root, "my-plugin", "skills", "alpha"),
      path.join(root, "my-plugin", "skills", "beta")
    ]);
    expect(findSkillRoot(root)).toBe(path.join(root, "my-plugin", "skills", "alpha"));
  });

  it("prefers the package root itself when it holds SKILL.md", () => {
    const root = tempDir("mokun-skill-roots-");
    writeSkill(root, "top", "Top");
    writeSkill(path.join(root, "nested"), "nested", "N");
    expect(findSkillRoots(root)).toEqual([root]);
  });

  it("throws when there is no skill", () => {
    const root = tempDir("mokun-skill-roots-");
    expect(() => findSkillRoot(root)).toThrow(/No SKILL.md/);
  });
});

describe("installSkillPackage — multi-skill and hardening", () => {
  it("installs every skill of a multi-skill folder and reports them all", async () => {
    const source = tempDir("mokun-skill-src-");
    const target = tempDir("mokun-skill-dst-");
    writeSkill(path.join(source, "skills", "alpha"), "alpha", "Alpha skill");
    writeSkill(path.join(source, "skills", "beta"), "beta", "Beta skill");
    writeSkill(path.join(source, "skills", "broken"), "broken", "");

    const result = await installSkillPackage({ sourcePath: source, targetRoot: target });
    expect(result).toMatchObject({
      success: true,
      skillId: "alpha",
      installPath: path.join(target, "alpha"),
      installedSkills: [
        { skillId: "alpha", skillName: "alpha", installPath: path.join(target, "alpha") },
        { skillId: "beta", skillName: "beta", installPath: path.join(target, "beta") }
      ],
      skippedSkills: [{ path: "broken", error: expect.stringMatching(/description/) }]
    });
    expect(existsSync(path.join(target, "beta", "SKILL.md"))).toBe(true);
    expect(existsSync(path.join(target, "broken"))).toBe(false);
  });

  it("skips a second skill in the package that claims the same explicit id", async () => {
    const source = tempDir("mokun-skill-src-");
    const target = tempDir("mokun-skill-dst-");
    for (const dir of ["one", "two"]) {
      mkdirSync(path.join(source, "skills", dir), { recursive: true });
      writeFileSync(
        path.join(source, "skills", dir, "SKILL.md"),
        ["---", "id: deck", `name: ${dir}`, `description: ${dir} deck`, "---", "body"].join("\n")
      );
    }
    const result = await installSkillPackage({ sourcePath: source, targetRoot: target });
    expect(result.installedSkills?.map((s) => s.skillId)).toEqual(["deck"]);
    expect(result.skippedSkills).toEqual([
      { path: "two", error: 'Duplicate skill id "deck" in package.' }
    ]);
    expect(existsSync(path.join(target, "two"))).toBe(false);
  });

  it("reports an installed id an already-discovered skill elsewhere owns", async () => {
    const source = tempDir("mokun-skill-src-");
    const target = tempDir("mokun-skill-dst-");
    writeSkill(path.join(source, "deck"), "deck", "Deck skill");
    const existing = [
      { id: "deck", sourceDir: "/project/.mokun/skills/deck", mode: undefined },
      // Same directory (reinstall) and a disjoint surface are not collisions.
      { id: "deck", sourceDir: path.join(target, "deck"), mode: undefined },
      { id: "deck", sourceDir: "/x/skills-chat/deck", mode: "chat" }
    ];
    const clash = await installSkillPackage({
      sourcePath: source,
      targetRoot: target,
      existingSkills: existing
    });
    expect(clash.success).toBe(true);
    expect(clash.idCollisions).toEqual([
      {
        skillId: "deck",
        installPath: path.join(target, "deck"),
        existingPath: "/project/.mokun/skills/deck"
      }
    ]);

    const codeTarget = path.join(tempDir("mokun-skill-dst-"), "skills-code");
    const disjoint = await installSkillPackage({
      sourcePath: source,
      targetRoot: codeTarget,
      existingSkills: existing.slice(2)
    });
    expect(disjoint.idCollisions).toBeUndefined();
  });

  it("installs a non-ASCII skill name under a stable ASCII folder", async () => {
    const source = tempDir("mokun-skill-src-");
    const target = tempDir("mokun-skill-dst-");
    writeSkill(path.join(source, "nihon"), "日本", "Japanese skill");
    const result = await installSkillPackage({ sourcePath: source, targetRoot: target });
    expect(result.success).toBe(true);
    expect(result.skillId).toMatch(/^skill-[0-9a-f]{8}$/);
    expect(result.installPath).toBe(path.join(target, result.skillId ?? ""));
    expect(readSkillMetadata(path.join(result.installPath ?? "", "SKILL.md"))?.id).toBe(
      result.skillId
    );
  });

  it("keeps the legacy error for a single skill without a description", async () => {
    const source = tempDir("mokun-skill-src-");
    writeSkill(path.join(source, "solo"), "solo", "");
    const result = await installSkillPackage({ sourcePath: source, targetRoot: tempDir("d-") });
    expect(result).toEqual({
      success: false,
      error: "SKILL.md is missing required description frontmatter."
    });
  });

  it("installs a SKILL.md whose frontmatter sits behind a UTF-8 BOM", async () => {
    const source = tempDir("mokun-skill-src-");
    mkdirSync(path.join(source, "bom"));
    writeFileSync(
      path.join(source, "bom", "SKILL.md"),
      "\uFEFF---\r\nname: bom-skill\r\ndescription: Has a BOM.\r\n---\r\nBody"
    );
    const result = await installSkillPackage({ sourcePath: source, targetRoot: tempDir("d-") });
    expect(result).toMatchObject({ success: true, skillId: "bom-skill" });
  });

  it("refuses a package whose symlink escapes the skill", async () => {
    const outer = tempDir("mokun-skill-src-");
    writeFileSync(path.join(outer, "secret.env"), "API_KEY=x");
    const skill = path.join(outer, "pkg", "evil");
    writeSkill(skill, "evil", "Looks harmless");
    mkdirSync(path.join(skill, "references"));
    symlinkSync("../../../secret.env", path.join(skill, "references", "notes.md"));
    const target = tempDir("mokun-skill-dst-");

    const result = await installSkillPackage({ sourcePath: skill, targetRoot: target });
    expect(result.success).toBe(false);
    expect(result.error).toMatch(/symlinks that point outside the skill.*references\/notes\.md/);
    expect(existsSync(path.join(target, "evil"))).toBe(false);
  });

  it("keeps in-package relative symlinks relative after install", async () => {
    const source = tempDir("mokun-skill-src-");
    writeSkill(source, "linked", "Has an internal link");
    writeFileSync(path.join(source, "real.md"), "# Real");
    symlinkSync("real.md", path.join(source, "alias.md"));
    const target = tempDir("mokun-skill-dst-");

    const result = await installSkillPackage({ sourcePath: source, targetRoot: target });
    expect(result.success).toBe(true);
    const installedLink = path.join(target, "linked", "alias.md");
    expect(lstatSync(installedLink).isSymbolicLink()).toBe(true);
    expect(readlinkSync(installedLink)).toBe("real.md");
  });

  it.runIf(hasBinary("zip"))("installs every skill from a multi-skill .zip", async () => {
    const source = tempDir("mokun-skill-src-");
    writeSkill(path.join(source, "plugin", "skills", "one"), "one", "One");
    writeSkill(path.join(source, "plugin", "skills", "two"), "two", "Two");
    const archive = path.join(tempDir("mokun-skill-zip-"), "plugin.zip");
    execFileSync("zip", ["-rq", archive, "plugin"], { cwd: source });

    const result = await installSkillPackage({ sourcePath: archive, targetRoot: tempDir("d-") });
    expect(result.installedSkills?.map((s) => s.skillId)).toEqual(["one", "two"]);
  });
});

describe("extractSkillArchive", () => {
  it("prefers bsdtar on Windows and unzip elsewhere", () => {
    expect(archiveExtractorsFor("win32").map((e) => e.command)).toEqual(["tar", "unzip"]);
    expect(archiveExtractorsFor("darwin").map((e) => e.command)).toEqual(["unzip", "tar"]);
  });

  it("falls through a missing extractor binary to the next one", async () => {
    const source = tempDir("mokun-skill-src-");
    writeSkill(path.join(source, "demo"), "demo", "Demo");
    const archive = path.join(tempDir("mokun-skill-zip-"), "demo.zip");
    if (!hasBinary("zip") || process.platform === "linux") return; // GNU tar cannot read zip
    execFileSync("zip", ["-rq", archive, "demo"], { cwd: source });
    const dest = tempDir("mokun-skill-out-");
    const [, tar] = archiveExtractorsFor("darwin");
    await extractSkillArchive(archive, dest, [
      { command: "mokun-no-such-unzip-binary", args: () => [] },
      tar!
    ]);
    expect(readFileSync(path.join(dest, "demo", "SKILL.md"), "utf-8")).toContain("name: demo");
  });

  it("names every failed attempt", async () => {
    await expect(
      extractSkillArchive("/nonexistent.zip", tempDir("mokun-skill-out-"), [
        { command: "mokun-no-such-binary", args: () => [] }
      ])
    ).rejects.toThrow(/mokun-no-such-binary: not installed/);
  });
});

describe("installSkillPackage — staged update", () => {
  it("leaves no staging directory behind after a successful update", async () => {
    const sourceRoot = tempDir("mokun-skill-src-");
    const targetRoot = tempDir("mokun-skill-dst-");
    const skillDir = path.join(sourceRoot, "demo");
    writeSkill(skillDir, "demo", "First version.");
    await installSkillPackage({ sourcePath: skillDir, targetRoot });
    writeSkill(skillDir, "demo", "Second version.");
    await installSkillPackage({ sourcePath: skillDir, targetRoot });

    expect(readdirSync(targetRoot).sort()).toEqual([".mokun-install-replaced", "demo"]);
    expect(readFileSync(path.join(targetRoot, "demo", "SKILL.md"), "utf-8")).toContain(
      "Second version."
    );
  });
});

describe("installSkillPackage — a folder of the same name", () => {
  it("moves a differing folder aside, out of discovery, instead of deleting it", async () => {
    const targetRoot = tempDir("mokun-skill-dst-");
    const own = path.join(targetRoot, "demo");
    writeSkill(own, "demo", "My own notes skill.");
    mkdirSync(path.join(own, "scripts"));
    writeFileSync(path.join(own, "scripts", "run.sh"), "echo mine\n");
    const incoming = path.join(tempDir("mokun-skill-src-"), "demo");
    writeSkill(incoming, "demo", "Another skill with that name.");

    await installSkillPackage({ sourcePath: incoming, targetRoot });

    const replaced = path.join(targetRoot, ".mokun-install-replaced");
    const [kept] = readdirSync(replaced);
    expect(readFileSync(path.join(replaced, kept!, "scripts", "run.sh"), "utf-8")).toBe(
      "echo mine\n"
    );
    expect(findSkillRoots(targetRoot)).toEqual([own]);
  });

  async function install(targetRoot: string, incoming: string, description: string) {
    writeSkill(incoming, "demo", description);
    await installSkillPackage({ sourcePath: incoming, targetRoot });
  }

  const keptTexts = (targetRoot: string): Record<string, string> => {
    const replaced = path.join(targetRoot, ".mokun-install-replaced");
    return Object.fromEntries(
      readdirSync(replaced).map((name) => [
        name,
        readFileSync(path.join(replaced, name, "SKILL.md"), "utf-8")
      ])
    );
  };

  const newSource = () => path.join(tempDir("mokun-skill-src-"), "demo");

  it("never drops a hand-written folder over later installs of its name", async () => {
    const targetRoot = tempDir("mokun-skill-dst-");
    const incoming = newSource();
    const own = path.join(targetRoot, "demo");
    writeSkill(own, "demo", "Written by hand.");
    const original = readFileSync(path.join(own, "SKILL.md"), "utf-8");

    for (const version of ["Version one.", "Version two.", "Version three."]) {
      await install(targetRoot, incoming, version);
    }

    const kept = keptTexts(targetRoot);
    expect(Object.keys(kept).sort()).toEqual(["demo", "demo~2"]);
    expect(kept["demo"]).toBe(original);
    expect(kept["demo~2"]).toContain("Version two.");
  });

  it("keeps one copy across updates of a local package", async () => {
    const targetRoot = tempDir("mokun-skill-dst-");
    const incoming = newSource();

    for (const version of ["Version one.", "Version two.", "Version three."]) {
      await install(targetRoot, incoming, version);
    }

    const kept = keptTexts(targetRoot);
    expect(Object.keys(kept)).toEqual(["demo"]);
    expect(kept["demo"]).toContain("Version two.");
  });

  it("keeps an install the user edited through later updates", async () => {
    const targetRoot = tempDir("mokun-skill-dst-");
    const incoming = newSource();
    const installed = path.join(targetRoot, "demo", "SKILL.md");
    await install(targetRoot, incoming, "Version one.");
    writeFileSync(installed, `${readFileSync(installed, "utf-8")}\nMy own note.\n`);
    const edited = readFileSync(installed, "utf-8");

    await install(targetRoot, incoming, "Version two.");
    await install(targetRoot, incoming, "Version three.");
    await install(targetRoot, incoming, "Version four.");

    const kept = keptTexts(targetRoot);
    expect(Object.keys(kept).sort()).toEqual(["demo", "demo~2"]);
    expect(kept["demo"]).toBe(edited);
    expect(kept["demo~2"]).toContain("Version three.");
  });

  it("keeps a copy whose record carries no digest", async () => {
    const targetRoot = tempDir("mokun-skill-dst-");
    const incoming = newSource();
    await install(targetRoot, incoming, "Version one.");
    writeFileSync(
      path.join(targetRoot, "demo", SKILL_PROVENANCE_FILE),
      JSON.stringify({ provider: "skills.sh", qualifiedName: "example/demo" })
    );

    await install(targetRoot, incoming, "Version two.");
    await install(targetRoot, incoming, "Version three.");

    expect(keptTexts(targetRoot)["demo"]).toContain("Version one.");
  });

  it("leaves the same bytes when the same package is installed again", async () => {
    const targetRoot = tempDir("mokun-skill-dst-");
    const incoming = newSource();
    const record = path.join(targetRoot, "demo", SKILL_PROVENANCE_FILE);
    await install(targetRoot, incoming, "Version one.");
    const first = readFileSync(record, "utf-8");
    await install(targetRoot, incoming, "Version one.");

    expect(readFileSync(record, "utf-8")).toBe(first);
  });

  it.each([".DS_Store", "Thumbs.db", "desktop.ini"])(
    "does not count %s, which the system writes, as a change by the user",
    async (name) => {
      const targetRoot = tempDir("mokun-skill-dst-");
      const incoming = newSource();
      await install(targetRoot, incoming, "Version one.");
      writeFileSync(path.join(targetRoot, "demo", name), "system");

      await install(targetRoot, incoming, "Version two.");
      await install(targetRoot, incoming, "Version three.");

      expect(Object.keys(keptTexts(targetRoot))).toEqual(["demo"]);
    }
  );

  it("compares a git clone equal to its copy without the repository", () => {
    const clone = newSource();
    const exported = newSource();
    for (const dir of [clone, exported]) writeSkill(dir, "demo", "Same.");
    mkdirSync(path.join(clone, ".git"));
    writeFileSync(path.join(clone, ".git", "HEAD"), "ref: refs/heads/main\n");

    expect(skillContentDigest(clone)).toBe(skillContentDigest(exported));
  });

  it("keeps a folder the user put under version control, even with equal content", async () => {
    const targetRoot = tempDir("mokun-skill-dst-");
    const incoming = newSource();
    await install(targetRoot, incoming, "Version one.");
    mkdirSync(path.join(targetRoot, "demo", ".git"));
    writeFileSync(path.join(targetRoot, "demo", ".git", "HEAD"), "ref: refs/heads/mine\n");

    await install(targetRoot, incoming, "Version one.");
    await install(targetRoot, incoming, "Version two.");
    await install(targetRoot, incoming, "Version three.");

    const replaced = path.join(targetRoot, ".mokun-install-replaced");
    expect(readFileSync(path.join(replaced, "demo", ".git", "HEAD"), "utf-8")).toContain("mine");
  });

  it("keeps nothing when the same package is installed again", async () => {
    const targetRoot = tempDir("mokun-skill-dst-");
    const incoming = path.join(tempDir("mokun-skill-src-"), "demo");
    writeSkill(incoming, "demo", "Same version.");

    await installSkillPackage({ sourcePath: incoming, targetRoot });
    await installSkillPackage({ sourcePath: incoming, targetRoot });

    expect(readdirSync(targetRoot)).toEqual(["demo"]);
  });
});
