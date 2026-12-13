import { describe, expect, it } from "vitest";
import { highlightSnippet } from "./editor-highlight.js";

describe("highlightSnippet", () => {
  it("covers the source exactly and colors keywords and strings", async () => {
    const source = 'const name = "mokun"; // note';
    const runs = await highlightSnippet(source, "ts", "light");
    expect(runs).not.toBeNull();
    expect(runs!.map((run) => run.text).join("")).toBe(source);
    const keyword = runs!.find((run) => run.text === "const");
    const string = runs!.find((run) => run.text === '"mokun"');
    expect(keyword?.color).toBeTruthy();
    expect(string?.color).toBeTruthy();
    expect(string?.color).not.toBe(keyword?.color);
    expect(runs!.find((run) => run.text.includes("note"))?.color).toBeTruthy();
  });

  it("paints the same source differently in dark mode", async () => {
    const light = await highlightSnippet("const a = 1;", "ts", "light");
    const dark = await highlightSnippet("const a = 1;", "ts", "dark");
    expect(light!.find((run) => run.text === "const")?.color).not.toBe(
      dark!.find((run) => run.text === "const")?.color
    );
  });

  it("returns null for an unknown language", async () => {
    expect(await highlightSnippet("x", "no-such-language", "light")).toBeNull();
  });
});
