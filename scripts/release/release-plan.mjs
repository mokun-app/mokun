#!/usr/bin/env node
/**
 * The facts every leg of one release run shares, read once: the release
 * version (`version.mjs`, which refuses a repository that disagrees with
 * itself), the build number (`build-number.mjs`), and, for a tag push, the
 * tag, which has to be `v<version>`. A version without release notes
 * (`release-notes.mjs`) stops here, before anything is built. Prints
 * `key=value` lines, the shape of $GITHUB_OUTPUT.
 *
 *   node scripts/release/release-plan.mjs [--tag v1.2.0]
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildNumber } from "./build-number.mjs";
import { readReleaseNotes } from "./release-notes.mjs";
import { releaseVersion, versionMismatches } from "./version.mjs";

/**
 * @param {{ tag?: string, root?: string, env?: NodeJS.ProcessEnv, git?: (args: string[]) => string }} [options]
 * @returns {{ version: string, build: string, tag: string }}
 */
export function planRelease(options = {}) {
  const { tag, root, env, git } = options;
  const mismatches = versionMismatches(root);
  if (mismatches.length > 0) {
    const sites = mismatches.map((m) => `${m.file}: ${m.found.join(", ")}`).join("; ");
    throw new Error(
      `the version sources disagree (${sites}); run node scripts/release/version.mjs set <version>`
    );
  }
  const version = releaseVersion(root);
  if (tag && tag !== `v${version}`) {
    throw new Error(
      `tag ${tag} does not match the release version ${version} (expected v${version})`
    );
  }
  readReleaseNotes(version, root);
  return { version, build: buildNumber({ root, env, git }), tag: `v${version}` };
}

function main(argv) {
  const index = argv.indexOf("--tag");
  const tag = index >= 0 ? argv[index + 1] : undefined;
  if (index >= 0 && !tag) throw new Error("--tag needs a value");
  const plan = planRelease({ tag });
  for (const [key, value] of Object.entries(plan)) console.log(`${key}=${value}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(`release-plan: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
