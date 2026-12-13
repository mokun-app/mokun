import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { runStackRunnableChecks } from "./runnable-gate.js";
import { scopeProjectRoots } from "./project-scope.js";

function write(root: string, rel: string, text: string): void {
  mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  writeFileSync(path.join(root, rel), text);
}

function json(value: unknown): string {
  return JSON.stringify(value);
}

/** A yarn-workspaces monorepo: two linked members and a demo that depends on neither. */
function monorepo(): string {
  const root = makeTempDirSync("mokun-scope-yarn-");
  write(
    root,
    "package.json",
    json({ name: "mono", private: true, workspaces: ["packages/*", "examples/*"] })
  );
  write(root, "packages/a/package.json", json({ name: "@mono/a", version: "1.0.0" }));
  write(root, "packages/a/src/index.ts", "export const a = 1;\n");
  write(
    root,
    "packages/b/package.json",
    json({ name: "@mono/b", peerDependencies: { "@mono/a": "*" } })
  );
  write(
    root,
    "packages/c/package.json",
    json({ name: "@mono/c", devDependencies: { "@mono/b": "*" } })
  );
  write(
    root,
    "examples/demo/package.json",
    json({ name: "demo", dependencies: { react: "18.3.1", "react-dom": "18.3.1" } })
  );
  return root;
}

describe("scopeProjectRoots", () => {
  it("takes the nearest manifest and the members depending on it, transitively", async () => {
    const root = monorepo();
    const candidates = ["", "packages/a", "packages/b", "packages/c", "examples/demo"].map((rel) =>
      path.join(root, rel)
    );
    const scoped = await scopeProjectRoots(root, candidates, ["packages/a/src/index.ts"]);
    expect(scoped?.map((dir) => path.relative(root, dir)).sort()).toEqual([
      "packages/a",
      "packages/b",
      "packages/c"
    ]);
  });

  it("reads Go and Cargo requirements and leaves other manifests to the nearest one", async () => {
    const root = makeTempDirSync("mokun-scope-poly-");
    write(root, "lib/go.mod", "module example.test/lib\n\ngo 1.22\n");
    write(
      root,
      "svc/go.mod",
      "module example.test/svc\n\nrequire (\n\texample.test/lib v1.0.0 // indirect\n)\n"
    );
    write(root, "tool/go.mod", "module example.test/tool\n\nrequire example.test/other v1.0.0\n");
    write(root, "core/Cargo.toml", '[package]\nname = "core-kit"\n');
    write(
      root,
      "app/Cargo.toml",
      '[package]\nname = "app"\n\n[dependencies]\ncore-kit = { path = "../core" }\n'
    );
    write(root, "solo/Cargo.toml", '[package]\nname = "solo"\n\n[dependencies]\nserde = "1"\n');
    const all = ["lib", "svc", "tool", "core", "app", "solo"].map((rel) => path.join(root, rel));
    const rels = async (file: string): Promise<string[]> =>
      ((await scopeProjectRoots(root, all, [file])) ?? [])
        .map((dir) => path.relative(root, dir))
        .sort();
    expect(await rels("lib/x.go")).toEqual(["lib", "svc"]);
    expect(await rels("core/src/lib.rs")).toEqual(["app", "core"]);
  });

  it("keeps every candidate when no changed path is inside the workspace", async () => {
    const root = monorepo();
    expect(await scopeProjectRoots(root, [root], ["/elsewhere/file.ts"])).toBeNull();
  });
});

describe("runStackRunnableChecks with changed paths", () => {
  const react = json({ name: "demo", dependencies: { react: "18.3.1" } });

  it("runs per-project checks for a member the change does not concern only when unscoped", async () => {
    const root = monorepo();
    write(root, "examples/demo/package.json", react);
    const scoped = await runStackRunnableChecks(root, ["packages/a/src/index.ts"]);
    expect(scoped.some((check) => check.check === "entry-files")).toBe(false);
    const unscoped = await runStackRunnableChecks(root);
    expect(unscoped.some((check) => check.check === "entry-files")).toBe(true);
  });

  it("still checks a member that depends on the changed package", async () => {
    const root = monorepo();
    write(
      root,
      "packages/b/package.json",
      json({ name: "@mono/b", dependencies: { react: "18.3.1", "@mono/a": "*" } })
    );
    const scoped = await runStackRunnableChecks(root, ["packages/a/src/index.ts"]);
    expect(scoped.some((check) => check.check === "entry-files")).toBe(true);
  });
});
