import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import {
  findWorkspaceFiles,
  gitChangedFiles,
  isTestFilePath,
  MAX_SCANNED_FILE_BYTES,
  normalizeRelPath,
  readScannableText,
  resolveCandidateScanPaths
} from "./workspace-scan-utils.js";

describe("workspace-scan-utils", () => {
  it("normalizeRelPath converts backslashes to forward slashes", () => {
    expect(normalizeRelPath("src\\foo\\bar.ts")).toBe("src/foo/bar.ts");
    expect(normalizeRelPath("src/foo/bar.ts")).toBe("src/foo/bar.ts");
  });

  it("resolveCandidateScanPaths honors explicit requested paths", async () => {
    const paths = await resolveCandidateScanPaths({
      workspaceRoot: process.cwd(),
      requestedPaths: ["packages/runtime/src/index.ts", "README.md"],
      filePattern: /\.ts$/i,
      maxFiles: 10
    });
    expect(paths.paths).toEqual(["packages/runtime/src/index.ts"]);
  });

  it("resolveCandidateScanPaths caps results at maxFiles", async () => {
    const paths = await resolveCandidateScanPaths({
      workspaceRoot: process.cwd(),
      requestedPaths: ["a.ts", "b.ts", "c.ts"],
      filePattern: /\.ts$/i,
      maxFiles: 2
    });
    expect(paths.paths).toHaveLength(2);
  });

  it("lists tracked, staged and untracked changes with their real (unquoted) names", async () => {
    const root = makeTempDirSync("mokun-scan-git-");
    const git = (...args: string[]) => execFileSync("git", args, { cwd: root, stdio: "pipe" });
    git("init", "-q");
    git("config", "user.email", "dev@example.com");
    git("config", "user.name", "Dev");
    writeFileSync(path.join(root, "tracked file.md"), "one\n");
    writeFileSync(path.join(root, "Grüße.md"), "one\n");
    git("add", "-A");
    git("commit", "-qm", "init");
    writeFileSync(path.join(root, "tracked file.md"), "two\n");
    writeFileSync(path.join(root, "Grüße.md"), "two\n");
    writeFileSync(path.join(root, "neu ä.md"), "new\n");
    expect((await gitChangedFiles(root)).sort()).toEqual(
      ["Grüße.md", "neu ä.md", "tracked file.md"].sort()
    );
  });

  it("keeps requested paths and discovered symlinks inside the workspace", async () => {
    const outside = makeTempDirSync("mokun-scan-outside-");
    const root = makeTempDirSync("mokun-scan-root-");
    writeFileSync(path.join(outside, "secret.ts"), "export const secret = 1;\n");
    writeFileSync(path.join(root, "own.ts"), "export const own = 1;\n");
    symlinkSync(path.join(outside, "secret.ts"), path.join(root, "link.ts"));
    symlinkSync(path.join(root, "own.ts"), path.join(root, "alias.ts"));
    const pattern = /\.ts$/;
    expect(
      await findWorkspaceFiles({ workspaceRoot: root, limit: 10, filePattern: pattern })
    ).toEqual(["alias.ts", "own.ts"]);
    expect(
      await resolveCandidateScanPaths({
        workspaceRoot: root,
        requestedPaths: [
          "own.ts",
          path.relative(root, path.join(outside, "secret.ts")),
          path.join(outside, "secret.ts"),
          path.join(root, "own.ts"),
          "link.ts"
        ],
        filePattern: pattern,
        maxFiles: 10
      })
    ).toEqual({ paths: ["own.ts", path.join(root, "own.ts")], thirdParty: [] });
  });

  it("reads a file only inside the scan size cap", async () => {
    const root = makeTempDirSync("mokun-scan-size-");
    mkdirSync(root, { recursive: true });
    writeFileSync(path.join(root, "small.js"), "ok");
    writeFileSync(path.join(root, "big.js"), "x".repeat(MAX_SCANNED_FILE_BYTES + 1));
    expect(await readScannableText(path.join(root, "small.js"))).toBe("ok");
    expect(await readScannableText(path.join(root, "big.js"))).toBeNull();
    expect(await readScannableText(path.join(root, "missing.js"))).toBeNull();
  });

  it("isTestFilePath reads the filename and directory shape of test files", () => {
    for (const test of [
      "src/a.test.ts",
      "src/a.spec.tsx",
      "pkg/store_test.go",
      "app/test_models.py",
      "app/models_test.py",
      "src/__tests__/a.ts",
      "tests/conftest.py",
      "test/helper.rb",
      "spec/models/user.rb"
    ]) {
      expect(isTestFilePath(test), test).toBe(true);
    }
    for (const source of [
      "src/a.ts",
      "src/latest_models.py",
      "src/contest/a.ts",
      "src/a.test.ts.snap",
      "pkg/store.go"
    ]) {
      expect(isTestFilePath(source), source).toBe(false);
    }
  });
});

describe("findWorkspaceFiles discovery scope", () => {
  const gitInit = (root: string) => {
    const git = (...args: string[]) => execFileSync("git", args, { cwd: root, stdio: "pipe" });
    git("init", "-q");
    return git;
  };

  it("skips gitignored trees and nested repositories in a work tree", () => {
    const root = makeTempDirSync("mokun-scan-ignored-");
    gitInit(root);
    writeFileSync(path.join(root, ".gitignore"), "vendored/\n");
    mkdirSync(path.join(root, "src"));
    writeFileSync(path.join(root, "src", "app.ts"), "export const app = 1;\n");
    mkdirSync(path.join(root, "vendored", "lib", ".git"), { recursive: true });
    writeFileSync(path.join(root, "vendored", "lib", "Package.swift"), "// swift\n");
    mkdirSync(path.join(root, "clone"), { recursive: true });
    execFileSync("git", ["init", "-q"], { cwd: path.join(root, "clone"), stdio: "pipe" });
    writeFileSync(path.join(root, "clone", "other.ts"), "export const other = 1;\n");
    return findWorkspaceFiles({
      workspaceRoot: root,
      limit: 50,
      filePattern: /\.(?:ts|swift)$/
    }).then((files) => expect(files).toEqual(["src/app.ts"]));
  });

  it("never enters a directory with its own .git when the root is not a work tree", async () => {
    const root = makeTempDirSync("mokun-scan-plain-");
    mkdirSync(path.join(root, "pkg"));
    writeFileSync(path.join(root, "pkg", "main.py"), "x = 1\n");
    mkdirSync(path.join(root, "checkout", ".git"), { recursive: true });
    writeFileSync(path.join(root, "checkout", "Package.swift"), "// swift\n");
    expect(
      await findWorkspaceFiles({ workspaceRoot: root, limit: 50, filePattern: /\.(?:py|swift)$/ })
    ).toEqual(["pkg/main.py"]);
  });

  it("findWorkspaceFiles with maxDepth lists shallow files first and drops deeper ones", async () => {
    const root = makeTempDirSync("mokun-scan-depth-");
    const deep = path.join(root, "a", "b", "c");
    mkdirSync(deep, { recursive: true });
    writeFileSync(path.join(deep, "deep.md"), "x\n");
    writeFileSync(path.join(root, "a", "b", "mid.md"), "x\n");
    writeFileSync(path.join(root, "a", "near.md"), "x\n");
    writeFileSync(path.join(root, "top.md"), "x\n");
    const git = (...args: string[]) => execFileSync("git", args, { cwd: root, stdio: "pipe" });
    git("init", "-q");
    git("add", "-A");
    for (const tracked of [true, false]) {
      if (!tracked) rmSync(path.join(root, ".git"), { recursive: true, force: true });
      expect(
        await findWorkspaceFiles({ workspaceRoot: root, limit: 10, maxDepth: 2, filePattern: /./ })
      ).toEqual(["top.md", "a/near.md", "a/b/mid.md"]);
    }
  });
});
