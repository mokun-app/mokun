import { describe, expect, it } from "vitest";
import { speakableText } from "./speakable-text.js";

describe("speakableText", () => {
  it("reduces headings, emphasis, links and list markers to words", () => {
    const md = [
      "## Plan for Tuesday",
      "",
      "We will **meet** at _noon_ and read the [handbook](https://example.com/handbook).",
      "",
      "- first item",
      "* second item",
      "1. third item"
    ].join("\n");
    expect(speakableText(md)).toBe(
      [
        "Plan for Tuesday",
        "",
        "We will meet at noon and read the handbook.",
        "",
        "first item",
        "second item",
        "third item"
      ].join("\n")
    );
  });

  it("skips fenced code, tables, images and HTML", () => {
    const md = [
      "Here is the result.",
      "```ts",
      "const total = 3;",
      "```",
      "| a | b |",
      "|---|---|",
      "| 1 | 2 |",
      "![chart](https://example.com/c.png)",
      '<div class="x">inside</div> Done.'
    ].join("\n");
    expect(speakableText(md)).toBe("Here is the result.\n\ninside Done.");
  });

  it("skips indented code after a blank line but not list continuations", () => {
    const md = "Intro.\n\n    let x = 1;\n    let y = 2;\n\n- item\n\n    still the item";
    expect(speakableText(md)).toBe("Intro.\n\nitem\n\nstill the item");
  });

  it("skips everything after an unclosed fence (streaming prefix)", () => {
    expect(speakableText("Look:\n```python\nprint(1)\nprint(2")).toBe("Look:");
  });

  it("does not read bare URLs or autolinks", () => {
    expect(speakableText("See https://example.com/a?b=1 or <https://example.org> now.")).toBe(
      "See or now."
    );
  });

  it("drops a half-written HTML tag at the end of a prefix", () => {
    expect(speakableText("Hello <span class=")).toBe("Hello");
  });

  it("keeps code spans as words and the order of Han text", () => {
    expect(speakableText("运行 `npm test` 然后看 **结果**。")).toBe("运行 npm test 然后看 结果。");
  });
});
