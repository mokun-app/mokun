import { stripVTControlCharacters } from "node:util";

import { describe, expect, it } from "vitest";

import { flatRows, Prose } from "./prose.js";

const rowsOf = (markdown: string, width = 40) =>
  new Prose()
    .rows("a", markdown, width)
    .map(({ text, code }) => [code ?? "", stripVTControlCharacters(text).trimEnd()]);

describe("Prose", () => {
  it("marks a code block instead of showing its fences", () => {
    expect(rowsOf("Before\n\n```ts\nconst tide = 2;\n```\n\nAfter")).toEqual([
      ["", "Before"],
      ["", ""],
      ["top", ""],
      ["line", "const tide = 2;"],
      ["bottom", ""],
      ["", ""],
      ["", "After"]
    ]);
  });

  it("keeps every row of wrapped code inside the block", () => {
    const rows = rowsOf(`\`\`\`\n${"tide ".repeat(20)}\n\`\`\``, 24);
    expect(rows.slice(1, -1).every(([code]) => code === "line")).toBe(true);
    expect(rows.length).toBeGreaterThan(4);
  });

  it("holds an unfinished block while it streams", () => {
    expect(rowsOf("```ts\nconst a = 1;").filter(([code]) => code === "line")).toHaveLength(1);
  });

  it("closes a block inside a list, and leaves the text after it outside", () => {
    const rows = rowsOf("- Run\n  ```sh\n  npm test\n  ```\n- Then look");
    expect(rows.find(([, text]) => text!.includes("npm test"))![0]).toBe("line");
    expect(rows.at(-1)).toEqual(["", "- Then look"]);
  });

  it("gives plain rows where the code has no ground of its own", () => {
    const rows = new Prose().rows("a", "```\nx\n```", 20);
    expect(flatRows(rows).map((row) => stripVTControlCharacters(row).trim())).toEqual(["x"]);
  });
});
