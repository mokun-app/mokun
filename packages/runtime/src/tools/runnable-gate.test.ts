import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { runStackRunnableChecks } from "./runnable-gate.js";

function write(root: string, rel: string, text: string): void {
  mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  writeFileSync(path.join(root, rel), text);
}

const reactManifest = JSON.stringify({ name: "web", dependencies: { react: "18.3.1" } });

describe("runStackRunnableChecks dependencies", () => {
  it("expects no node_modules from a package that declares no dependencies, scripts or not", async () => {
    const root = makeTempDirSync("mokun-gate-nodeps-");
    write(
      root,
      "package.json",
      JSON.stringify({ name: "invoice", type: "module", scripts: { test: "node --test" } })
    );
    write(root, "src/invoice.js", "export const total = (net) => net * 1.19;\n");
    const checks = await runStackRunnableChecks(root);
    const deps = checks.find((check) => check.check === "dependencies-installed");
    expect(deps).toMatchObject({ success: true, skipped: true });
  });

  it("still requires node_modules once a dependency is declared", async () => {
    const root = makeTempDirSync("mokun-gate-deps-");
    write(root, "package.json", reactManifest);
    const checks = await runStackRunnableChecks(root);
    const deps = checks.find((check) => check.check === "dependencies-installed");
    expect(deps).toMatchObject({ success: false });
  });
});

describe("runStackRunnableChecks scope", () => {
  it("ignores Swift projects inside a gitignored nested checkout", async () => {
    const root = makeTempDirSync("mokun-gate-nested-");
    execFileSync("git", ["init", "-q"], { cwd: root, stdio: "pipe" });
    write(root, ".gitignore", "refs/\n");
    write(root, "main.py", "print('hi')\n");
    write(root, "refs/tool/Package.swift", "// swift-tools-version: 5.9\n");
    execFileSync("git", ["init", "-q"], { cwd: path.join(root, "refs/tool"), stdio: "pipe" });
    const checks = await runStackRunnableChecks(root);
    expect(checks.map((check) => check.check)).not.toContain("swift-build");
    expect(
      checks.map((check) => check.check).filter((name) => name.startsWith("xcodebuild"))
    ).toEqual([]);
  });

  it("does not demand root entry files when the app lives in a nested package", async () => {
    const root = makeTempDirSync("mokun-gate-monorepo-");
    write(root, "package.json", reactManifest);
    write(root, "apps/web/package.json", reactManifest);
    write(root, "apps/web/src/main.tsx", "export {};\n");
    write(root, "apps/web/src/App.tsx", "export {};\n");
    const checks = await runStackRunnableChecks(root);
    const entry = checks.filter((check) => check.check === "entry-files");
    expect(entry.every((check) => check.success)).toBe(true);
    expect(entry.some((check) => /src\/App\.tsx/.test(check.output))).toBe(false);
  });
});
