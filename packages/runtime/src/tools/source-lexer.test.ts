import { describe, expect, it } from "vitest";
import { lexSource, maskSource } from "./source-lexer.js";

function code(content: string, rel: string): string {
  return maskSource(content, lexSource(content, rel), { comments: true, strings: true });
}

function strings(content: string, rel: string): string[] {
  return lexSource(content, rel)
    .filter((token) => token.kind === "string" && !token.partial)
    .map((token) => content.slice(token.bodyStart, token.bodyEnd));
}

describe("lexSource", () => {
  it("pairs a quote with its own closing quote, never with the next literal's opener", () => {
    const source =
      'import { a } from "./alpha-module.js";\nimport { b } from "./beta-module.js";\n';
    expect(strings(source, "src/a.ts")).toEqual(["./alpha-module.js", "./beta-module.js"]);
  });

  it("masks comments and string bodies but keeps code and line numbers", () => {
    const source = [
      "// eval(x) in a comment",
      "const csp = \"script-src 'self' 'unsafe-eval'\";",
      "/* block",
      "   eval(y) */",
      "run(eval(z));"
    ].join("\n");
    const masked = code(source, "src/a.ts");
    expect(masked.split("\n")).toHaveLength(5);
    expect(masked).not.toContain("unsafe-eval");
    expect(masked.split("\n")[3]).not.toContain("eval");
    expect(masked.split("\n")[4]).toBe("run(eval(z));");
  });

  it("keeps a quote inside the other quote kind or a comment from opening a literal", () => {
    const source = `const a = "it's fine"; // don't\nconst b = 'say "hi"';\neval(c);`;
    expect(strings(source, "x.js")).toEqual(["it's fine", 'say "hi"']);
    expect(code(source, "x.js")).toContain("eval(c);");
  });

  it("treats template substitutions as code and the text around them as partial", () => {
    const source = "const s = `a ${eval(x)} b ${`inner`}`;";
    const masked = code(source, "x.ts");
    expect(masked).toContain("eval(x)");
    const chunks = lexSource(source, "x.ts").filter((token) => token.kind === "string");
    expect(chunks.some((token) => token.partial)).toBe(true);
    expect(chunks.map((token) => source.slice(token.bodyStart, token.bodyEnd))).toContain("inner");
  });

  it("does not read a regex literal containing a quote as a string", () => {
    const source = "const re = /'unsafe-eval'/g;\neval(q);";
    expect(code(source, "x.js")).toContain("eval(q);");
    expect(code(source, "x.js").split("\n")[0]).not.toContain("unsafe-eval");
  });

  it("reads a division as a division and a closing JSX tag as markup", () => {
    expect(strings("const r = a / b; const s = 'ok text';", "x.js")).toEqual(["ok text"]);
    expect(strings("const n = <b>x</b><i>y</i>; const s = 'kept';", "x.jsx")).toEqual(["kept"]);
  });

  it("lexes Python comments, triple-quoted strings and Rust lifetimes", () => {
    const py = `x = 1  # eval(a)\n"""doc with ' quote"""\neval(b)\n`;
    expect(code(py, "m.py")).toContain("eval(b)");
    expect(code(py, "m.py")).not.toContain("eval(a)");
    const rs = "fn f<'a>(x: &'a str) -> &'a str { x }\nlet s = \"text\";";
    expect(strings(rs, "m.rs")).toEqual(["text"]);
  });

  it("does not read a lone quote as the start of a literal", () => {
    expect(code("const a = 'open\neval(b);", "x.js")).toContain("eval(b);");
    expect(code("const p = <p>it's text</p>; eval(z);", "x.jsx")).toContain("eval(z);");
  });

  it("keeps eval visible after JSX attributes, increments and empty blocks", () => {
    expect(code("const a = <Foo a={x}/>; eval(y);", "x.jsx")).toContain("eval(y);");
    expect(code("i++ / 2; eval(c) / x;", "x.js")).toContain("eval(c)");
    expect(code("{} / 2 ; eval(p);", "x.js")).toContain("eval(p);");
    expect(code("j-- / 2; eval(d) / 3;", "x.js")).toContain("eval(d)");
  });

  it("still reads a regex after an operator or keyword", () => {
    expect(code("x = a + /'q'/.test(s); eval(k);", "x.js")).toContain("eval(k);");
    expect(code("x = a + /'q'/.test(s);", "x.js")).not.toContain("'q'");
    expect(code('return /"z"/.test(s);', "x.js")).not.toContain("z");
  });
});
