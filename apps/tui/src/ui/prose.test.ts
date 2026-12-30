import { stripVTControlCharacters } from "node:util";

import { resetCapabilitiesCache, setCapabilities } from "@earendil-works/pi-tui";
import { describe, expect, it } from "vitest";

import { flatRows, Prose } from "./prose.js";
import { followTerminal, paint } from "./theme.js";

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

  it("draws headings of every level without their marks", () => {
    const rows = rowsOf("## Plan\n\n### Steps\n\n#### `###` stays code\n\nThe **###** too");
    expect(rows.map(([, text]) => text).filter(Boolean)).toEqual([
      "Plan",
      "Steps",
      "### stays code",
      "The ### too"
    ]);
  });

  it("keeps the dollar signs of shell variables", () => {
    for (const line of [
      "add $HOME/bin:$HOME/.local/bin to your PATH",
      "add $HOME/bin to your PATH",
      "PATH=${HOME}/bin:${PATH} works too",
      "between $5 and $10 a berth"
    ]) {
      expect(rowsOf(line, 80)).toEqual([["", line]]);
    }
  });

  it("draws a formula, also beside code that names shell variables", () => {
    expect(rowsOf("the tide is $x^2$ high, see `$HOME/a:$HOME/b`", 80)).toEqual([
      ["", "the tide is x² high, see $HOME/a:$HOME/b"]
    ]);
  });

  it("keeps the dollar signs once a growing text shows a shell variable", () => {
    const prose = new Prose();
    prose.rows("a", "add $HOME/bin", 80);
    const [row] = prose.rows("a", "add $HOME/bin:$HOME/.local/bin", 80);
    expect(stripVTControlCharacters(row!.text).trimEnd()).toBe("add $HOME/bin:$HOME/.local/bin");
  });

  it("gives plain rows where the code has no ground of its own", () => {
    const rows = new Prose().rows("a", "```\nx\n```", 20);
    expect(flatRows(rows).map((row) => stripVTControlCharacters(row).trim())).toEqual(["x"]);
  });

  it.each([
    ["an open code block", "So:\n\n```ts\nconst tide = 2;\n\nand on it goes"],
    ["indented text", "So:\n\n    ramp = depth - keel"],
    ["marks and inline code", "- **Late**: `depth(18)` says [so](https://tide.example)"],
    ["a table", "| tide | depth |\n| --- | --- |\n| early | 1.2 m |"]
  ])("keeps %s in a thought as quiet as the rest", (_name, markdown) => {
    setCapabilities({ images: null, trueColor: true, hyperlinks: false });
    followTerminal({ background: { r: 30, g: 29, b: 28 }, foreground: { r: 235, g: 233, b: 229 } });
    const [quiet, plain] = paint.muted("·").split("·") as [string, string];
    const rows = flatRows(new Prose().rows("a", markdown, 40, true)).filter((row) => row.trim());
    followTerminal({});
    resetCapabilitiesCache();
    expect(quiet).not.toBe("");
    for (const row of rows) {
      expect(row.startsWith(quiet), row).toBe(true);
      expect(new Set(row.match(/\u001b\[38;[\d;]*m/g)), row).toEqual(new Set([quiet]));
      expect(row.slice(0, -plain.length).replaceAll(plain + quiet, "")).not.toContain(plain);
    }
  });
});
