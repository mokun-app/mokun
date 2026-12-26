import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";
import { recordStartupFiles, STARTUP_FILES_NAME } from "./record-startup-files.mjs";

function write(root, relative, text) {
  const file = path.join(root, ...relative.split("/"));
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}

describe("recordStartupFiles", () => {
  it("lists the files the entry's static import graph loads, and nothing it never reaches", () => {
    const runtime = makeTempDirSync("startup-files-");
    write(runtime, "host-dist/bin.js", 'import "./commands.js";\nimport "garden-kit";\n');
    write(runtime, "host-dist/commands.js", "export const commands = [];\n");
    write(runtime, "host-dist/unused.js", "export const unused = true;\n");
    write(
      runtime,
      "node_modules/garden-kit/package.json",
      JSON.stringify({ name: "garden-kit", type: "module", exports: "./index.js" })
    );
    write(runtime, "node_modules/garden-kit/index.js", "export const kit = 1;\n");

    const files = recordStartupFiles({ runtimeDir: runtime, nodeExecutable: process.execPath });

    expect(files).toEqual(
      expect.arrayContaining([
        "host-dist/bin.js",
        "host-dist/commands.js",
        "node_modules/garden-kit/index.js"
      ])
    );
    expect(files).not.toContain("host-dist/unused.js");
    expect(files.every((file) => !file.includes("\\") && !file.startsWith(".."))).toBe(true);
    expect(readFileSync(path.join(runtime, STARTUP_FILES_NAME), "utf8")).toContain(
      "host-dist/commands.js"
    );
  });
});
