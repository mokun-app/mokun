import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";
import { githubReleaseBody, readReleaseNotes, releaseNotesFile } from "./release-notes.mjs";
import { REPO_ROOT } from "./version.mjs";

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), "release-notes.mjs");

function tree(files) {
  const root = makeTempDirSync("release-notes-");
  mkdirSync(path.join(root, "docs", "releases"), { recursive: true });
  for (const [name, text] of Object.entries(files)) {
    writeFileSync(path.join(root, "docs", "releases", name), text);
  }
  return root;
}

describe("release notes", () => {
  it("reads the trimmed notes of one version", () => {
    const root = tree({ "1.2.0.md": "\n\n## New\n\n- one\n\n" });
    expect(releaseNotesFile("1.2.0", root)).toBe(path.join(root, "docs", "releases", "1.2.0.md"));
    expect(readReleaseNotes("1.2.0", root)).toBe("## New\n\n- one");
  });

  it("names the file to write when the notes are missing or empty", () => {
    const root = tree({ "1.3.0.md": "  \n" });
    expect(() => readReleaseNotes("1.2.0", root)).toThrow(/write docs\/releases\/1\.2\.0\.md/);
    expect(() => readReleaseNotes("1.3.0", root)).toThrow(/docs\/releases\/1\.3\.0\.md is empty/);
  });

  it("appends the download section with the version filled in everywhere", () => {
    const root = tree({
      "1.2.0.md": "Fixed things.",
      "downloads.md": "## Download\n\n`Mokun-{{version}}.dmg` and Mokun_{{version}}_amd64.deb\n"
    });
    expect(githubReleaseBody("1.2.0", root)).toBe(
      "Fixed things.\n\n## Download\n\n`Mokun-1.2.0.dmg` and Mokun_1.2.0_amd64.deb\n"
    );
  });

  it("refuses a body without the download template", () => {
    expect(() => githubReleaseBody("1.2.0", tree({ "1.2.0.md": "x" }))).toThrow(/downloads\.md/);
  });

  it("prints the body of the published 1.0.2 notes from the CLI", () => {
    const out = execFileSync(process.execPath, [SCRIPT, "--version", "1.0.2"], {
      encoding: "utf8"
    });
    expect(out).toBe(githubReleaseBody("1.0.2", REPO_ROOT));
    expect(out).toContain("Mokun-1.0.2.dmg");
    expect(out).not.toContain("{{version}}");
  });
});
