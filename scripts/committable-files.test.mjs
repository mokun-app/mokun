import { execFileSync } from "node:child_process";
import { rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { makeTempDir } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";
import { committableFiles } from "./committable-files.mjs";

describe("committableFiles", () => {
  it("lists tracked and untracked files, not ignored or deleted ones", async () => {
    const root = await makeTempDir("committable-");
    const git = (...args) => execFileSync("git", args, { cwd: root });
    git("init", "--quiet");
    const write = (rel) => writeFile(path.join(root, rel), "x\n");
    await writeFile(path.join(root, ".gitignore"), "ignored.txt\n");
    await write("tracked.txt");
    await write("gone.txt");
    git("add", ".gitignore", "tracked.txt", "gone.txt");
    await rm(path.join(root, "gone.txt"));
    await write("new file ü.txt");
    await write("ignored.txt");

    expect(committableFiles(root).sort()).toEqual([".gitignore", "new file ü.txt", "tracked.txt"]);
  });
});
