import { writeFile } from "node:fs/promises";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";
import {
  applySymbolReplacements,
  getSymbolRange,
  resetLanguageParserCacheForTests
} from "./index.js";

describe("symbol language coverage", () => {
  let tmpDir: string;

  beforeAll(async () => {
    tmpDir = await makeTempDir("mokun-symbol-lang-");
  });

  afterAll(() => {
    resetLanguageParserCacheForTests();
  });

  async function writeFixture(name: string, content: string): Promise<string> {
    const filePath = path.join(tmpDir, name);
    await writeFile(filePath, content, "utf8");
    return filePath;
  }

  it("accepts struct/record/protocol type filters across languages", async () => {
    const swift = await writeFixture(
      "App.swift",
      `struct ContentView: View {\n  var body: some View { Text("x") }\n}\n`
    );
    const rust = await writeFixture("main.rs", "struct Point { x: i32 }\n");
    const csharp = await writeFixture("main.cs", "struct Vec2 { public int X; }\n");
    const cpp = await writeFixture("main.cpp", "struct Point { int x; };\n");
    const java = await writeFixture("Main.java", "public record User(String name) {}\n");

    await expect(getSymbolRange(swift, "ContentView", "struct")).resolves.toBeTruthy();
    await expect(getSymbolRange(rust, "Point", "struct")).resolves.toBeTruthy();
    await expect(getSymbolRange(csharp, "Vec2", "struct")).resolves.toBeTruthy();
    await expect(getSymbolRange(cpp, "Point", "struct")).resolves.toBeTruthy();
    await expect(getSymbolRange(java, "User", "record")).resolves.toBeTruthy();
  });

  it("resolves Swift computed members when type filter says method", async () => {
    const swift = await writeFixture(
      "View.swift",
      `struct ContentView: View {\n  var body: some View { Text("x") }\n}\n`
    );
    const range = await getSymbolRange(swift, "ContentView.body", "method");
    expect(range).toBeTruthy();
  });

  it("resolves C++ struct methods and replaces them", async () => {
    const cpp = await writeFixture("point.cpp", "struct Point {\n  void move() {}\n};\n");
    const range = await getSymbolRange(cpp, "Point.move", "method");
    expect(range).toBeTruthy();

    const results = await applySymbolReplacements(
      tmpDir,
      [
        {
          path: "point.cpp",
          symbol: "Point.move",
          type: "method",
          text: "  void move() { x++; }\n"
        }
      ],
      (p) => path.resolve(tmpDir, p)
    );
    expect(results.every((r) => r.success)).toBe(true);
  });

  it("resolves Swift extension methods", async () => {
    const swift = await writeFixture(
      "Ext.swift",
      `struct S {}\nextension S {\n  func greet() {}\n}\n`
    );
    await expect(getSymbolRange(swift, "greet", "method")).resolves.toBeTruthy();
    await expect(getSymbolRange(swift, "S.greet", "method")).resolves.toBeTruthy();
  });
});
