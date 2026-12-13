import { afterEach, describe, expect, it } from "vitest";
import { resetLanguageParserCacheForTests } from "../symbols/language-parser.js";
import { extractFileSkeleton, extractRegexSkeleton, extractSymbolRange } from "./file-skeleton.js";

afterEach(() => resetLanguageParserCacheForTests());

describe("extractFileSkeleton from the parse tree", () => {
  it("keeps decorators and a multi-line generic signature, drops bodies", async () => {
    const src = [
      "@Injectable({ providedIn: 'root' })",
      "export class Store<T extends object> extends Base {",
      "  @Input() label = 'x';",
      "  async load<K extends keyof T>(",
      "    key: K,",
      "    fallback?: T[K]",
      "  ): Promise<T[K]> {",
      "    const inner = () => { return 1; };",
      "    return fallback as T[K];",
      "  }",
      "}"
    ].join("\n");
    const out = await extractFileSkeleton(src, "store.ts");
    const lines = out.split("\n");
    expect(lines[0]).toBe(
      "@Injectable({ providedIn: 'root' }) export class Store<T extends object> extends Base"
    );
    expect(out).toContain(
      "  async load<K extends keyof T>( key: K, fallback?: T[K] ): Promise<T[K]> { ... }"
    );
    expect(out).not.toContain("return fallback");
    expect(out).not.toContain("inner");
  });

  it("shows Python decorators and nested classes with indentation", async () => {
    const src = [
      "import os",
      "",
      "@dataclass",
      "class Outer:",
      "    class Inner:",
      "        def ping(self, n: int) -> int:",
      "            return n",
      "",
      "    @staticmethod",
      "    def make(a,",
      "             b):",
      "        def helper(): pass",
      "        return a"
    ].join("\n");
    const out = await extractFileSkeleton(src, "m.py");
    expect(out.split("\n")).toEqual([
      "@dataclass class Outer:",
      "  class Inner:",
      "    def ping(self, n: int) -> int: ...",
      "  @staticmethod def make(a, b): ..."
    ]);
  });

  it("nests Rust methods under their impl header", async () => {
    const src = [
      "pub struct Counter { n: u32 }",
      "impl Counter {",
      "    pub fn new() -> Self { Counter { n: 0 } }",
      "    pub fn bump(&mut self, by: u32) -> u32 { self.n += by; self.n }",
      "}",
      "impl Display for Counter {",
      '    fn fmt(&self, f: &mut Formatter) -> fmt::Result { write!(f, "{}", self.n) }',
      "}"
    ].join("\n");
    const out = await extractFileSkeleton(src, "counter.rs");
    expect(out).toContain("impl Counter");
    expect(out).toContain("  pub fn new() -> Self { ... }");
    expect(out).toContain("impl Display for Counter");
    expect(out).toContain("  fn fmt(&self, f: &mut Formatter) -> fmt::Result { ... }");
    expect(out).not.toContain("self.n +=");
  });

  it("lists Go methods with receivers and struct types", async () => {
    const src = [
      "package shop",
      "",
      "type Cart struct {",
      "\titems []string",
      "}",
      "",
      "func (c *Cart) Add(item string) {",
      "\tc.items = append(c.items, item)",
      "}",
      "",
      "func Total(c *Cart) int { return len(c.items) }"
    ].join("\n");
    const out = await extractFileSkeleton(src, "cart.go");
    expect(out).toContain("type Cart struct");
    expect(out).toContain("func (c *Cart) Add(item string) { ... }");
    expect(out).toContain("func Total(c *Cart) int { ... }");
    expect(out).not.toContain("append");
  });

  it("lists Swift types and members", async () => {
    const src = [
      "struct Greeter {",
      "    func greet(name: String) -> String {",
      '        return "hi \\(name)"',
      "    }",
      "}",
      "extension Greeter {",
      '    func shout() -> String { greet(name: "x").uppercased() }',
      "}"
    ].join("\n");
    const out = await extractFileSkeleton(src, "Greeter.swift");
    expect(out).toContain("struct Greeter");
    expect(out).toContain("  func greet(name: String) -> String { ... }");
    expect(out).toContain("extension Greeter");
    expect(out).toContain("  func shout() -> String { ... }");
    expect(out).not.toContain("uppercased");
  });

  it("is not confused by braces inside strings", async () => {
    const src = [
      "export function render(): string {",
      "  return '}{ function fake() {';",
      "}",
      "export function after(): number {",
      "  return 1;",
      "}"
    ].join("\n");
    const out = await extractFileSkeleton(src, "r.ts");
    expect(out.split("\n")).toEqual([
      "export function render(): string { ... }",
      "export function after(): number { ... }"
    ]);
  });

  it("uses what the parser found in a file with a syntax error", async () => {
    const src = [
      "export function ok(a: number): number {",
      "  return a;",
      "}",
      "export function broken(a: number {",
      "  return a +;",
      "}",
      "export class Later {",
      "  keep(): void {}",
      "}"
    ].join("\n");
    const out = await extractFileSkeleton(src, "half.ts");
    expect(out).toContain("export function ok(a: number): number { ... }");
    expect(out).toContain("export class Later");
  });

  it("falls back to the regex scan for a language without a query", async () => {
    const src = "defmodule Demo do\n  def run(x) do\n    x\n  end\nend\n";
    const out = await extractFileSkeleton(src, "demo.ex");
    expect(out).toBe(extractRegexSkeleton(src));
  });

  it("answers an empty file with the no-definitions marker", async () => {
    expect(await extractFileSkeleton("", "empty.ts")).toBe("(no definitions found)");
  });
});

describe("extractSymbolRange on CRLF text", () => {
  it("spans the definition by real offsets", () => {
    const src = "const a = 1;\r\nfunction target() {\r\n  return 1;\r\n}\r\nconst b = 2;\r\n";
    const range = extractSymbolRange(src, "target");
    expect(range).not.toBeNull();
    expect(src.slice(range!.startIndex, range!.endIndex)).toBe(
      "function target() {\r\n  return 1;\r\n}"
    );
    expect(range!.startLine).toBe(1);
  });

  it("agrees with LF text", () => {
    const lf = "const a = 1;\nfunction target() {\n  return 1;\n}\n";
    const range = extractSymbolRange(lf, "target");
    expect(lf.slice(range!.startIndex, range!.endIndex)).toBe(
      "function target() {\n  return 1;\n}"
    );
  });
});
