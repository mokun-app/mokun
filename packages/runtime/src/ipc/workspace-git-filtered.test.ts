/**
 * The app's own git display runs the filters the repository was accepted with,
 * so a filtered (LFS-like) file reads there as it does in plain git. Only the
 * agent's reads switch them off.
 */

import { execFileSync } from "node:child_process";
import { readFileSync, utimesSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { checkGitControl } from "../workspace/host-git.js";
import { discardWorkspaceGitHunk, loadWorkspaceGitChanges } from "./workspace-git-inspector.js";
import { readGitStripLocal } from "./workspace-git-strip.js";

const git = (cwd: string, ...args: string[]): string =>
  execFileSync("git", args, { cwd, encoding: "utf8" });

/** The index holds the upper-case form, the work tree the content. */
function filtered(): string {
  const root = makeTempDirSync("git-gui-filter-");
  git(root, "init", "-q", "-b", "trunk");
  git(root, "config", "user.email", "dev@example.invalid");
  git(root, "config", "user.name", "Dev");
  git(root, "config", "commit.gpgsign", "false");
  git(root, "config", "filter.case.clean", "tr a-z A-Z");
  git(root, "config", "filter.case.smudge", "tr A-Z a-z");
  git(root, "config", "filter.case.required", "true");
  writeFileSync(path.join(root, ".gitattributes"), "*.bin filter=case\n");
  writeFileSync(path.join(root, "asset.bin"), "first line\n");
  git(root, "add", ".");
  git(root, "commit", "-q", "-m", "add asset");
  // First sight accepts the control files, filters included.
  expect(checkGitControl(root)).toBeNull();
  return root;
}

describe("the git display on a repository with an accepted filter", () => {
  it("lists no unchanged file, even when git has to read it", async () => {
    const root = filtered();
    const then = new Date("2001-02-03T04:05:06Z");
    utimesSync(path.join(root, "asset.bin"), then, then);
    expect(await loadWorkspaceGitChanges(root, undefined)).toMatchObject({ files: [] });
    expect(await readGitStripLocal(root)).toMatchObject({ changedFiles: 0 });
  });

  it("shows plain git's diff and can revert its hunk", async () => {
    const root = filtered();
    writeFileSync(path.join(root, "asset.bin"), "second line\n");
    const changes = await loadWorkspaceGitChanges(root, undefined);
    const file = changes.success && "files" in changes ? changes.files?.[0] : undefined;
    expect(file).toMatchObject({ path: "asset.bin", insertions: 1, deletions: 1 });
    expect(file?.patch.trim()).toBe(git(root, "diff", "HEAD", "--", "asset.bin").trim());
    expect(file?.patch).toContain("+SECOND LINE");
    const hunk = file!.patch.slice(file!.patch.indexOf("@@"));
    expect(await discardWorkspaceGitHunk(root, "asset.bin", hunk)).toEqual({ success: true });
    expect(readFileSync(path.join(root, "asset.bin"), "utf8")).toBe("first line\n");
  });
});
