import { execFileSync } from "node:child_process";
import { rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { expect, it } from "vitest";

import { loadGitCommitFiles } from "./workspace-git-commit.js";

it("gives the size of a file whose lines are not counted, and of no other", async () => {
  const root = makeTempDirSync("commit-files-");
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root });
  const write = (name: string, content: string | Buffer) =>
    writeFileSync(path.join(root, name), content);
  git("init", "-q", "-b", "main");
  git("config", "user.email", "gardener@example.com");
  git("config", "user.name", "Gardener");
  write("bed.png", Buffer.from([0, 1, 2, 3]));
  write("old.png", Buffer.from([0, 1, 2, 3]));
  write("beds.txt", "north\n");
  git("add", ".");
  git("commit", "-qm", "start");

  write("bed.png", Buffer.alloc(5_000));
  rmSync(path.join(root, "old.png"));
  write("beds.txt", "north\nsouth\n");
  write("report.html", "<p>12 packets</p>\n".repeat(200_000));
  write("empty.txt", "");

  const listed = await loadGitCommitFiles(root);
  const files = listed.success ? listed.files : [];
  const sizes = files.map((file) => [file.path, file.bytes]);
  expect(Object.fromEntries(sizes)).toEqual({
    "bed.png": 5_000,
    "beds.txt": undefined,
    "empty.txt": undefined,
    "old.png": undefined,
    "report.html": 3_600_000
  });
});
