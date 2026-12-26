import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { committableFiles } from "./committable-files.mjs";
import { isBuildScript, isRuntimeSourceLoad } from "./release/script-runtime-imports.mjs";
import { allNodes, parseSource } from "./release/source-ast.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");

const loaders = committableFiles(ROOT)
  .filter(isBuildScript)
  .filter((file) =>
    allNodes(parseSource(readFileSync(path.join(ROOT, file), "utf8"), file)).some(
      isRuntimeSourceLoad
    )
  );

describe("scripts that load runtime source, under plain Node", () => {
  // Vitest maps the runtime's `.js` specifiers itself, so only a child process shows a module
  // that Node cannot resolve anywhere in a script's import graph.
  it("resolve their whole import graph", () => {
    expect(loaders).toContain("scripts/design-pack-css.mjs");
    const program = "for (const url of process.argv.slice(1)) await import(url);";
    const urls = loaders.map((file) => pathToFileURL(path.join(ROOT, file)).href);
    const run = spawnSync(process.execPath, ["--input-type=module", "-e", program, ...urls], {
      cwd: ROOT,
      encoding: "utf8"
    });
    expect(run.status, run.stderr).toBe(0);
  });
});
