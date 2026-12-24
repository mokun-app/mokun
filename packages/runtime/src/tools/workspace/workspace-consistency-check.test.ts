import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { workspaceConsistencyCheck } from "./workspace-consistency-check.js";

interface Report {
  success: boolean;
  checked_files: string[];
  not_judged?: { count: number; files: string[] };
  findings: Array<{ message: string; file: string; detail?: string }>;
}

async function check(files: Record<string, string>, paths?: string[]): Promise<Report> {
  const root = makeTempDirSync("mokun-consistency-");
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(path.join(root, path.dirname(name)), { recursive: true });
    writeFileSync(path.join(root, name), text);
  }
  return JSON.parse(
    await workspaceConsistencyCheck(root, { paths: paths ?? Object.keys(files) })
  ) as Report;
}

describe("named import against the target's exports", () => {
  it("does not read `export` inside a declared name as an export keyword", async () => {
    const report = await check({
      "a.ts": "function exportData(): number { return 1; }\nconst exportsMap = {};\n",
      "b.ts":
        'import { exportData, exportsMap } from "./a";\nconsole.log(exportData, exportsMap);\n'
    });
    const messages = report.findings.map((finding) => finding.message);
    expect(messages).toContain("Named import `exportData` is not exported by a.ts.");
    expect(messages).toContain("Named import `exportsMap` is not exported by a.ts.");
  });

  it("accepts a name that is really exported", async () => {
    const report = await check({
      "a.ts": "export function exportData(): number { return 1; }\nexport const answer = 1;\n",
      "b.ts": 'import { exportData, answer } from "./a";\nconsole.log(exportData, answer);\n'
    });
    expect(report.findings.filter((f) => f.message.startsWith("Named import"))).toEqual([]);
  });
});

describe("a name that is used but not imported", () => {
  const SHAPES = "export const SHAPES = { I: [] };\n";

  it("is reported with the module that exports it, also one outside the checked files", async () => {
    const report = await check(
      {
        "src/shapes.js": SHAPES,
        "src/render.js":
          'import { draw } from "./draw.js";\nexport const cells = (kind) => draw(SHAPES[kind]);\n',
        "src/draw.js": "export const draw = (cells) => cells;\n"
      },
      ["src/render.js"]
    );
    expect(report.findings).toEqual([
      {
        severity: "error",
        file: "src/render.js",
        message: "`SHAPES` is used but not imported; src/shapes.js exports it.",
        detail: "line 2"
      }
    ]);
  });

  it("is not a method, parameter, member, later declarator, caught error or type of the host", async () => {
    const report = await check({
      "src/names.js":
        "export class Render {}\nexport class Title {}\nexport class Row {}\nexport class Failure {}\nexport const Y = 1;\nexport class Wall {}\n",
      "src/app.js": [
        "const x = 1, Y = { Z: x };",
        "class View { Render(a) { return a; } }",
        "export const page = (Row, { Title, wall: Wall }) => Title(Row, Wall, Y.Z, new View().Render(1));",
        "try { page(); } catch (Failure) { page(Failure.message); }",
        "new ResizeObserver(() => {}).observe(new OffscreenCanvas(1, 1));",
        "export const price = Intl.NumberFormat('de').format(BigInt(3));",
        "export const scene = new THREE.Scene();",
        "// SHAPES[0] in a comment, `Render(` in a string",
        ""
      ].join("\n")
    });
    expect(report.findings.filter((finding) => finding.message.includes("not imported"))).toEqual(
      []
    );
  });

  it("says nothing about a script without modules", async () => {
    const report = await check({
      "src/shapes.js": SHAPES,
      "game.js": "var Game = { init() { return SHAPES.I; } };\n"
    });
    expect(report.findings).toEqual([]);
  });
});

describe("third-party files", () => {
  it("are named as not judged, and still answer for what they export", async () => {
    const report = await check({
      "vendor/demo/demo.js":
        "import { gone } from './gone.js';\nexport class Scene { Build( a ) { return OffscreenCanvas(a); } }\n",
      "src/main.js": 'import { Scene, Camera } from "../vendor/demo/demo.js";\nnew Scene(Camera);\n'
    });
    expect(report.checked_files).toEqual(["src/main.js"]);
    expect(report.not_judged).toMatchObject({
      count: 1,
      files: ["vendor/demo/demo.js (vendored)"]
    });
    expect(report.findings.map((finding) => finding.message)).toEqual([
      "Named import `Camera` is not exported by vendor/demo/demo.js."
    ]);
  });
});
