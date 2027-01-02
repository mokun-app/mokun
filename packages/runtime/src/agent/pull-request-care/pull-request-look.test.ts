import { execFileSync } from "node:child_process";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { holdsUnpushed } from "./pull-request-look.js";

describe("holdsUnpushed", () => {
  it("sees commits beyond the one GitHub has, whatever is checked out", async () => {
    const root = makeTempDirSync("mokun-unpushed-");
    const identity = ["-c", "user.name=Sam Example", "-c", "user.email=sam@example.com"];
    const git = (...args: string[]) =>
      execFileSync("git", [...identity, "-c", "commit.gpgsign=false", ...args], {
        cwd: root,
        encoding: "utf8"
      }).trim();
    git("init", "-q", "-b", "main");
    git("commit", "-q", "--allow-empty", "-m", "start");
    git("switch", "-qc", "clamp-zoom");
    const pushed = git("rev-parse", "HEAD");
    expect(await holdsUnpushed(root, "clamp-zoom", pushed)).toBe(false);
    git("commit", "-q", "--allow-empty", "-m", "more");
    git("switch", "-q", "main");
    expect(await holdsUnpushed(root, "clamp-zoom", pushed)).toBe(true);
    expect(await holdsUnpushed(root, "elsewhere", pushed)).toBe(false);
  });
});
