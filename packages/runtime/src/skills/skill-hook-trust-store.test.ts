import { chmodSync, mkdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { getRuntimeRunDir } from "@mokun/core";

import {
  canonicalizeSandboxPath,
  resolveSandboxTempPaths,
  resolveToolchainCachePaths
} from "../tools/shell-sandbox/cache-paths.js";
import { buildSeatbeltProfile } from "../tools/shell-sandbox/profile-generator.js";
import { isPathInsideRoot } from "./skill-package-links.js";
import { computeSkillPackageDigest } from "./skill-hook-package-digest.js";
import { defaultSkillHookSnapshotsRoot, skillHookSnapshotDir } from "./skill-hook-snapshot.js";
import { getSkillStateRoot } from "../utils/skill-paths.js";
import {
  defaultSkillHookTrustDir,
  grantSkillHookTrust,
  isSkillHookTrusted,
  listSkillHookTrust,
  revokeSkillHookTrust,
  skillHookTrustFilePath
} from "./skill-hook-trust-store.js";
import { makeTempDirSync } from "@mokun/core/test-support";

const HASH_A = `sha256:${"a".repeat(64)}`;
const HASH_B = `sha256:${"b".repeat(64)}`;

function dirs(): { configDir: string; root: string } {
  return {
    configDir: makeTempDirSync("mokun-hook-trust-config-"),
    root: makeTempDirSync("mokun-hook-trust-ws-")
  };
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("skill hook trust store", () => {
  it("grants, lists and revokes per workspace + skill, pinned to the exact hash", () => {
    const { configDir, root } = dirs();
    expect(isSkillHookTrusted(root, "guard", HASH_A, configDir)).toBe(false);
    grantSkillHookTrust(root, "guard", HASH_A, configDir);
    expect(isSkillHookTrusted(root, "guard", HASH_A, configDir)).toBe(true);
    expect(isSkillHookTrusted(root, "guard", HASH_B, configDir)).toBe(false);
    expect(isSkillHookTrusted(dirs().root, "guard", HASH_A, configDir)).toBe(false);
    expect(listSkillHookTrust(root, configDir)).toEqual({ guard: HASH_A });

    const file = skillHookTrustFilePath(configDir);
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(revokeSkillHookTrust(root, "guard", configDir)).toBe(true);
    expect(revokeSkillHookTrust(root, "guard", configDir)).toBe(false);
    expect(isSkillHookTrusted(root, "guard", HASH_A, configDir)).toBe(false);
  });

  it("keys a symlinked checkout like its real root", () => {
    const { configDir, root } = dirs();
    const link = path.join(makeTempDirSync("mokun-hook-link-"), "ws");
    symlinkSync(root, link);
    grantSkillHookTrust(link, "guard", HASH_A, configDir);
    expect(isSkillHookTrusted(root, "guard", HASH_A, configDir)).toBe(true);
  });

  it("fails closed on a malformed or tampered store", () => {
    const { configDir, root } = dirs();
    grantSkillHookTrust(root, "guard", HASH_A, configDir);
    const file = skillHookTrustFilePath(configDir);
    const stored = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
    for (const bad of ["{", "[]", JSON.stringify({ ...stored, version: 2 })]) {
      writeFileSync(file, bad);
      expect(isSkillHookTrusted(root, "guard", HASH_A, configDir), bad).toBe(false);
    }
    writeFileSync(
      file,
      JSON.stringify({ version: 1, trustedByWorkspace: { x: { guard: "sha256:short" } } })
    );
    expect(listSkillHookTrust(root, configDir)).toEqual({});
    expect(() => grantSkillHookTrust(root, "guard", "md5:1", configDir)).toThrow();
  });

  it("lives in Mokun's config dir, outside every path the shell sandbox may write", () => {
    // A HOME outside temp, so the sandbox's temp allowance does not mask the check.
    const home = path.join(path.parse(os.tmpdir()).root, "mokun-sandbox-probe-home");
    vi.stubEnv("HOME", home);
    const configDir = defaultSkillHookTrustDir();
    const file = skillHookTrustFilePath(configDir);
    expect(isPathInsideRoot(home, file)).toBe(true);
    const skillState = getSkillStateRoot();
    expect(path.dirname(skillState)).toBe(configDir); // skill-state is a sibling, not a parent

    // Every root the OS sandbox grants writes to: workspace, temp, toolchain
    // caches, skill-state (the same extra path `resolveShellSpawnPlan` adds).
    const workspace = makeTempDirSync("mokun-hook-sandbox-ws-");
    const profile = buildSeatbeltProfile({
      workspaceRoot: workspace,
      fullNetwork: false,
      extraWritablePaths: [skillState]
    });
    const writeRoots = [...profile.matchAll(/\(allow file-write\* \(subpath "([^"]+)"\)\)/g)].map(
      (m) => m[1]!
    );
    expect(writeRoots).toContain(canonicalizeSandboxPath(skillState));
    for (const root of [
      ...writeRoots,
      ...resolveSandboxTempPaths(),
      ...resolveToolchainCachePaths(home)
    ]) {
      expect(isPathInsideRoot(root, file), root).toBe(false);
      expect(root === file).toBe(false);
    }
  });
});

describe("skill package digest", () => {
  it("covers content, renames, links and node_modules; skips .git; refuses escaping links", () => {
    const root = makeTempDirSync("mokun-pkg-digest-");
    mkdirSync(path.join(root, "scripts"));
    writeFileSync(path.join(root, "SKILL.md"), "body");
    writeFileSync(path.join(root, "scripts", "check.sh"), "exit 0");
    const real = canonicalizeSandboxPath(root);
    const base = computeSkillPackageDigest(real);
    expect(base).toMatch(/^[0-9a-f]{64}$/);
    expect(computeSkillPackageDigest(real)).toBe(base); // cached, stable

    mkdirSync(path.join(root, ".git"));
    writeFileSync(path.join(root, ".git", "HEAD"), "ref");
    expect(computeSkillPackageDigest(real)).toBe(base); // never copied, never run

    // Hooks may run their dependencies: node_modules is snapshotted, so digested.
    mkdirSync(path.join(root, "node_modules", "x"), { recursive: true });
    writeFileSync(path.join(root, "node_modules", "x", "i.js"), "1");
    const withDeps = computeSkillPackageDigest(real);
    expect(withDeps).not.toBe(base);

    writeFileSync(path.join(root, "scripts", "check.sh"), "exit 1");
    const edited = computeSkillPackageDigest(real);
    expect(edited).not.toBe(withDeps);
    chmodSync(path.join(root, "scripts", "check.sh"), 0o755);
    const executable = computeSkillPackageDigest(real);
    expect(executable).not.toBe(edited);

    symlinkSync("check.sh", path.join(root, "scripts", "alias.sh"));
    expect(computeSkillPackageDigest(real)).not.toBe(executable);
    symlinkSync("/etc/hosts", path.join(root, "scripts", "hosts"));
    expect(computeSkillPackageDigest(real)).toBeUndefined(); // escaping link: unpinnable
  });
});

describe("skill hook snapshots", () => {
  it("live in a whitespace-free host root, outside every path the shell sandbox may write", () => {
    const home = path.join(path.parse(os.tmpdir()).root, "mokun-sandbox-probe-home");
    vi.stubEnv("HOME", home);
    const snapshotsRoot = defaultSkillHookSnapshotsRoot();
    expect(snapshotsRoot).toBe(path.join(home, ".mokun", "skill-hook-snapshots"));
    // Unlike `~/Library/Application Support/mokun`: an unquoted `$CLAUDE_SKILL_DIR` stays one word.
    expect(path.relative(home, snapshotsRoot)).not.toMatch(/\s/);
    // A sibling of the runtime lease dir the sandbox hides, never inside it.
    expect(isPathInsideRoot(getRuntimeRunDir(home), snapshotsRoot)).toBe(false);
    const workspace = makeTempDirSync("mokun-hook-sandbox-ws-");
    const dir = skillHookSnapshotDir(
      snapshotsRoot,
      workspace,
      "../../evil/../x",
      `sha256:${"c".repeat(64)}`
    )!;
    expect(isPathInsideRoot(snapshotsRoot, dir)).toBe(true);
    const skillState = getSkillStateRoot();
    const profile = buildSeatbeltProfile({
      workspaceRoot: workspace,
      fullNetwork: false,
      extraWritablePaths: [skillState]
    });
    const writeRoots = [...profile.matchAll(/\(allow file-write\* \(subpath "([^"]+)"\)\)/g)].map(
      (m) => m[1]!
    );
    for (const root of [
      ...writeRoots,
      ...resolveSandboxTempPaths(),
      ...resolveToolchainCachePaths(home)
    ]) {
      expect(isPathInsideRoot(root, dir), root).toBe(false);
      expect(isPathInsideRoot(root, snapshotsRoot), root).toBe(false);
    }
  });
});
