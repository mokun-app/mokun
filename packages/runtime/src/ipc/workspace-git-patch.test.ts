import { execFileSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { untrackedPatch } from "./workspace-git-patch.js";
import { makeTempDir } from "@mokun/core/test-support";

describe("untrackedPatch", () => {
  /** git's own patch for a new file, from the first hunk or binary line on. */
  function gitBody(repo: string, rel: string): string {
    let out = "";
    try {
      execFileSync("git", ["diff", "--no-index", "--color=never", "--", "/dev/null", rel], {
        cwd: repo,
        encoding: "utf8"
      });
    } catch (error) {
      out = (error as { stdout: string }).stdout;
    }
    const lines = out.split("\n");
    const from = lines.findIndex((line) => line.startsWith("@@") || line.startsWith("Binary"));
    return from < 0 ? "" : lines.slice(from).join("\n");
  }

  function body(patch: string): string {
    const lines = patch.split("\n");
    const from = lines.findIndex((line) => line.startsWith("@@") || line.startsWith("Binary"));
    return from < 0 ? "" : lines.slice(from).join("\n");
  }

  it("prints the hunk git prints, without a process per file", async () => {
    const repo = await makeTempDir("mokun-untracked-patch-");
    const cases: Record<string, string | Buffer> = {
      "plain.txt": "one\ntwo\n",
      "single.txt": "only\n",
      "no-newline.txt": "a\nb",
      "crlf.txt": "a\r\nb\r\n",
      "umlaut.md": "Grüße\n",
      "empty.txt": "",
      "blob.bin": Buffer.from([0x50, 0x00, 0x01, 0x02])
    };
    for (const [name, content] of Object.entries(cases)) {
      await writeFile(path.join(repo, name), content);
    }
    for (const name of Object.keys(cases)) {
      expect(body(await untrackedPatch(repo, name)), name).toBe(gitBody(repo, name));
    }
    expect(await untrackedPatch(repo, "plain.txt")).toContain("--- a/plain.txt\n+++ b/plain.txt\n");
  });
});
