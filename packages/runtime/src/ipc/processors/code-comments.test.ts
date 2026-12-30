import { describe, expect, it } from "vitest";

import { parseCodeComments, withCodeComments } from "./code-comments.js";

const comment = (over: Record<string, unknown> = {}) => ({
  path: "src/tint.ts",
  line: 12,
  kind: "added",
  code: "    const hue = mix(a, b);",
  text: "Take the short way round.",
  ...over
});

describe("comments on lines of a change", () => {
  it("follow the typed text, each with its place and its line", () => {
    const comments = parseCodeComments([
      comment(),
      comment({ path: "src/other.ts", line: 3, kind: "removed", code: "old()", text: "Why gone?" }),
      comment({ line: 4, kind: "context", text: "Name this." })
    ]);
    expect(withCodeComments("Two things.\n", comments)).toBe(
      [
        "Two things.",
        "src/tint.ts:4\n>       const hue = mix(a, b);\nName this.",
        "src/tint.ts:12\n> +     const hue = mix(a, b);\nTake the short way round.",
        "src/other.ts:3\n> - old()\nWhy gone?"
      ].join("\n\n")
    );
  });

  it("are a message on their own", () => {
    expect(withCodeComments("", parseCodeComments([comment({ code: "" })]))).toBe(
      "src/tint.ts:12\nTake the short way round."
    );
  });

  it("change nothing when there are none", () => {
    expect(withCodeComments("Hi \n", [])).toBe("Hi \n");
  });

  it("are dropped when they name no line or say nothing", () => {
    const broken = [
      comment({ line: 0 }),
      comment({ line: "4" }),
      comment({ text: " " }),
      null,
      "x"
    ];
    expect(parseCodeComments(broken)).toEqual([]);
    expect(parseCodeComments(undefined)).toEqual([]);
  });

  it("keep their place on one line, and a long line short", () => {
    const [one] = parseCodeComments([comment({ path: "a\nb.ts", code: "x".repeat(900) })]);
    const text = withCodeComments("", [one!]);
    expect(text.split("\n")).toHaveLength(3);
    expect(text.length).toBeLessThan(300);
  });
});
