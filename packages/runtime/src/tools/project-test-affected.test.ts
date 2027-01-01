import { chmod, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { followScriptHandoff, resolveProjectTestCommand } from "./project-test-resolve.js";
import { isTestableSourceChange, resolveAffectedTestCommand } from "./project-test-affected.js";
import { binaryOnPath } from "./project-test-binaries.js";

async function fixture(files: Record<string, string>, executables: string[] = []): Promise<string> {
  const root = await makeTempDir("mokun-affected-");
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(root, rel);
    await mkdir(path.dirname(abs), { recursive: true });
    await writeFile(abs, content, "utf8");
  }
  for (const rel of executables) {
    const abs = path.join(root, rel);
    await mkdir(path.dirname(abs), { recursive: true });
    await writeFile(abs, "#!/bin/sh\nexit 0\n", "utf8");
    await chmod(abs, 0o755);
  }
  return root;
}

describe("resolveAffectedTestCommand", () => {
  it("skips when only docs changed", async () => {
    const root = await fixture({ "package.json": JSON.stringify({ scripts: { test: "vitest" } }) });
    await expect(resolveAffectedTestCommand(root, ["README.md", "docs/a.md"])).resolves.toEqual({
      skipped: true,
      skipReason: "no testable source changed",
      notApplicable: true
    });
  });

  it("uses vitest related for a vitest project", async () => {
    const root = await fixture(
      { "package.json": JSON.stringify({ scripts: { test: "vitest run" } }) },
      ["node_modules/.bin/vitest"]
    );
    const resolved = await resolveAffectedTestCommand(root, ["src/a.ts", "README.md"]);
    expect(resolved).toMatchObject({
      label: "vitest-related",
      scope: "affected",
      args: ["related", "--run", "--passWithNoTests", "--exclude=.mokun/**", "src/a.ts"]
    });
  });

  it("reads the runner from the script a test script hands off to", async () => {
    const scripts = { test: "yarn test:app", "test:app": "vitest" };
    const root = await fixture({ "package.json": JSON.stringify({ scripts }), "yarn.lock": "" }, [
      "node_modules/.bin/vitest"
    ]);
    const resolved = await resolveAffectedTestCommand(root, ["packages/a/src/b.tsx"]);
    expect(resolved).toMatchObject({ label: "vitest-related", scope: "affected" });
  });

  it("finds a runner hoisted into an ancestor node_modules", async () => {
    const root = await fixture(
      { "packages/a/package.json": JSON.stringify({ scripts: { test: "vitest run" } }) },
      ["node_modules/.bin/vitest"]
    );
    const resolved = await resolveAffectedTestCommand(path.join(root, "packages/a"), ["src/a.ts"]);
    expect(resolved).toMatchObject({
      command: path.join(root, "node_modules/.bin/vitest"),
      label: "vitest-related"
    });
  });

  it("uses jest --findRelatedTests for a jest project", async () => {
    const root = await fixture({ "package.json": JSON.stringify({ scripts: { test: "jest" } }) }, [
      "node_modules/.bin/jest"
    ]);
    const resolved = await resolveAffectedTestCommand(root, ["lib/b.js"]);
    expect(resolved).toMatchObject({
      label: "jest-related",
      args: ["--findRelatedTests", "lib/b.js", "--passWithNoTests"]
    });
  });

  it("maps a python module to its existing test files", async () => {
    const root = await fixture({
      "pyproject.toml": "[tool.pytest.ini_options]\n",
      "pkg/parser.py": "",
      "tests/test_parser.py": "",
      "pkg/other.py": ""
    });
    const resolved = await resolveAffectedTestCommand(root, ["pkg/parser.py", "pkg/other.py"]);
    if ("skipped" in resolved) {
      // pytest is not installed on this machine — resolution must say so, not guess.
      expect(resolved.skipReason).toMatch(/pytest/);
      return;
    }
    expect(resolved.label).toBe("pytest-related");
    expect(resolved.args.at(-1)).toBe(path.join("tests", "test_parser.py"));
  });

  it("tests a change inside a worktree or module of its own there, not from the workspace", async () => {
    const root = await fixture({
      "go.mod": "module example.com/ferry",
      "src/main.go": "package src",
      "tmp/second/.git": "gitdir: elsewhere",
      "tmp/second/go.mod": "module example.com/ferry",
      "tmp/second/src/main.go": "package src",
      "tools/go.mod": "module example.com/tools",
      "tools/gen/gen.go": "package gen"
    });
    if (!(await binaryOnPath("go"))) return;
    const go = { label: "go-test-packages", scope: "affected" };
    const inWorktree = await resolveAffectedTestCommand(root, ["tmp/second/src/main.go"]);
    expect(inWorktree).toMatchObject({
      ...go,
      args: ["test", "./src"],
      folder: path.join("tmp", "second")
    });
    expect(await resolveAffectedTestCommand(root, ["tools/gen/gen.go"])).toMatchObject({
      ...go,
      args: ["test", "./gen"],
      folder: "tools"
    });
    const both = await resolveAffectedTestCommand(root, ["tmp/second/src/main.go", "src/main.go"]);
    expect(both).toMatchObject({ ...go, args: ["test", "./src"] });
    expect(both).not.toHaveProperty("folder");
  });

  it("runs the whole Go suite when the changed package is gone", async () => {
    const root = await fixture({ "go.mod": "module example.com/ferry", "main.go": "package main" });
    if (!(await binaryOnPath("go"))) return;
    expect(await resolveAffectedTestCommand(root, ["gone/old.go"])).toMatchObject({
      args: ["test", "./..."],
      scope: "full"
    });
  });

  it("classifies testable sources", () => {
    expect(isTestableSourceChange("src/a.tsx")).toBe(true);
    expect(isTestableSourceChange("app/models.py")).toBe(true);
    expect(isTestableSourceChange("README.md")).toBe(false);
    expect(isTestableSourceChange("package-lock.json")).toBe(false);
    expect(isTestableSourceChange("node_modules/x/index.js")).toBe(false);
  });
});

describe("followScriptHandoff", () => {
  it("follows hand-offs of every package manager to the script doing the work", () => {
    const scripts = {
      test: "yarn test:app",
      "test:app": "npm run unit",
      unit: "pnpm run vitest-run",
      "vitest-run": "vitest --run"
    };
    expect(followScriptHandoff(scripts, "test")).toEqual({
      name: "vitest-run",
      body: "vitest --run"
    });
  });

  it("stops at a script that does more than hand off, at a cycle, and at a missing target", () => {
    expect(followScriptHandoff({ test: "yarn lint && yarn unit" }, "test").name).toBe("test");
    expect(followScriptHandoff({ test: "yarn a", a: "yarn test" }, "test").name).toBe("a");
    expect(followScriptHandoff({ test: "yarn absent" }, "test")).toEqual({
      name: "test",
      body: "yarn absent"
    });
  });
});

describe("resolveProjectTestCommand without the project's package manager", () => {
  it("runs the script that does the work through npm when yarn is missing", async () => {
    const scripts = { test: "yarn test:app", "test:app": "vitest" };
    const root = await fixture({ "package.json": JSON.stringify({ scripts }), "yarn.lock": "" }, [
      "node_modules/.bin/vitest"
    ]);
    const resolved = await resolveProjectTestCommand(root, { checkCommands: [] });
    if (await binaryOnPath("yarn")) {
      expect(resolved).toMatchObject({
        command: "yarn",
        args: ["test", "--run", "--passWithNoTests", "--exclude=.mokun/**"]
      });
    } else {
      expect(resolved).toMatchObject({
        command: "npm",
        args: ["run", "test:app", "--", "--run", "--passWithNoTests", "--exclude=.mokun/**"]
      });
    }
  });
});
