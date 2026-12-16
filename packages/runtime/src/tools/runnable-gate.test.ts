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
    write(root, "src/app.jsx", 'import { useState } from "react";\nexport const App = useState;\n');
    const checks = await runStackRunnableChecks(root);
    const deps = checks.find((check) => check.check === "dependencies-installed");
    expect(deps).toMatchObject({ success: false });
  });

  const PAGE = `<!doctype html><script type="importmap">
{ "imports": { "demo-3d": "./vendor/demo-3d/demo.module.js", "demo-3d/addons/": "./vendor/demo-3d/addons/" } }
</script><script type="module" src="src/main.js"></script>`;
  const vendored = (over: Record<string, string> = {}): Record<string, string> => ({
    "package.json": JSON.stringify({
      name: "viewer",
      scripts: { start: "node server.js", test: 'echo "Error: no test specified" && exit 1' },
      dependencies: { "demo-3d": "0.1.0", "@demo/fonts": "2.0.0" }
    }),
    "index.html": PAGE,
    "src/main.js": 'import { Scene } from "demo-3d";\nnew Scene();\n',
    "vendor/demo-3d/demo.module.js": 'import "@demo/fonts";\nexport class Scene {}\n',
    ...over
  });
  const gateOf = async (files: Record<string, string>) => {
    const root = makeTempDirSync("mokun-gate-vendored-");
    for (const [rel, text] of Object.entries(files)) write(root, rel, text);
    const checks = await runStackRunnableChecks(root);
    return checks.find((check) => check.check === "dependencies-installed");
  };

  it("needs none when the page loads its libraries from a vendored copy", async () => {
    expect(await gateOf(vendored())).toMatchObject({ success: true, skipped: true });
  });

  it.each([
    ["a source loads one by name", { "src/font.js": "import '@demo/fonts/latin.css';\n" }],
    [
      "the import map is gone",
      { "index.html": "<!doctype html><script src='src/main.js'></script>" }
    ],
    [
      "a page points into node_modules",
      { "old.html": '<script src="node_modules/a/b.js"></script>' }
    ],
    ["the project is compiled", { "tsconfig.json": "{}" }],
    [
      "a script runs a package's program",
      {
        "package.json": JSON.stringify({
          scripts: { build: "demo-bundler-cli build" },
          dependencies: { "demo-bundler-cli": "1.0.0" }
        })
      }
    ]
  ])("needs them when %s", async (_why, over) => {
    expect(await gateOf(vendored(over))).toMatchObject({ success: false });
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
