/**
 * Invented repositories for the hardened-read tests: each names a marker
 * program, and `ran` says whether anything started it. The caller brings `git`.
 */

import { chmodSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";

export type Git = (cwd: string, ...args: string[]) => string;

export function write(root: string, name: string, text: string): void {
  mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
  writeFileSync(path.join(root, name), text);
}

export function repositoryKit(git: Git) {
  const initRepository = (root: string): string => {
    mkdirSync(root, { recursive: true });
    git(root, "init", "-q", "-b", "trunk");
    git(root, "config", "user.email", "dev@example.invalid");
    git(root, "config", "user.name", "Dev");
    git(root, "config", "commit.gpgsign", "false");
    return root;
  };
  const commitAll = (root: string, message: string): void => {
    git(root, "add", "-A");
    git(root, "commit", "-q", "-m", message);
  };
  const repository = (files: Record<string, string> = { "notes.txt": "one\n" }): string => {
    const root = initRepository(makeTempDirSync("git-read-"));
    for (const [name, text] of Object.entries(files)) write(root, name, text);
    commitAll(root, "add notes");
    return root;
  };
  return { initRepository, commitAll, repository };
}

export interface Marker {
  /** A shell command that records it was started, then runs `then`. */
  command: (then?: string) => string;
  script: (then?: string) => string;
  ran: () => boolean;
}

export function marker(): Marker {
  const dir = makeTempDirSync("git-read-mark-");
  const file = path.join(dir, "ran");
  let count = 0;
  const script = (then = "exit 0"): string => {
    const target = path.join(dir, `program-${(count += 1)}.sh`);
    writeFileSync(target, `#!/bin/sh\n: > '${file}'\n${then}\n`);
    chmodSync(target, 0o755);
    return target;
  };
  return { script, command: (then) => `'${script(then)}'`, ran: () => existsSync(file) };
}
