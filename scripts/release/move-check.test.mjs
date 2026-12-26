import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";

import {
  checkMoves,
  danglingMockPaths,
  isPureMove,
  mentionsOf,
  packageRelativeStem
} from "./move-check.mjs";

function write(dir, rel, text) {
  mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
  writeFileSync(path.join(dir, rel), text);
}

function git(dir, ...args) {
  execFileSync(
    "git",
    [
      "-c",
      "user.name=Test",
      "-c",
      "user.email=test@example.com",
      "-c",
      "commit.gpgsign=false",
      ...args
    ],
    { cwd: dir, stdio: "pipe" }
  );
}

describe("isPureMove", () => {
  const before = [
    'import { readLedger } from "./ledger.js";',
    'import type { Row } from "../types/row.js";',
    'export { total } from "./total.js";',
    'export type Cell = import("./cell.js").Cell;',
    "",
    "export async function load(): Promise<Row[]> {",
    '  const { parse } = await import("./parse.js");',
    "  return parse(readLedger());",
    "}"
  ].join("\n");

  it("accepts changed module paths, re-wrapped imports and reordered imports", () => {
    const after = [
      'import type { Row } from "../../types/row.js";',
      "import {",
      "  readLedger",
      '} from "../accounting/ledger/ledger.js";',
      'export { total } from "../accounting/total.js";',
      'export type Cell = import("../accounting/cell.js").Cell;',
      "",
      "export async function load(): Promise<Row[]> {",
      '  const { parse } = await import("../accounting/parse.js");',
      "  return parse(readLedger());",
      "}"
    ].join("\n");
    expect(isPureMove(before, after, "load.ts")).toBe(true);
  });

  it("rejects a changed body, a changed import name and a dropped import", () => {
    expect(isPureMove(before, before.replace("parse(readLedger())", "parse([])"), "load.ts")).toBe(
      false
    );
    expect(isPureMove(before, before.replace("{ readLedger }", "{ readBook }"), "load.ts")).toBe(
      false
    );
    expect(isPureMove(before, before.replace(/^export \{ total \}.*\n/m, ""), "load.ts")).toBe(
      false
    );
  });

  it("does not read a path inside an ordinary string as a module path", () => {
    const a = 'export const hint = "./ledger.js";';
    expect(isPureMove(a, 'export const hint = "../ledger.js";', "hint.ts")).toBe(false);
  });

  it("compares other files byte for byte", () => {
    expect(isPureMove("a: 1\n", "a: 1\n", "data.yaml")).toBe(true);
    expect(isPureMove("a: 1\n", "a: 2\n", "data.yaml")).toBe(false);
  });
});

describe("mentionsOf", () => {
  it("finds a path as a whole run of segments only", () => {
    const text = [
      'const owner = "utils/ledger.ts";',
      "see `packages/runtime/src/utils/ledger.ts`",
      'import x from "../my-utils/ledger.js";',
      'import y from "../utils/ledger-rows.js";',
      'import z from "../utils/ledger/rows.js";'
    ].join("\n");
    expect(mentionsOf("utils/ledger", text)).toEqual([1, 2]);
  });

  it("reads a new name that only extends the old one as the new path", () => {
    const text = [
      'import a from "../utils/ledger.generated.js";',
      'import b from "../utils/ledger.js";'
    ].join("\n");
    expect(mentionsOf("utils/ledger", text, "utils/ledger.generated")).toEqual([2]);
  });

  it("names a moved file by its path inside the package", () => {
    expect(packageRelativeStem("packages/runtime/src/utils/ledger.ts")).toBe("utils/ledger");
    expect(packageRelativeStem("apps/tauri-gui/src/app/pane.tsx")).toBe("app/pane");
    expect(packageRelativeStem("docs/Code-Map.md")).toBe("docs/Code-Map");
  });
});

describe("danglingMockPaths", () => {
  it("reports a mocked path with no module behind it", () => {
    const dir = makeTempDirSync("move-check-mock-");
    write(dir, "src/ledger.ts", "export const rows = [];");
    write(dir, "src/book/index.ts", "export const book = 1;");
    const test = path.join(dir, "src/ledger.test.ts");
    const text = [
      'import { vi } from "vitest";',
      'vi.mock("./ledger.js");',
      'vi.mock("./book");',
      'vi.mock("node:fs");',
      'vi.mock("./gone.js", () => ({}));',
      'const real = await vi.importActual("../moved/ledger.js");'
    ].join("\n");
    write(dir, "src/ledger.test.ts", text);
    expect(danglingMockPaths(test, text)).toEqual([
      { specifier: "./gone.js", line: 5 },
      { specifier: "../moved/ledger.js", line: 6 }
    ]);
  });
});

const ledger = (specifier) =>
  [
    `import { sum } from "${specifier}";`,
    "export const total = (rows: number[]) => sum(rows);",
    "export const count = (rows: number[]) => rows.length;",
    "export const mean = (rows: number[]) => total(rows) / count(rows);",
    "export const empty = (rows: number[]) => count(rows) === 0;",
    ""
  ].join("\n");

describe("checkMoves", () => {
  it("passes a clean move and names an edited move and a stale path", () => {
    const dir = makeTempDirSync("move-check-repo-");
    git(dir, "init", "-q");
    write(dir, "packages/app/src/utils/ledger.ts", ledger("./sum.js"));
    write(
      dir,
      "packages/app/src/utils/sum.ts",
      "export const sum = (rows: number[]) => rows.reduce((a, b) => a + b, 0);\n"
    );
    write(dir, "docs/map.md", "The ledger lives in `utils/ledger.ts`.\n");
    git(dir, "add", ".");
    git(dir, "commit", "-q", "-m", "seed");

    mkdirSync(path.join(dir, "packages/app/src/accounting"), { recursive: true });
    git(dir, "mv", "packages/app/src/utils/ledger.ts", "packages/app/src/accounting/ledger.ts");
    write(dir, "packages/app/src/accounting/ledger.ts", ledger("../utils/sum.js"));
    git(dir, "add", ".");
    const first = checkMoves("HEAD", dir);
    expect(first.renames).toEqual([
      { from: "packages/app/src/utils/ledger.ts", to: "packages/app/src/accounting/ledger.ts" }
    ]);
    expect(first.edited).toEqual([]);
    expect(first.mentions).toEqual([{ needle: "utils/ledger", file: "docs/map.md", lines: [1] }]);

    write(dir, "docs/map.md", "The ledger lives in `accounting/ledger.ts`.\n");
    write(
      dir,
      "packages/app/src/accounting/ledger.ts",
      ledger("../utils/sum.js").replace("rows.length", "rows.length + 0")
    );
    git(dir, "add", ".");
    const second = checkMoves("HEAD", dir);
    expect(second.mentions).toEqual([]);
    expect(second.edited).toEqual([
      "packages/app/src/utils/ledger.ts -> packages/app/src/accounting/ledger.ts"
    ]);
    expect(second.removed).toEqual([]);

    write(dir, "packages/app/src/accounting/ledger.ts", "export const total = () => 0;\n");
    git(dir, "add", ".");
    const third = checkMoves("HEAD", dir);
    expect(third.renames).toEqual([]);
    expect(third.removed).toEqual(["packages/app/src/utils/ledger.ts"]);
  });
});
