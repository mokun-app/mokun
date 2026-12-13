import { readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  applySymbolReplacements,
  getFileSkeletonAst,
  getSymbolBlock,
  getSymbolRange,
  resetLanguageParserCacheForTests
} from "./index.js";
import { renameOccurrences } from "./symbol-edit.js";
import { makeTempDir } from "@mokun/core/test-support";

const FIXTURE = `
export function greet(name: string): string {
  return "Hello, " + name;
}

export class Greeter {
  greet(name: string): string {
    return greet(name);
  }
}
`.trim();

describe("symbol editing", () => {
  let tmpDir: string;
  let filePath: string;

  beforeAll(async () => {
    tmpDir = await makeTempDir("mokun-symbol-test-");
    filePath = path.join(tmpDir, "sample.ts");
    await writeFile(filePath, FIXTURE, "utf8");
  });

  afterAll(async () => {
    resetLanguageParserCacheForTests();
    await rm(tmpDir, { recursive: true, force: true });
  });

  it("extracts AST skeleton with definition lines", async () => {
    const skeleton = await getFileSkeletonAst(filePath);
    expect(skeleton).toBeTruthy();
    expect(skeleton).toContain("function greet");
    expect(skeleton).toContain("class Greeter");
  });

  it("reads a symbol block by name", async () => {
    const block = await getSymbolBlock(filePath, "greet", "function");
    expect(block).toContain("export function greet");
    expect(block).toContain('return "Hello, " + name');
  });

  it("reads nested class method via dotted symbol", async () => {
    const block = await getSymbolBlock(filePath, "Greeter.greet", "method");
    expect(block).toContain("greet(name: string)");
  });

  it("returns symbol byte range for replacement", async () => {
    const range = await getSymbolRange(filePath, "greet", "function");
    expect(range).toBeTruthy();
    const content = await readFile(filePath, "utf8");
    expect(content.slice(range!.startIndex, range!.endIndex)).toContain("export function greet");
  });

  it("replaces a symbol in place", async () => {
    const rel = "sample.ts";
    const results = await applySymbolReplacements(
      tmpDir,
      [
        {
          path: rel,
          symbol: "greet",
          type: "function",
          text: "export function greet(name: string): string {\n  return `Hi ${name}`;\n}"
        }
      ],
      (p) => path.resolve(tmpDir, p)
    );
    expect(results.every((r) => r.success)).toBe(true);
    const updated = await readFile(filePath, "utf8");
    expect(updated).toContain("return `Hi ${name}`");
    expect(updated).not.toContain('"Hello, " + name');
  });

  it("replaces a function inside HTML inline script via the read/write shared fallback", async () => {
    const htmlPath = path.join(tmpDir, "index.html");
    await writeFile(
      htmlPath,
      "<script>\nfunction toggle(id,fn){fn(true)}\ntoggle('x',()=>{});\n</script>\n",
      "utf8"
    );
    const results = await applySymbolReplacements(
      tmpDir,
      [
        {
          path: "index.html",
          symbol: "toggle",
          type: "function",
          text: "function toggle(id,fn){fn(false)}"
        }
      ],
      (p) => path.resolve(tmpDir, p)
    );
    expect(results).toEqual([expect.objectContaining({ path: "index.html", success: true })]);
    const updated = await readFile(htmlPath, "utf8");
    expect(updated).toContain("function toggle(id,fn){fn(false)}");
    expect(updated).not.toContain("fn(true)");
  });
});

describe("javascript symbol lookup", () => {
  let tmpDir: string;

  beforeAll(async () => {
    tmpDir = await makeTempDir("mokun-symbol-test-");
  });

  afterAll(async () => {
    resetLanguageParserCacheForTests();
    await rm(tmpDir, { recursive: true, force: true });
  });

  it("reads a one-line function draw() without throwing on the JS tags query", async () => {
    const jsPath = path.join(tmpDir, "main.js");
    await writeFile(
      jsPath,
      "const TAU = Math.PI * 2;\nfunction draw(){ctx.ellipse(0,0,1,1,0,0,TAU)}\n",
      "utf8"
    );
    await expect(getSymbolBlock(jsPath, "draw", "function")).resolves.toContain("function draw()");
  });

  it("reads an arrow function assigned to const", async () => {
    const jsPath = path.join(tmpDir, "arrows.js");
    await writeFile(jsPath, "export const fitCanvas = () => { return 1; };\n", "utf8");
    const block = await getSymbolBlock(jsPath, "fitCanvas", "function");
    expect(block).toContain("fitCanvas");
    expect(block).toContain("return 1");
  });

  it("reads a class method", async () => {
    const jsPath = path.join(tmpDir, "widget.js");
    await writeFile(
      jsPath,
      "class Widget {\n  render(ctx) {\n    ctx.fillRect(0, 0, 1, 1);\n  }\n}\n",
      "utf8"
    );
    const block = await getSymbolBlock(jsPath, "Widget.render", "method");
    expect(block).toContain("render(ctx)");
    expect(block).toContain("fillRect");
  });
});

describe("renameOccurrences", () => {
  it("renames a place the index lists twice only once", () => {
    const source = "/** Größe */\nexport function brutto19(netto) {}\nbrutto19(1);\n";
    const out = renameOccurrences(
      source,
      [
        { startLine: 1, startColumn: 16 },
        { startLine: 1, startColumn: 16 },
        { startLine: 2, startColumn: 0 }
      ],
      "brutto19",
      "bruttoRegulaer"
    );
    expect(out).toEqual({
      content: "/** Größe */\nexport function bruttoRegulaer(netto) {}\nbruttoRegulaer(1);\n",
      applied: 2
    });
  });

  it("finds the identifier where its column lags, skips a line without it, keeps CRLF", () => {
    const source = "const a = 1;\r\nconst äöü = total + subtotal;\r\nnothing here\r\n";
    const out = renameOccurrences(
      source,
      [
        { startLine: 1, startColumn: 25 },
        { startLine: 2, startColumn: 0 }
      ],
      "total",
      "sum"
    );
    expect(out).toEqual({
      content: "const a = 1;\r\nconst äöü = sum + subtotal;\r\nnothing here\r\n",
      applied: 1
    });
  });
});

describe("replacement safety", () => {
  let dir: string;
  const resolveIn = (p: string) => path.resolve(dir, p);

  beforeAll(async () => {
    dir = await makeTempDir("mokun-symbol-safety-");
  });

  afterAll(async () => {
    resetLanguageParserCacheForTests();
    await rm(dir, { recursive: true, force: true });
  });

  it("rejects a class and its own method in one call and writes nothing", async () => {
    const source = "export class Box {\n  open() {\n    return 1;\n  }\n}\n";
    await writeFile(path.join(dir, "box.ts"), source, "utf8");
    const results = await applySymbolReplacements(
      dir,
      [
        { path: "box.ts", symbol: "Box", type: "class", text: "export class Box {}" },
        { path: "box.ts", symbol: "Box.open", type: "method", text: "open() { return 2; }" }
      ],
      resolveIn
    );
    expect(results).toEqual([
      expect.objectContaining({ path: "box.ts", success: false, message: expect.any(String) })
    ]);
    expect(results[0]!.message).toContain("overlap");
    await expect(readFile(path.join(dir, "box.ts"), "utf8")).resolves.toBe(source);
  });

  it("rejects the same symbol twice", async () => {
    const source = "export function twice() {\n  return 1;\n}\n";
    await writeFile(path.join(dir, "twice.ts"), source, "utf8");
    const entry = {
      path: "twice.ts",
      symbol: "twice",
      type: "function",
      text: "function twice() {}"
    };
    const results = await applySymbolReplacements(dir, [entry, { ...entry }], resolveIn);
    expect(results.every((r) => !r.success)).toBe(true);
    await expect(readFile(path.join(dir, "twice.ts"), "utf8")).resolves.toBe(source);
  });

  it("writes nothing to any file when one file has conflicting replacements", async () => {
    const clean = "export function fine() {\n  return 1;\n}\n";
    await writeFile(path.join(dir, "fine.ts"), clean, "utf8");
    await writeFile(path.join(dir, "dup.ts"), "export function dup() {\n  return 1;\n}\n", "utf8");
    const dup = { path: "dup.ts", symbol: "dup", type: "function", text: "function dup() {}" };
    const results = await applySymbolReplacements(
      dir,
      [{ path: "fine.ts", symbol: "fine", type: "function", text: "function fine() {}" }, dup, dup],
      resolveIn
    );
    expect(results.every((r) => !r.success)).toBe(true);
    await expect(readFile(path.join(dir, "fine.ts"), "utf8")).resolves.toBe(clean);
  });

  it("keeps CRLF files CRLF when the replacement text uses LF", async () => {
    await writeFile(
      path.join(dir, "crlf.ts"),
      "export function a() {\r\n  return 1;\r\n}\r\n\r\nexport function b() {\r\n  return 2;\r\n}\r\n",
      "utf8"
    );
    const results = await applySymbolReplacements(
      dir,
      [
        {
          path: "crlf.ts",
          symbol: "a",
          type: "function",
          text: "export function a() {\n  return 3;\n}"
        }
      ],
      resolveIn
    );
    expect(results.every((r) => r.success)).toBe(true);
    const after = await readFile(path.join(dir, "crlf.ts"), "utf8");
    expect(after.replace(/\r\n/g, "")).not.toContain("\n");
    expect(after).toContain("return 3;");
  });

  it("does not absorb an unrelated header or trailing comment into the symbol range", async () => {
    await writeFile(
      path.join(dir, "head.ts"),
      "// Copyright header\n\nexport function first() {}\n",
      "utf8"
    );
    await applySymbolReplacements(
      dir,
      [
        {
          path: "head.ts",
          symbol: "first",
          type: "function",
          text: "export function first() { return 1; }"
        }
      ],
      resolveIn
    );
    await expect(readFile(path.join(dir, "head.ts"), "utf8")).resolves.toContain(
      "// Copyright header"
    );

    await writeFile(
      path.join(dir, "trail.ts"),
      "const a = 1; // trailing a\nfunction second() {}\n",
      "utf8"
    );
    await applySymbolReplacements(
      dir,
      [
        {
          path: "trail.ts",
          symbol: "second",
          type: "function",
          text: "function second() { return 2; }"
        }
      ],
      resolveIn
    );
    await expect(readFile(path.join(dir, "trail.ts"), "utf8")).resolves.toContain("// trailing a");
  });

  it("still takes a doc comment directly above the symbol", async () => {
    await writeFile(path.join(dir, "doc.ts"), "/** Adds. */\nexport function add() {}\n", "utf8");
    const range = await getSymbolRange(path.join(dir, "doc.ts"), "add", "function");
    expect(range?.startIndex).toBe(0);
  });
});
