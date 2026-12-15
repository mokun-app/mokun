#!/usr/bin/env node
/**
 * The release notes of one version: `docs/releases/<version>.md`, the one
 * source of the GitHub release body, the Mac appcast and the Windows update
 * manifest, so the in-app update dialogs and the release page say the same.
 * The file holds only what people read inside the app (Markdown without
 * title, tables or images); `docs/releases/downloads.md` is the part of the
 * release page that is not for the dialogs, with `{{version}}` filled in.
 *
 *   node scripts/release/release-notes.mjs --version 1.2.0    prints the GitHub release body
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { REPO_ROOT } from "./version.mjs";

/** @param {string} version @param {string} [root] */
export function releaseNotesFile(version, root = REPO_ROOT) {
  return path.join(root, "docs", "releases", `${version}.md`);
}

/** @param {string} version @param {string} [root] @returns {string} */
export function readReleaseNotes(version, root = REPO_ROOT) {
  const file = releaseNotesFile(version, root);
  const relative = path.relative(root, file);
  if (!existsSync(file)) {
    throw new Error(`no release notes for ${version}: write ${relative} (see docs/Releasing.md)`);
  }
  const notes = readFileSync(file, "utf8").trim();
  if (!notes) throw new Error(`${relative} is empty: write the release notes of ${version}`);
  return notes;
}

/** @param {string} version @param {string} [root] @returns {string} */
export function githubReleaseBody(version, root = REPO_ROOT) {
  const notes = readReleaseNotes(version, root);
  const template = path.join(root, "docs", "releases", "downloads.md");
  if (!existsSync(template)) {
    throw new Error(
      `missing ${path.relative(root, template)}, the download section of the release page`
    );
  }
  const downloads = readFileSync(template, "utf8").trim().replaceAll("{{version}}", version);
  return `${notes}\n\n${downloads}\n`;
}

function main() {
  const { values } = parseArgs({ options: { version: { type: "string" } } });
  if (!values.version) throw new Error("missing --version");
  process.stdout.write(githubReleaseBody(values.version));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(`release-notes: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
