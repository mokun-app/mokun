#!/usr/bin/env node
/**
 * The CI checks a push can fail, in minutes instead of CI's ~45: the
 * "Typecheck, lint, format" job as it is, the Tauri and browser extension
 * typechecks and extension tests, every repo-wide ratchet test (they judge
 * files a change did not touch, so the tests beside a change never run them),
 * and the tests related to what changed since `--base` (default: the
 * upstream, else origin/main).
 *
 * It checks the working tree, which other sessions may share: a dirty tree is
 * named before the run, so a failure in someone else's edit is not read as
 * the push's. `.githooks/pre-push` runs it with the remote's commit as the base.
 *
 *   node scripts/verify-ci.mjs [--base <rev>]
 */
import { execFileSync, spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** Changes a build writes and that belong to no one's push (String Catalog sync). */
const IGNORED_DIRTY = /\.xcstrings$/;

function git(args) {
  return execFileSync("git", args, { cwd: root, encoding: "utf8" }).trimEnd();
}

function resolveBase(argv) {
  const index = argv.indexOf("--base");
  const candidates = index >= 0 ? [argv[index + 1]] : ["@{upstream}", "origin/main"];
  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      return git(["rev-parse", "--verify", "--quiet", `${candidate}^{commit}`]);
    } catch {
      // try the next candidate
    }
  }
  return undefined;
}

function dirtyPaths() {
  return git(["status", "--porcelain"])
    .split("\n")
    .filter(Boolean)
    .map((line) => line.slice(3))
    .filter((file) => !IGNORED_DIRTY.test(file));
}

const npm = process.platform === "win32" ? "npm.cmd" : "npm";
const npx = process.platform === "win32" ? "npx.cmd" : "npx";

function steps(base) {
  return [
    ["typecheck", npm, ["run", "typecheck"]],
    ["format", npm, ["run", "format:check"]],
    ["lint", npm, ["run", "lint"]],
    ["type-aware lint ratchet", npm, ["run", "lint:type-aware:ratchet"]],
    ["open dependency range ratchet", npm, ["run", "deps:open-range:ratchet"]],
    ["tauri typecheck", npm, ["run", "tauri:typecheck"]],
    ["terminal client typecheck", npm, ["run", "tui:typecheck"]],
    ["browser extension typecheck", npm, ["run", "ext:typecheck"]],
    ["browser extension tests", npm, ["run", "ext:test"]],
    ["ratchet tests", npx, ["vitest", "run", "inventory", "ratchet"]],
    ["codegraph tests", npm, ["run", "test:codegraph"]],
    // One retry: a manifest change runs the whole suite here at full parallelism,
    // where a few file-watcher timing tests lose races they win on CI. A real
    // failure fails twice; CI itself never retries.
    ...(base
      ? [["tests related to the change", npx, ["vitest", "run", "--changed", base, "--retry=1"]]]
      : [])
  ];
}

function main() {
  const base = resolveBase(process.argv.slice(2));
  const dirty = dirtyPaths();
  if (dirty.length > 0) {
    console.warn(
      `verify:ci: the working tree has ${dirty.length} uncommitted path(s), checked too:`
    );
    for (const file of dirty.slice(0, 20)) console.warn(`  ${file}`);
  }
  if (!base) console.warn("verify:ci: no base commit found, so the related tests are skipped");
  const started = Date.now();
  for (const [name, command, args] of steps(base)) {
    const stepStarted = Date.now();
    console.log(`\n▶ ${name}`);
    // Windows starts npm.cmd / npx.cmd only through a shell.
    const result = spawnSync(command, args, {
      cwd: root,
      stdio: "inherit",
      shell: process.platform === "win32"
    });
    const seconds = Math.round((Date.now() - stepStarted) / 1000);
    if (result.status !== 0) {
      console.error(`\n✖ verify:ci failed at "${name}" after ${seconds}s`);
      process.exit(result.status ?? 1);
    }
    console.log(`✓ ${name} (${seconds}s)`);
  }
  console.log(`\nverify:ci passed in ${Math.round((Date.now() - started) / 1000)}s`);
}

main();
