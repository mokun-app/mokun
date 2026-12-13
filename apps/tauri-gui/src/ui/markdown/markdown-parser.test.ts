import { describe, expect, it } from "vitest";
import {
  classifyCodeBlock,
  codeLanguage,
  extractFootnotes,
  fenceDisplayMath,
  resolveMarkdownImage,
  resolveMarkdownLink
} from "./markdown-parser.js";

describe("markdown-parser", () => {
  it("unwraps unsafe links to text and keeps safe ones", () => {
    expect(resolveMarkdownLink("https://example.com")).toEqual({
      kind: "link",
      href: "https://example.com"
    });
    expect(resolveMarkdownLink("javascript:alert(1)")).toEqual({ kind: "text" });
    expect(resolveMarkdownLink("/relative")).toEqual({ kind: "text" });
  });

  it("loads remote images and falls back for local or unsafe sources", () => {
    expect(resolveMarkdownImage("https://example.com/a.png")).toEqual({
      kind: "remote",
      href: "https://example.com/a.png"
    });
    expect(resolveMarkdownImage("file:///tmp/a.png")).toEqual({ kind: "fallback" });
    expect(resolveMarkdownImage("/abs/path.png")).toEqual({ kind: "fallback" });
  });

  it("extracts fenced languages and classifies executable blocks", () => {
    expect(codeLanguage("language-python")).toBe("python");
    expect(codeLanguage("foo language-rust bar")).toBe("rust");
    expect(codeLanguage(undefined)).toBeNull();
    expect(classifyCodeBlock("mermaid")).toBe("diagram");
    expect(classifyCodeBlock("MERMAID")).toBe("diagram");
    expect(classifyCodeBlock("tex")).toBe("math");
    expect(classifyCodeBlock("html")).toBe("html");
    expect(classifyCodeBlock("htm")).toBe("html");
    expect(classifyCodeBlock("python")).toBe("code");
    expect(classifyCodeBlock(null)).toBe("code");
  });
});

describe("extractFootnotes", () => {
  it("lifts definitions into numbered footnotes and superscripts references", () => {
    const { body, footnotes } = extractFootnotes(
      "Claim[^src] and more[^2].\n\n[^src]: First source\n[^2]: Second **bold**"
    );
    expect(body).toBe("Claim¹ and more².\n");
    expect(footnotes).toEqual([
      { id: "src", number: 1, text: "First source" },
      { id: "2", number: 2, text: "Second **bold**" }
    ]);
  });

  it("never scans fenced or inline code", () => {
    const input = "Use `a[^1]` here[^1].\n```\n[^1]: not a definition\nx[^1]\n```\n[^1]: Real";
    const { body, footnotes } = extractFootnotes(input);
    expect(footnotes).toEqual([{ id: "1", number: 1, text: "Real" }]);
    expect(body).toBe("Use `a[^1]` here¹.\n```\n[^1]: not a definition\nx[^1]\n```");
  });

  it("keeps tilde fences open until a matching bare closer", () => {
    const input = "~~~~\n[^a]: code\n~~~\n~~~~\n[^a]: note";
    expect(extractFootnotes(input).footnotes).toEqual([{ id: "a", number: 1, text: "note" }]);
  });

  it("returns the input unchanged without definitions", () => {
    expect(extractFootnotes("dangling[^1]")).toEqual({ body: "dangling[^1]", footnotes: [] });
    expect(extractFootnotes("plain")).toEqual({ body: "plain", footnotes: [] });
  });

  it("numbers multi-digit references with superscript digits", () => {
    const defs = Array.from({ length: 12 }, (_, i) => `[^n${i}]: note ${i}`).join("\n");
    expect(extractFootnotes(`see[^n11]\n${defs}`).body).toBe("see¹²");
  });
});

describe("fenceDisplayMath", () => {
  it("turns a one-line and a multi-line display block into math fences", () => {
    expect(fenceDisplayMath("Area:\n$$ a^2 + b^2 $$\nDone")).toBe(
      "Area:\n\n```math\na^2 + b^2\n```\n\nDone"
    );
    expect(fenceDisplayMath("$$\nx = 1\ny = 2\n$$")).toBe("\n```math\nx = 1\ny = 2\n```\n");
    expect(fenceDisplayMath("$$\nx = 1\ny = 2 $$\nafter")).toBe(
      "\n```math\nx = 1\ny = 2\n```\n\nafter"
    );
  });

  it("leaves code fences, prices and an unclosed block as written", () => {
    const code = "```sh\necho $$\n$$ pid $$\n```";
    expect(fenceDisplayMath(code)).toBe(code);
    expect(fenceDisplayMath("It costs $$ or more")).toBe("It costs $$ or more");
    expect(fenceDisplayMath("$$$$")).toBe("$$$$");
    expect(fenceDisplayMath("intro\n$$\nx = 1")).toBe("intro\n$$\nx = 1");
  });

  it("fences math that itself contains backticks with a longer run", () => {
    expect(fenceDisplayMath("$$ a ``` b $$")).toBe("\n````math\na ``` b\n````\n");
  });
});
