#!/usr/bin/env node
/**
 * The build number of a release build: the number of commits on HEAD, so it
 * only grows as long as main's history is never rewritten. Apple
 * (CFBundleVersion) and the Windows updater compare it, not the version.
 * MOKUN_BUILD_NUMBER overrides it. A shallow clone has no history to count and
 * is refused rather than turned into build 1.
 *
 *   node scripts/release/build-number.mjs
 */
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { REPO_ROOT } from "./version.mjs";

/** @param {{ root?: string, env?: NodeJS.ProcessEnv, git?: (args: string[]) => string }} [options] */
export function buildNumber(options = {}) {
  const { root = REPO_ROOT, env = process.env } = options;
  const git =
    options.git ?? ((args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim());
  const override = env.MOKUN_BUILD_NUMBER?.trim();
  if (override) {
    if (!/^[1-9]\d*$/.test(override)) {
      throw new Error(`MOKUN_BUILD_NUMBER "${override}" is not a positive integer`);
    }
    return override;
  }
  if (git(["rev-parse", "--is-shallow-repository"]) === "true") {
    throw new Error(
      "shallow clone: the build number counts commits, check out with fetch-depth: 0 or set MOKUN_BUILD_NUMBER"
    );
  }
  return git(["rev-list", "--count", "HEAD"]);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(buildNumber());
}
