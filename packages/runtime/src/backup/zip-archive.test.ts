import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { strToU8, zipSync, type Zippable } from "fflate";
import { describe, expect, it } from "vitest";

import { extractZip, readZipDirectory, zipDirectorySync, type ZipLimits } from "./zip-archive.js";

const LIMITS: ZipLimits = { maxEntries: 50, maxExpandedBytes: 1024 * 1024 };

function archiveOf(dir: string, files: Zippable): string {
  const file = path.join(dir, "in.zip");
  writeFileSync(file, zipSync(files));
  return file;
}

function rejected(archive: string, limits: ZipLimits = LIMITS): { target: string; error: Error } {
  const target = makeTempDirSync("zip-archive-target-");
  try {
    extractZip(archive, target, limits);
  } catch (error) {
    return { target, error: error as Error };
  }
  throw new Error("archive was accepted");
}

describe("zip-archive", () => {
  it("round-trips nested files and keeps the executable bit", () => {
    const src = makeTempDirSync("zip-archive-src-");
    mkdirSync(path.join(src, "skills", "demo"), { recursive: true });
    writeFileSync(path.join(src, "skills", "demo", "SKILL.md"), "# demo\n".repeat(500));
    writeFileSync(path.join(src, "run.sh"), "echo hi\n", { mode: 0o755 });
    writeFileSync(path.join(src, "empty.txt"), "");
    const work = makeTempDirSync("zip-archive-work-");
    const archive = path.join(work, "out.zip");
    zipDirectorySync(src, archive);
    expect(readZipDirectory(archive, LIMITS).map((e) => e.name)).toEqual([
      "empty.txt",
      "run.sh",
      "skills/demo/SKILL.md"
    ]);
    const target = makeTempDirSync("zip-archive-out-");
    extractZip(archive, target, LIMITS);
    expect(readFileSync(path.join(target, "skills", "demo", "SKILL.md"), "utf8")).toBe(
      "# demo\n".repeat(500)
    );
    expect(statSync(path.join(target, "empty.txt")).size).toBe(0);
    if (process.platform !== "win32") {
      expect(statSync(path.join(target, "run.sh")).mode & 0o111).not.toBe(0);
    }
  });

  it("replaces an earlier archive and skips links", () => {
    const src = makeTempDirSync("zip-archive-src-");
    writeFileSync(path.join(src, "a.txt"), "a");
    const archive = path.join(makeTempDirSync("zip-archive-work-"), "out.zip");
    writeFileSync(archive, "stale");
    zipDirectorySync(src, archive);
    expect(readZipDirectory(archive, LIMITS).map((e) => e.name)).toEqual(["a.txt"]);
  });

  it("rejects a path-traversal entry before anything is written", () => {
    const work = makeTempDirSync("zip-archive-work-");
    const archive = archiveOf(work, { "ok.txt": strToU8("x"), "../escape.txt": strToU8("y") });
    const { target, error } = rejected(archive);
    expect(error.message).toMatch(/unsafe path/);
    expect(readdirSync(target)).toEqual([]);
    expect(existsSync(path.join(path.dirname(target), "escape.txt"))).toBe(false);
  });

  it("rejects an absolute entry name", () => {
    const archive = archiveOf(makeTempDirSync("zip-archive-work-"), { "/abs.txt": strToU8("y") });
    const { target, error } = rejected(archive);
    expect(error.message).toMatch(/unsafe path/);
    expect(readdirSync(target)).toEqual([]);
  });

  it("rejects a symlink entry before anything is written", () => {
    const archive = archiveOf(makeTempDirSync("zip-archive-work-"), {
      "ok.txt": strToU8("x"),
      link: [strToU8("/etc/passwd"), { os: 3, attrs: (0o120777 << 16) >>> 0 }]
    });
    const { target, error } = rejected(archive);
    expect(error.message).toMatch(/link or special/);
    expect(readdirSync(target)).toEqual([]);
  });

  it("rejects an archive with too many entries", () => {
    const files: Zippable = {};
    for (let i = 0; i < 6; i += 1) files[`f${i}.txt`] = strToU8("x");
    const archive = archiveOf(makeTempDirSync("zip-archive-work-"), files);
    const { target, error } = rejected(archive, { ...LIMITS, maxEntries: 5 });
    expect(error.message).toMatch(/more than 5 entries/);
    expect(readdirSync(target)).toEqual([]);
  });

  it("rejects an archive that expands beyond the size cap", () => {
    const archive = archiveOf(makeTempDirSync("zip-archive-work-"), {
      "big.txt": strToU8("0".repeat(100_000))
    });
    const { target, error } = rejected(archive, { ...LIMITS, maxExpandedBytes: 1000 });
    expect(error.message).toMatch(/size limit/);
    expect(readdirSync(target)).toEqual([]);
  });
});
