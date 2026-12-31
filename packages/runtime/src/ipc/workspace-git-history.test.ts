import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { loadGitHistoryCommit } from "./workspace-git-history.js";

function commitOf(files: Record<string, string>): { root: string; id: string } {
  const root = makeTempDirSync("git-history-about-");
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=Ada", "-c", "user.email=ada@example.com", ...args], {
      cwd: root,
      encoding: "utf8"
    });
  git("init", "-q");
  for (const [name, text] of Object.entries(files)) writeFileSync(path.join(root, name), text);
  git("add", ".");
  git("commit", "-q", "-m", "Add the notes");
  return { root, id: git("rev-parse", "HEAD").trim() };
}

describe("the attachment of a commit", () => {
  it("carries the change itself", async () => {
    const { root, id } = commitOf({ "notes.txt": "first line\n" });
    const detail = await loadGitHistoryCommit(root, id);
    expect(detail.success && detail.about).toContain("+first line");
    expect(detail.success && detail.about).not.toContain("git show");
  });

  it("says what it leaves out and how to read it", async () => {
    const { root, id } = commitOf({ "large.txt": "row\n".repeat(30_000), "notes.txt": "short\n" });
    const detail = await loadGitHistoryCommit(root, id);
    expect(detail.success && detail.about).toContain("+short");
    expect(detail.success && detail.about).toContain(`1 file is not included here: git show ${id}`);
  });
});
