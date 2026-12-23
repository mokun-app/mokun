import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";
import { findNodeModulesRoot, runEcosystemRunnableChecks } from "./ecosystem-runnable-checks.js";

const spawnReadPaths = vi.hoisted(() => [] as string[][]);
/** Answers for `runCommand` by first argument after the target, instead of a real tool. */
const scripted = vi.hoisted(() => ({
  run: null as ((args: string[]) => { code: number; stdout: string; stderr: string }) | null
}));

vi.mock("./run-command.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("./run-command.js")>();
  return {
    ...original,
    runCommand: (
      ...args: Parameters<typeof original.runCommand>
    ): ReturnType<typeof original.runCommand> =>
      scripted.run ? Promise.resolve(scripted.run(args[1])) : original.runCommand(...args),
    runCommandDetailed: (
      ...args: Parameters<typeof original.runCommandDetailed>
    ): ReturnType<typeof original.runCommandDetailed> => {
      spawnReadPaths.push(args[4] ?? []);
      return original.runCommandDetailed(...args);
    }
  };
});

function writeSchema(root: string): void {
  mkdirSync(path.join(root, "prisma"), { recursive: true });
  writeFileSync(path.join(root, "prisma", "schema.prisma"), "model User { id Int @id }\n");
}

function writeLocalBin(modulesRoot: string, exitCode: number): void {
  const bin = path.join(modulesRoot, "node_modules", ".bin");
  mkdirSync(bin, { recursive: true });
  const script = path.join(bin, "prisma");
  writeFileSync(script, `#!/bin/sh\necho "schema checked"\nexit ${exitCode}\n`);
  chmodSync(script, 0o755);
}

describe("schema validator checks", () => {
  it("runs the package-local validator found under the dependency boundary", async () => {
    const boundary = makeTempDirSync("mokun-eco-schema-");
    const project = path.join(boundary, "apps", "web");
    writeSchema(project);
    writeLocalBin(boundary, 0);
    expect(findNodeModulesRoot(project, boundary)).toBe(boundary);
    spawnReadPaths.length = 0;
    const checks = await runEcosystemRunnableChecks(project, boundary);
    expect(checks).toEqual([
      expect.objectContaining({ check: "prisma-validate", success: true, output: "schema checked" })
    ]);
    // The sandbox hides host paths outside the project (Linux: private /tmp);
    // the dependency root above it must be handed over read-only.
    expect(spawnReadPaths).toEqual([[path.join(boundary, "node_modules")]]);
  });

  it("needs no extra read path when node_modules sits in the project itself", async () => {
    const project = makeTempDirSync("mokun-eco-schema-own-");
    writeSchema(project);
    writeLocalBin(project, 0);
    spawnReadPaths.length = 0;
    await runEcosystemRunnableChecks(project);
    expect(spawnReadPaths).toEqual([[]]);
  });

  it("reports a failing validator and stays silent without the schema file", async () => {
    const failing = makeTempDirSync("mokun-eco-schema-fail-");
    writeSchema(failing);
    writeLocalBin(failing, 1);
    const checks = await runEcosystemRunnableChecks(failing);
    expect(checks.map((c) => [c.check, c.success])).toEqual([["prisma-validate", false]]);

    const plain = makeTempDirSync("mokun-eco-schema-none-");
    expect(await runEcosystemRunnableChecks(plain)).toEqual([]);
  });
});

describe("checks that have nothing to run or cannot run", () => {
  it("does not run a Rails test for a project that only has a Gemfile", async () => {
    const root = makeTempDirSync("mokun-eco-gem-");
    writeFileSync(path.join(root, "Gemfile"), 'source "https://rubygems.org"\n');
    expect(await runEcosystemRunnableChecks(root)).toEqual([]);
  });

  it("reports xcodebuild without a full Xcode as not run, not as a broken project", async () => {
    const root = makeTempDirSync("mokun-eco-xcode-");
    mkdirSync(path.join(root, "Demo.xcodeproj"));
    scripted.run = () => ({ code: 1, stdout: "", stderr: "tool 'xcodebuild' requires Xcode" });
    const stubbed = await runEcosystemRunnableChecks(root);
    scripted.run = (args) =>
      args[0] === "-version"
        ? { code: 0, stdout: "Xcode 99.0", stderr: "" }
        : { code: 74, stdout: "", stderr: "project is damaged" };
    const damaged = await runEcosystemRunnableChecks(root);
    scripted.run = null;
    expect(stubbed).toMatchObject([{ success: true, skipped: true, unavailable: true }]);
    expect(damaged).toMatchObject([{ success: false }]);
  });
});
