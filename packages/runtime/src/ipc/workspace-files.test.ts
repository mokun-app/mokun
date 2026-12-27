import { chmodSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  DEFAULT_READ_MAX_BYTES,
  MAX_LIST_ENTRIES,
  listWorkspaceFiles,
  readWorkspaceFile
} from "./workspace-files.js";
import { makeTempDirSync } from "@mokun/core/test-support";

let root = "";

beforeEach(() => {
  root = makeTempDirSync("mokun-workspace-files-");
  mkdirSync(path.join(root, "src", "nested"), { recursive: true });
  writeFileSync(path.join(root, "src", "a.ts"), "const a = 1;\n");
  writeFileSync(path.join(root, "src", "nested", "b.ts"), "const b = 2;\n");
  writeFileSync(path.join(root, "README.md"), "# hi\n");
  mkdirSync(path.join(root, ".git", "objects"), { recursive: true });
  writeFileSync(path.join(root, ".git", "HEAD"), "ref\n");
  writeFileSync(path.join(root, ".env"), "SECRET=1\n");
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("listWorkspaceFiles", () => {
  it("lists nested trees with directories first and file metadata", () => {
    const result = listWorkspaceFiles(root, {});
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.root).toBe("");
    expect(result.truncated).toBe(false);
    expect(result.entries.map((entry) => entry.path)).toEqual([
      "src",
      "src/nested",
      "README.md",
      "src/a.ts",
      "src/nested/b.ts"
    ]);
    // Directories sort before files by full path (parents before children).
    const file = result.entries.find((entry) => entry.path === "README.md");
    expect(file).toMatchObject({ name: "README.md", isDirectory: false, size: 5 });
    expect(typeof file?.modifiedAtMs).toBe("number");
  });

  it("descends to depth and pages by subdirectory", () => {
    const shallow = listWorkspaceFiles(root, { depth: 1 });
    expect(shallow.success && shallow.entries.map((entry) => entry.path)).toEqual([
      "src",
      "README.md"
    ]);
    const nested = listWorkspaceFiles(root, { path: "src" });
    expect(nested.success && nested.entries.map((entry) => entry.path)).toEqual([
      "src/nested",
      "src/a.ts",
      "src/nested/b.ts"
    ]);
    const deep = listWorkspaceFiles(root, { path: "src", depth: 2 });
    expect(deep.success && deep.entries.map((entry) => entry.path)).toEqual([
      "src/nested",
      "src/a.ts",
      "src/nested/b.ts"
    ]);
  });

  it("hides dotfiles by default and never lists .git internals", () => {
    const plain = listWorkspaceFiles(root, {});
    expect(plain.success && plain.entries.some((entry) => entry.path === ".env")).toBe(false);
    const shown = listWorkspaceFiles(root, { includeHidden: true });
    expect(shown.success && shown.entries.some((entry) => entry.path === ".env")).toBe(true);
    expect(shown.success && shown.entries.some((entry) => entry.path.startsWith(".git"))).toBe(
      false
    );
  });

  it("fails closed on escapes and non-directories", () => {
    expect(listWorkspaceFiles(root, { path: "../escape" }).success).toBe(false);
    expect(listWorkspaceFiles(root, { path: "/etc" }).success).toBe(false);
    expect(listWorkspaceFiles(root, { path: "README.md" }).success).toBe(false);
    expect(listWorkspaceFiles(root, { path: "missing-dir" }).success).toBe(false);
  });

  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
    "tells a folder it may not read from an empty one",
    () => {
      const closed = path.join(root, "src", "nested");
      chmodSync(closed, 0o000);
      try {
        expect(listWorkspaceFiles(root, { path: "src/nested" })).toEqual({
          success: false,
          error: "Cannot read folder: src/nested"
        });
        const above = listWorkspaceFiles(root, { path: "src" });
        expect(above.success && above.entries.map((entry) => entry.path)).toEqual([
          "src/nested",
          "src/a.ts"
        ]);
      } finally {
        chmodSync(closed, 0o700);
      }
    }
  );

  it("truncates past the entry cap", () => {
    const flat = path.join(root, "flat");
    mkdirSync(flat);
    for (let i = 0; i < MAX_LIST_ENTRIES + 50; i += 1) {
      writeFileSync(path.join(flat, `f${i}.txt`), "x");
    }
    const result = listWorkspaceFiles(root, { path: "flat", depth: 1 });
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.entries.length).toBeLessThanOrEqual(MAX_LIST_ENTRIES);
    expect(result.truncated).toBe(true);
  }, 30000);
});

describe("readWorkspaceFile", () => {
  it("reads text with metadata", () => {
    const result = readWorkspaceFile(root, "src/a.ts");
    expect(result).toMatchObject({
      success: true,
      path: "src/a.ts",
      content: "const a = 1;\n",
      truncated: false
    });
    if (result.success) expect(result.sizeBytes).toBeGreaterThan(0);
  });

  it("refuses binaries, directories, escapes, and missing files", () => {
    writeFileSync(path.join(root, "bin.dat"), Buffer.from([0x00, 0x01, 0x02, 0x41]));
    expect(readWorkspaceFile(root, "bin.dat").success).toBe(false);
    expect(readWorkspaceFile(root, "src").success).toBe(false);
    expect(readWorkspaceFile(root, "../escape").success).toBe(false);
    expect(readWorkspaceFile(root, "nope.ts").success).toBe(false);
  });

  it("names a missing and a binary file by reason, beside the text", () => {
    writeFileSync(path.join(root, "bin.dat"), Buffer.from([0x00, 0x01]));
    expect(readWorkspaceFile(root, "nope.ts")).toEqual({
      success: false,
      error: "File not found: nope.ts",
      reason: "file_not_found"
    });
    expect(readWorkspaceFile(root, "bin.dat")).toMatchObject({
      success: false,
      error: "Not a text file: bin.dat",
      reason: "not_text_file"
    });
    expect(readWorkspaceFile(root, "src")).not.toHaveProperty("reason");
  });

  it("reads a name that merely starts with two dots, and still refuses a real parent step", () => {
    writeFileSync(path.join(root, "..notes.txt"), "dotted\n");
    const dotted = readWorkspaceFile(root, "..notes.txt");
    expect(dotted).toMatchObject({ success: true, path: "..notes.txt" });
    expect(readWorkspaceFile(root, "..").success).toBe(false);
    expect(readWorkspaceFile(root, "../" + path.basename(root) + "-sibling").success).toBe(false);
  });

  it("enforces the byte cap with size context", () => {
    const big = "x".repeat(DEFAULT_READ_MAX_BYTES + 1);
    writeFileSync(path.join(root, "big.txt"), big);
    const capped = readWorkspaceFile(root, "big.txt");
    expect(capped.success).toBe(false);
    if (!capped.success) expect(capped.sizeBytes).toBe(big.length);
    const raised = readWorkspaceFile(root, "big.txt", DEFAULT_READ_MAX_BYTES + 1);
    expect(raised.success).toBe(true);
  });

  it("returns base64 bytes with a preview mime type on request", () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01]);
    writeFileSync(path.join(root, "logo.png"), png);
    const result = readWorkspaceFile(root, "logo.png", undefined, "base64");
    expect(result).toMatchObject({
      success: true,
      path: "logo.png",
      contentBase64: png.toString("base64"),
      mimeType: "image/png"
    });
    expect(readWorkspaceFile(root, "../escape", undefined, "base64").success).toBe(false);
  });
});

describe("symlinks out of the workspace", () => {
  let outside = "";

  beforeEach(() => {
    outside = makeTempDirSync("mokun-workspace-outside-");
    mkdirSync(path.join(outside, "keys"));
    writeFileSync(path.join(outside, "keys", "id_example"), "PRIVATE EXAMPLE KEY\n");
    writeFileSync(path.join(outside, "notes.txt"), "outside notes\n");
    symlinkSync(path.join(outside, "notes.txt"), path.join(root, "linked-notes.txt"));
    symlinkSync(outside, path.join(root, "linked-dir"));
    symlinkSync(path.join(root, "src", "a.ts"), path.join(root, "inside-link.ts"));
  });

  afterEach(() => {
    rmSync(outside, { recursive: true, force: true });
  });

  it("refuses to read a file symlink that leaves the workspace", () => {
    const result = readWorkspaceFile(root, "linked-notes.txt");
    expect(result.success).toBe(false);
    expect(result).not.toHaveProperty("content");
  });

  it("refuses to read through a directory symlink that leaves the workspace", () => {
    expect(readWorkspaceFile(root, "linked-dir/keys/id_example").success).toBe(false);
    expect(readWorkspaceFile(root, "linked-dir/keys/id_example", undefined, "base64").success).toBe(
      false
    );
  });

  it("refuses to list a directory symlink that leaves the workspace", () => {
    expect(listWorkspaceFiles(root, { path: "linked-dir" }).success).toBe(false);
  });

  it("omits escaping symlinks from listings but keeps in-workspace ones", () => {
    const result = listWorkspaceFiles(root, {});
    expect(result.success).toBe(true);
    if (!result.success) return;
    const paths = result.entries.map((entry) => entry.path);
    expect(paths).not.toContain("linked-dir");
    expect(paths).not.toContain("linked-notes.txt");
    expect(paths.some((entry) => entry.startsWith("linked-dir/"))).toBe(false);
    expect(paths).toContain("inside-link.ts");
  });

  it("still reads a symlink that stays inside the workspace and reports missing files normally", () => {
    expect(readWorkspaceFile(root, "inside-link.ts")).toMatchObject({
      success: true,
      content: "const a = 1;\n"
    });
    expect(readWorkspaceFile(root, "src/missing.ts")).toEqual({
      success: false,
      error: "File not found: src/missing.ts",
      reason: "file_not_found"
    });
  });
});
